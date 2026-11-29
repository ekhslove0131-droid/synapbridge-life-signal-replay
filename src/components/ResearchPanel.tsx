import {useState} from "react";
import {cursorTime, type Family, type Lookback} from "../data/monitor";
import {describe, formatFeature, options, papers, researchValue} from "../data/research";
import type {Locale} from "../data/types";

export function ResearchPanel({family,initial,lookback=60,cursor,locale,onPlot}:{family:Family;initial:string;lookback?:Lookback;cursor:number;locale:Locale;onPlot:(base:string,win:Lookback)=>void}) {
  const [base,setBase]=useState(initial);
  const [win,setWin]=useState<Lookback>(lookback);
  const i=locale==="en"?0:1;
  const t=(en:string,ko:string)=>i===0?en:ko;
  const feature=describe(base);
  const measure=researchValue(family,base,win,cursor);
  return <section className="wm-research">
    <h3>{t("Research variables","논문 근거와 파생변수")}</h3>
    <div className="wm-selects"><label>{t("Derived variable","파생변수")}<select aria-label={t("Derived variable","파생변수")} value={base} onChange={e=>setBase(e.target.value)}>
      {options(family).map(k=><option key={k} value={k}>{describe(k).name[i]}</option>)}
    </select></label><label>{t("Lookback","계산 구간")}<select aria-label={t("Lookback","계산 구간")} value={win} onChange={e=>setWin(Number(e.target.value) as Lookback)}>
      {[30,60,180].map(s=><option key={s} value={s}>{s} s</option>)}</select></label></div>
    <p className="wm-feature-id"><code>{measure.key}</code> · {cursorTime(cursor-win)}–{cursorTime(cursor)}</p>
    <p className="wm-research-value"><strong>{formatFeature(measure.value)}</strong> {feature.unit}</p>
    <button type="button" className="wm-plot-choice" onClick={()=>onPlot(base,win)}>{t("Plot in three-device view","세 기기 화면에 그리기")}</button>
    {measure.value===null && <p>{t("Withheld by the signal-quality checks for this window.","이 구간의 신호 품질 조건을 충족하지 않아 값을 보류했습니다.")}</p>}
    <p>{feature.method[i]}</p>
    <dl className="wm-facts">{[
      [t("Prior synthetic median","사전 합성 중앙값"),formatFeature(measure.center)+" "+feature.unit],
      [t("Change from reference","기준 대비 차이"),formatFeature(measure.delta)+" "+feature.unit],
      [t("10 s change, per minute","직전 10초 변화, 분당 환산"),formatFeature(measure.changePerMinute)+" ("+feature.unit+")/min"],
      [t("Relative change","기준 대비 변화"),formatFeature(measure.percent)+" %"],
      [t("Robust deviation","강건 표준화 편차"),formatFeature(measure.z)+" z"],
    ].map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    <p className="wm-method-note">{t("Reference: 31 synthetic windows ending before this replay. Scale is 1.4826 × MAD. A flat reference has no z score.","재생 이전 합성 구간 31개의 중앙값과 1.4826 × MAD를 씁니다. 척도가 0이면 z값을 보류합니다.")}</p>
    <h4>{feature.relation[i]}</h4>
    {feature.ids.length===0 && <p>{t("The project defines this measurement without a clinical behavior association.","프로젝트의 공학적 측정값이며 임상적 행동 연관성은 지정하지 않았습니다.")}</p>}
    {feature.ids.flatMap(id=>papers[id].map(p=><div className="wm-study" key={p.doi}>
      <a href={"https://doi.org/"+p.doi} target="_blank" rel="noreferrer">{id} · {p.author}</a><p>{p.result[i]}</p></div>))}
    <p className="wm-method-note">{t("The trace review line is a display rule. Published group results do not set an individual alert threshold.","그래프의 검토선은 데모 표시 규칙입니다. 논문의 집단 결과를 개인 경보 임계값으로 쓰지 않습니다.")}</p>
  </section>;
}
