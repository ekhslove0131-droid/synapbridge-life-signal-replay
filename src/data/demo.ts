import type { ChartPoint, ReferenceDataset, Series, Text } from './types.ts';

export const DEMO_DATE = '2026-11-22';
export const DEMO_TIME_ZONE = 'Asia/Seoul';

/** Explicit offset keeps the same moment in Korean and English interfaces. */
export function demoTime(clock: string): number {
  return Date.parse(`${DEMO_DATE}T${clock}+09:00`);
}

const text = (ko: string, en: string): Text => ({ ko, en });
const rounded = (value: number): number => Math.round(value * 1000) / 1000;

/** One underlying synthetic signal shared by overview and moment views. */
function watchPoint(at: number): Omit<ChartPoint, 'at'> {
  const minutes = (at - demoTime('09:00:00')) / 60_000;
  const broadChange = 0.10 * Math.exp(-Math.pow((minutes - 126) / 20, 2));
  const momentChange = 0.36 * Math.exp(-Math.pow((minutes - 126) / 1.15, 2));
  return {
    reference: null,
    estimate: rounded(0.35 + 0.03 * Math.sin(minutes / 7) + broadChange + momentChange),
    low: rounded(0.18 + 0.025 * Math.sin(minutes / 17)),
    high: rounded(0.64 + 0.025 * Math.sin(minutes / 17)),
    quality: 'valid',
  };
}

function makeSeries(
  id: string,
  label: Text,
  start: number,
  end: number,
  stepMs: number,
  makePoint: (at: number, index: number) => Omit<ChartPoint, 'at'>,
): Series {
  const points: ChartPoint[] = [];
  for (let at = start, index = 0; at <= end; at += stepMs, index += 1) {
    points.push({ at, ...makePoint(at, index) });
  }
  return {
    id,
    label,
    unit: text('개인 기준 대비 · 예시 단위', 'Relative to personal baseline · illustrative units'),
    dataOrigin: 'synthetic',
    start,
    end,
    points,
  };
}

/** Entirely generated fixture. No child's data or model performance is represented. */
export function createDemoDataset(): ReferenceDataset {
  const daySeries = makeSeries(
    'demo-day',
    text('오늘의 흐름', 'Your day at a glance'),
    demoTime('09:00:00'),
    demoTime('13:00:00'),
    60_000,
    (at) => {
      const missing = at >= demoTime('10:05:00') && at <= demoTime('10:25:00');
      if (missing) {
        return { reference: null, estimate: null, low: null, high: null, quality: 'missing' };
      }
      return watchPoint(at);
    },
  );

  const learningSeries = makeSeries(
    'demo-learning',
    text('같은 시간의 변화', 'At the same moment'),
    demoTime('11:05:00'),
    demoTime('11:08:00'),
    5_000,
    watchPoint,
  );

  const comparisonSeries = makeSeries(
    'demo-eeg-alpha',
    text('EEG 알파 변화', 'EEG alpha change'),
    demoTime('11:00:00'),
    demoTime('11:09:00'),
    10_000,
    (at, index) => {
      const missing = at >= demoTime('11:03:30') && at <= demoTime('11:04:30');
      if (missing) {
        return { reference: null, estimate: null, low: null, high: null, quality: 'artifact_dominant' };
      }
      const shared = 0.47 + 0.15 * Math.sin(index / 3.2) - 0.05 * Math.cos(index / 4.8);
      const difference = Math.exp(-Math.pow((index - 39) / 3.2, 2));
      return {
        reference: rounded(shared + 0.46 * difference),
        estimate: rounded(shared + 0.035 * Math.sin(index / 2.5) - 0.05 * difference),
        low: null,
        high: null,
        quality: at >= demoTime('11:06:00') && at <= demoTime('11:07:00')
          ? 'usable_with_caution'
          : 'valid',
      };
    },
  );

  return {
    dataOrigin: 'synthetic',
    subjectAlias: text('예시 기록', 'Example record'),
    date: DEMO_DATE,
    daySeries,
    learningSeries,
    comparisonSeries,
    intervals: [
      {
        id: 'difference-1106',
        start: demoTime('11:06:00'),
        end: demoTime('11:07:00'),
        kind: 'difference',
        label: text('차이가 난 구간', 'Differences'),
        reason: text(
          '이 구간에서 움직임이 기록되었습니다. 차이를 해석하기 전에 당시 상황을 함께 확인해 주세요.',
          'Movement was recorded in this interval. Review the context before interpreting the difference.',
        ),
      },
      {
        id: 'unassessed-1104',
        start: demoTime('11:03:30'),
        end: demoTime('11:04:30'),
        kind: 'unassessed',
        label: text('판단을 보류한 구간', 'Not assessed'),
        reason: text(
          '참고 신호 품질이 낮아 비교하지 않았습니다. 빠진 값을 정상값으로 채우지 않았습니다.',
          'Reference signal quality was too low to compare. Missing values were not filled with a usual value.',
        ),
      },
      {
        id: 'learning-1105',
        start: demoTime('11:05:00'),
        end: demoTime('11:08:00'),
        kind: 'observation',
        label: text('학습 장면', 'Learning activity'),
        reason: text(
          '두 단계 지시와 실제 반응 기록을 같은 시간에 살펴봅니다.',
          'Review the two-step instruction and recorded responses at the same time.',
        ),
      },
    ],
    moment: {
      id: 'example-moment-1105',
      title: text('두 단계 지시', 'Two-step instruction'),
      instruction: {
        original: '빨간 블록을 상자에 넣고, 파란 블록을 선반 위에 놓아 주세요.',
        language: 'ko',
        translationEn: 'Put the red block in the box, then place the blue block on the shelf.',
      },
      tags: [text('두 단계', 'Two steps'), text('위치 표현', 'Location words')],
      start: demoTime('11:05:00'),
      end: demoTime('11:08:00'),
      reviewed: false,
      revision: 1,
      responses: [
        {
          id: 'response-1105',
          at: demoTime('11:05:00'),
          text: text('첫 번째 단계를 수행함', 'First step completed'),
          modality: 'task',
          reviewed: false,
        },
        {
          id: 'response-1106',
          at: demoTime('11:06:00'),
          text: text('질문을 다시 물음', 'Question repeated'),
          modality: 'speech',
          reviewed: false,
        },
        {
          id: 'response-1107',
          at: demoTime('11:07:00'),
          text: text('지시를 두 부분으로 나누어 제시함', 'Instruction split into two parts'),
          modality: 'task',
          reviewed: false,
        },
      ],
    },
    notes: [],
  };
}
