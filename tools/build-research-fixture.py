"""Generate public synthetic observations and research features; no device or model files are read."""
import argparse
import json
from functools import lru_cache
from pathlib import Path
import sys

import numpy as np

parser = argparse.ArgumentParser()
parser.add_argument("--runtime", type=Path, required=True, help="Directory containing synapbridge_beta_runtime")
args = parser.parse_args()
sys.path.insert(0, str(args.runtime.resolve()))
from synapbridge_beta_runtime.types import BetaScope, NativePart, SignalSamples
from synapbridge_beta_runtime.features import derive_features
from synapbridge_beta_runtime.feature_catalog import feature_contract

families = ("watch", "h10", "muse")
epoch = 1000
scope = BetaScope("synthetic-replay", 1, "synthetic-subject")
rates = {"watch": {"eda": (1, "uS"), "skin_temp": (1, "degC"), "ppg_green": (100, "au")},
         "h10": {"ecg": (130, "uV")},
         "muse": {f"eeg_{n}": (256, "uV") for n in range(1, 5)}}
axes = {f"acc_{axis}": (25, "g") for axis in "xyz"}

def samples(name, t):
    ramp = np.clip((t + 65) / 65, 0., 1.)
    phase = 2*np.pi*(1.37*t + .12*np.sin(t/9) + .035*np.sin(1.6*t) + .065*np.maximum(0,t+60))
    if name == "ppg_green": return 2 + np.sin(phase)
    if name == "ecg": return 950*np.sin(phase)**15
    if name == "eda": return 2.16 + 1.06*ramp + .05*np.sin(t/4) + .10*np.sin(t/18)
    if name == "skin_temp": return 32.8 + .12*np.sin(t/45)
    if name.startswith("eeg_"):
        ch = int(name[-1])
        return ((3 + .45*np.sin(t/16+ch) + ramp) * np.sin(2*np.pi*10*t+ch)
                + (1.8+.30*np.sin(t/9)) * np.sin(2*np.pi*6*t)
                + (1.4+.35*np.cos(t/15)) * np.sin(2*np.pi*21*t))
    if name == "acc_x": return .09*np.sin(2*np.pi*2*t)
    if name == "acc_y": return .06*np.cos(2*np.pi*3*t)
    return 1 + (.12+.05*np.sin(t/4))*np.sin(2*np.pi*2*t)

@lru_cache(maxsize=1800)
def part(family, end):
    signals, aux = {}, {}
    for name, (hz, unit) in (rates[family] | axes).items():
        n = np.arange(hz*10, dtype=np.int64)
        us = (epoch+end-10)*1000000 + n*1000000//hz
        t = us/1000000 - epoch
        valid = np.ones(len(n), dtype=bool)
        if name in axes and family == "watch":
            valid &= ~((t >= -23) & (t < -15))
        target = aux if family=="muse" and name in axes else signals
        target[name] = SignalSamples(samples(name,t).astype(np.float32), us, (us+999)//1000, n, valid, unit,hz)
    if family=="muse":
        us = np.arange(epoch+end-10,epoch+end,dtype=np.int64)*1000000
        relative = us//1000000 - epoch
        aux["contact"] = SignalSamples((~((relative>=-25)&(relative<-18))).astype(np.float32),
                                      us,us//1000,np.arange(10),np.ones(10,dtype=bool),"flag",1)
    return NativePart(scope,family,family,signals,aux,(epoch+end-10)*1000,(epoch+end)*1000)

def features(family, at):
    native = [part(family, end) for end in range(at-170, at+1,10)]
    result = derive_features(native,(epoch+at)*1000)
    return dict(result[0].values) if result else {}

def compact(value):
    return float(f"{value:.8g}")

calibration = {}
for family in families:
    prior = [features(family,t) for t in range(-680,-379,10)]
    calibration[family] = {}
    for key in feature_contract(family)["order"]:
        vals = [f[key] for f in prior if key in f]
        center = float(np.median(vals))
        mad = 1.4826*float(np.median(np.abs(np.array(vals)-center)))
        calibration[family][key] = [compact(center),compact(mad) if mad>1e-8 else None]

frames = []
for t in range(-90,1):
    frame = {f:{k:compact(v) for k,v in features(f,t).items()} for f in families}
    sample = part("watch",t)
    magnitude=np.sqrt(sum(sample.signals[k].values[-25:]**2 for k in axes))
    frame["current"] = {"eda":compact(sample.signals["eda"].values[-1]),
                        "heart":frame["watch"].get("hr_median_30"),
                        "motion":compact(np.mean(np.abs(magnitude-1))) if sample.signals["acc_x"].valid[-25:].all() else None}
    frames.append(frame)
output = {"origin":"synthetic","firstSecond":-90,"baselineDecisionOffsets":[-680,-380,10],
          "calibration":calibration,"schema":{f:feature_contract(f)["sha256"] for f in families},"frames":frames}
dest=Path(__file__).resolve().parents[1]/"src/data/research-replay.json"
dest.write_text(json.dumps(output,separators=(",",":"),allow_nan=False)+"\n",encoding="utf-8")
print("Generated", len(frames), "causal frames;", sum(len(x) for x in calibration.values()), "feature definitions.")
