/**
 * Multi-Episode Synthetic Biometric Cohort Generator (75 Episodes: 5 Classes × 15 Episodes)
 *
 * Generates realistic, reproducible multi-sensor 60-second time-series episodes (1 Hz resolution, 61 samples)
 * across 5 daily behavioral classes and 3 Cumulative Stress Load conditions (Low 15-38, Medium 42-68, High 72-94):
 *   1. pre_meltdown     (15 episodes: includes low-motion, gradual EDA rise under high cumulative stress)
 *   2. sensory_seeking  (15 episodes: high ACC motion variance leading + activity-proportional HR/EDA rise)
 *   3. stereotypy       (15 episodes: rhythmic repetitive motion + higher occurrence under high anxiety, but stabilizing/falling EDA slope)
 *   4. goal_tantrum     (15 episodes: sharp protest spike after denial, low prior cumulative stress, rapid recovery slope after negotiation)
 *   5. calm_routine     (15 episodes: stable daily activity transitions)
 */

import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const dir = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(dir, "..");

const CLASSES = [
  "pre_meltdown",
  "sensory_seeking",
  "stereotypy",
  "goal_tantrum",
  "calm_routine",
];

// Deterministic PRNG (Mulberry32) so synthetic cohort is 100% reproducible
function createRng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function olsSlopePerMin(values) {
  const n = values.length;
  const meanT = (n - 1) / 2;
  const meanV = values.reduce((s, v) => s + v, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (i - meanT) * (values[i] - meanV);
    den += (i - meanT) ** 2;
  }
  return den > 0 ? Number(((60 * num) / den).toFixed(3)) : 0;
}

/**
 * Computes Cumulative Stress Load relative to Personal Baseline B0
 * - excessArousalAucZMin: integral of positive arousal above B0 over the preceding 180 min
 * - restRecoveryZMin: autonomic recovery decay during quiet intervals
 * - sleepDebtInitScore: initial morning allostatic carryover (<6h sleep vs 8h sleep)
 */
export function computeEpisodeCumulativeStress({
  sleepTag,
  excessArousalAucZMin,
  restRecoveryZMin,
  baselineTonicDriftZ,
}) {
  const sleepDebtInitScore = sleepTag === "under_6h" ? 28 : 8;
  const netZMin = Math.max(0, excessArousalAucZMin - restRecoveryZMin);
  const rawScore = sleepDebtInitScore + netZMin * 1.42 + Math.max(0, baselineTonicDriftZ) * 14;
  const score0to100 = Math.max(6, Math.min(98, Math.round(rawScore)));
  const tier = score0to100 >= 70 ? "critical" : score0to100 >= 40 ? "caution" : "stable";
  // When cumulative stress is high, the child's effective overload threshold sensitizes downward (ΔT_cum)
  const deltaThresholdCumZ =
    score0to100 >= 70 ? -0.25 : score0to100 >= 40 ? -0.12 : 0.0;
  return {
    score0to100,
    tier,
    sleepDebtInitScore,
    excessArousalAucZMin: Number(excessArousalAucZMin.toFixed(1)),
    restRecoveryZMin: Number(restRecoveryZMin.toFixed(1)),
    netAccumulatedZMin: Number(netZMin.toFixed(1)),
    deltaThresholdCumZ,
  };
}

function generateEpisode(classId, indexWithinClass) {
  const epNum = indexWithinClass + 1;
  const episodeId = `${classId}_${String(epNum).padStart(2, "0")}`;
  const rng = createRng(
    classId.split("").reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 7) + epNum * 101,
  );
  const noise = (scale = 0.08) => (rng() - 0.5) * 2 * scale;

  // Stratify 15 episodes per class across stress tiers (5 low, 5 medium, 5 high; for pre_meltdown, 9 high/6 medium)
  let stressBucket = epNum <= 5 ? "low" : epNum <= 10 ? "medium" : "high";
  if (classId === "pre_meltdown" && epNum <= 5) stressBucket = "medium";
  if (classId === "goal_tantrum" && epNum >= 11) stressBucket = "medium";

  const sleepTag = stressBucket === "high" || (classId === "pre_meltdown" && epNum % 2 === 1) ? "under_6h" : "normal_8h";
  const excessAuc =
    stressBucket === "high"
      ? 36 + rng() * 14
      : stressBucket === "medium"
        ? 18 + rng() * 12
        : 6 + rng() * 8;
  const restRec =
    stressBucket === "high"
      ? 6 + rng() * 5
      : stressBucket === "medium"
        ? 8 + rng() * 6
        : 5 + rng() * 5;
  const tonicDriftZ =
    stressBucket === "high" ? 0.85 + rng() * 0.45 : stressBucket === "medium" ? 0.35 + rng() * 0.3 : 0.05 + rng() * 0.2;

  const cumStress = computeEpisodeCumulativeStress({
    sleepTag,
    excessArousalAucZMin: excessAuc,
    restRecoveryZMin: restRec,
    baselineTonicDriftZ: tonicDriftZ,
  });

  // 61-second time-series arrays (t = 0..60s)
  const edaZSeries = [];
  const hrZSeries = [];
  const motionZSeries = [];
  const rmssdZSeries = [];
  const eegThetaZSeries = [];
  const eegBetaAlphaZSeries = [];

  // Sub-type variation within pre_meltdown:
  // Episodes 1..9: Quiet / low-motion gradual EDA rise under high cumulative stress (peak EDA 1.58..1.94z < +2.00z population cutoff!)
  // Episodes 10..15: Steep EDA surge (peak EDA 2.35..3.85z)
  const isQuietSubtlePreMeltdown = classId === "pre_meltdown" && epNum <= 9;

  for (let t = 0; t <= 60; t++) {
    const p = t / 60; // normalized time 0..1
    let edaZ = 0;
    let hrZ = 0;
    let motZ = 0;
    let rmssdZ = -0.8;
    let thetaZ = 0.2;
    let betaAlphaZ = 0.2;

    if (classId === "pre_meltdown") {
      // Episode 1 is a borderline ultra-subtle case (peak ~1.31z) to test sensitivity boundary; Episodes 2..9 are quiet high-cumstress pre-meltdowns (1.52..1.92z); 10..15 are overt pre-meltdowns (2.35..3.85z)
      const isBorderlineUltraSubtle = epNum === 1;
      const startEda = isBorderlineUltraSubtle ? 0.58 : isQuietSubtlePreMeltdown ? 0.74 + rng() * 0.1 : 0.95 + rng() * 0.15;
      const riseEda = isBorderlineUltraSubtle ? 0.66 : isQuietSubtlePreMeltdown ? 0.96 + (epNum % 4) * 0.06 : 1.75 + (epNum % 5) * 0.24;
      edaZ = startEda + riseEda * Math.pow(p, 1.15) + noise(0.05);
      hrZ = 0.45 + (isQuietSubtlePreMeltdown ? 0.88 : 1.35) * p + noise(0.05);
      motZ = -0.45 + (epNum % 3) * 0.08 + noise(0.06); // Still body freeze / low motion!
      rmssdZ = -2.2 - 3.8 * p + noise(0.15);
      thetaZ = 0.85 + 0.95 * p + noise(0.06);
      betaAlphaZ = 1.05 + 1.1 * p + noise(0.06);
    } else if (classId === "sensory_seeking") {
      // High physical acceleration variance leads, driving exercise-induced HR and mild-to-high sweat
      // In 5 episodes (epNum 11..15), vigorous motion drives raw EDA z above +2.05z so a naive threshold false-triggers!
      // Episode 15 has a sudden freeze after vigorous jumping (borderline ambiguity with pre_meltdown)
      const highSweatKinetic = epNum >= 11;
      const suddenFreezeAmbiguous = epNum === 15;
      motZ = suddenFreezeAmbiguous
        ? (t < 20 ? 1.1 : -0.15) + noise(0.06)
        : 1.85 + (epNum % 5) * 0.22 + 0.55 * Math.sin(t * 0.25) + noise(0.1);
      hrZ = 1.15 + 0.75 * p + 0.25 * Math.sin(t * 0.25) + noise(0.08);
      edaZ = (highSweatKinetic ? 1.55 : 0.42) + (highSweatKinetic ? 0.78 : 0.35) * p + noise(0.06);
      rmssdZ = -1.6 - 0.9 * p + noise(0.12);
      thetaZ = 0.35 + noise(0.06);
      betaAlphaZ = 0.55 + 0.2 * p + noise(0.06);
    } else if (classId === "stereotypy") {
      // Rhythmic periodic motion (1.1..1.85z) with strong periodicity; under high anxiety starts with elevated EDA (1.7..2.25z)
      // Episode 15 has a slight positive EDA drift (+0.18 z/min) due to external noise interference
      const highInitialAnxiety = epNum >= 10;
      const noisyDrift = epNum === 15;
      const initEda = highInitialAnxiety ? 2.15 + (epNum % 3) * 0.12 : 1.05 + (epNum % 4) * 0.1;
      edaZ = initEda + (noisyDrift ? 0.22 : highInitialAnxiety ? -0.42 : -0.28) * p + 0.05 * Math.sin(t * 0.6) + noise(0.04);
      motZ = (noisyDrift ? 1.48 : 1.22 + (epNum % 4) * 0.14) + 0.48 * Math.sin(t * 0.85) + noise(0.05);
      hrZ = 0.65 - 0.2 * p + noise(0.05);
      rmssdZ = -1.5 + 0.45 * p + noise(0.1);
      thetaZ = 0.5 + noise(0.05);
      betaAlphaZ = 0.62 - 0.18 * p + noise(0.05);
    } else if (classId === "goal_tantrum") {
      // Overt protest surge between t=10..32s after item denial, then rapid recovery slope once negotiated (t=33..60s)
      // Episode 15 has delayed negotiation (slower late recovery slope -0.45 z/min)
      const delayedNegotiation = epNum === 15;
      const protestEnvelope =
        t < 10
          ? 0.35
          : t <= 34
            ? 0.35 + 2.05 * ((t - 10) / 24)
            : Math.max(0.45, 2.4 - (delayedNegotiation ? 0.35 : 1.72) * ((t - 34) / 26));
      edaZ = protestEnvelope + (epNum % 4) * 0.07 + noise(0.05);
      motZ = (t >= 10 && t <= 36 ? 1.35 : 0.25) + (epNum % 3) * 0.08 + noise(0.07);
      hrZ = protestEnvelope * 0.72 + noise(0.06);
      rmssdZ = -1.1 - protestEnvelope * 0.9 + noise(0.12);
      thetaZ = 0.65 + (t <= 34 ? 0.45 : 0.1) + noise(0.05);
      betaAlphaZ = 0.85 + (t <= 34 ? 0.65 : -0.1) + noise(0.06);
    } else {
      // calm_routine
      edaZ = 0.15 + (epNum % 5) * 0.11 + 0.12 * Math.sin(t * 0.1) + noise(0.04);
      hrZ = 0.1 + (epNum % 4) * 0.1 + noise(0.04);
      motZ = -0.1 + (epNum % 5) * 0.16 + noise(0.05);
      rmssdZ = -0.4 + (epNum % 3) * 0.2 + noise(0.08);
      thetaZ = 0.25 + (epNum % 4) * 0.1 + noise(0.04);
      betaAlphaZ = 0.2 + (epNum % 4) * 0.09 + noise(0.04);
    }

    edaZSeries.push(Number(edaZ.toFixed(3)));
    hrZSeries.push(Number(hrZ.toFixed(3)));
    motionZSeries.push(Number(motZ.toFixed(3)));
    rmssdZSeries.push(Number(rmssdZ.toFixed(3)));
    eegThetaZSeries.push(Number(thetaZ.toFixed(3)));
    eegBetaAlphaZSeries.push(Number(betaAlphaZ.toFixed(3)));
  }

  // Compute summary features directly from the 61-point time-series arrays
  const peakEdaZ = Math.max(...edaZSeries);
  const endEdaZ = edaZSeries[60];
  const edaSlope60 = olsSlopePerMin(edaZSeries);
  const lateRecoverySlope = olsSlopePerMin(edaZSeries.slice(34)); // t = 34..60s recovery slope
  const meanMotionZ = Number((motionZSeries.reduce((s, v) => s + v, 0) / 61).toFixed(3));
  const peakHrZ = Math.max(...hrZSeries);
  const minRmssdZ = Math.min(...rmssdZSeries);
  const meanThetaZ = Number((eegThetaZSeries.reduce((s, v) => s + v, 0) / 61).toFixed(3));
  const meanBetaAlphaZ = Number((eegBetaAlphaZSeries.reduce((s, v) => s + v, 0) / 61).toFixed(3));

  // Rhythmic periodicity index (lag-7 autocorrelation of motionZSeries for stereotypy detection)
  const motMean = meanMotionZ;
  let acNum = 0;
  let acDen = 0;
  for (let i = 0; i < 61; i++) {
    acDen += (motionZSeries[i] - motMean) ** 2;
    if (i + 7 < 61) acNum += (motionZSeries[i] - motMean) * (motionZSeries[i + 7] - motMean);
  }
  const motionRhythmicity = acDen > 0 ? Number(Math.max(0, acNum / acDen).toFixed(3)) : 0;

  return {
    episodeId,
    groundTruthClass: classId,
    subtypeNote: isQuietSubtlePreMeltdown
      ? "quiet_high_cumstress_pre_meltdown"
      : `${classId}_${stressBucket}_stress`,
    sleepTag,
    cumulativeStress: cumStress,
    derivedMetrics: {
      peakEdaZ: Number(peakEdaZ.toFixed(3)),
      endEdaZ: Number(endEdaZ.toFixed(3)),
      edaSlope60,
      lateRecoverySlope,
      meanMotionZ,
      motionRhythmicity,
      peakHrZ: Number(peakHrZ.toFixed(3)),
      minRmssdZ: Number(minRmssdZ.toFixed(3)),
      meanThetaZ,
      meanBetaAlphaZ,
    },
    series60s: {
      edaZ: edaZSeries,
      hrZ: hrZSeries,
      motionZ: motionZSeries,
      rmssdZ: rmssdZSeries,
      eegThetaZ: eegThetaZSeries,
      eegBetaAlphaZ: eegBetaAlphaZSeries,
    },
  };
}

export function buildSyntheticCohort75() {
  const episodes = [];
  for (const cls of CLASSES) {
    for (let i = 0; i < 15; i++) {
      episodes.push(generateEpisode(cls, i));
    }
  }
  return {
    generatedAt: new Date().toISOString(),
    totalEpisodes: episodes.length,
    episodesPerClass: 15,
    classes: CLASSES,
    ethicsBadge: "Literature-Aligned Synthetic Example (No Real Child PII)",
    episodes,
  };
}

const cohort = buildSyntheticCohort75();
const outJsonPath = path.join(rootDir, "src/data/synthetic-cohort-75.json");
mkdirSync(path.dirname(outJsonPath), { recursive: true });
writeFileSync(outJsonPath, JSON.stringify(cohort, null, 2), "utf8");
console.log(
  JSON.stringify({
    saved: outJsonPath,
    totalEpisodes: cohort.totalEpisodes,
    classCounts: Object.fromEntries(
      CLASSES.map((c) => [c, cohort.episodes.filter((e) => e.groundTruthClass === c).length]),
    ),
  }),
);
