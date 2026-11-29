import { useEffect, useId, useMemo, useRef } from 'react';
import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';
import { getChartData } from '../data/selectors';
import type { Locale, Series, WindowInterval } from '../data/types';
import { clock, copy } from '../ui';

interface Props {
  series: Series;
  locale: Locale;
  dark?: boolean;
  height?: number;
  intervals?: WindowInterval[];
  selected?: WindowInterval | null;
  focus?: [number, number];
  markers?: number[];
  onSelect?: (at: number) => void;
}

/** Canvas is reserved for data. Null values are never interpolated or joined. */
export function SignalChart({ series, locale, dark = false, height = 250, intervals = [], selected,
  focus, markers = [], onSelect }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const selectRef = useRef(onSelect);
  selectRef.current = onSelect;
  const plotRef = useRef<uPlot | null>(null);
  const captionId = useId();
  const data = useMemo(() => getChartData(series), [series]);
  const intervalKey = JSON.stringify(intervals);
  const markerKey = JSON.stringify(markers);
  const focusStart = focus?.[0];
  const focusEnd = focus?.[1];
  const hasData = data[2].some((value) => value !== null);

  useEffect(() => {
    const element = host.current;
    if (!element || !hasData) return;
    const textColor = dark ? '#d6e4f1' : '#64738a';
    const gaps: [number, number][] = [];
    let gapStart: number | null = null;
    series.points.forEach((point, index) => {
      const unavailable = data[2][index] === null;
      if (unavailable && gapStart === null) gapStart = point.at;
      if (gapStart !== null && (!unavailable || index === series.points.length - 1)) {
        gaps.push([gapStart, point.at]); gapStart = null;
      }
    });
    const options: uPlot.Options = {
      width: Math.max(220, element.clientWidth), height,
      padding: [18, 24, 0, 24],
      legend: { show: false },
      cursor: { drag: { x: false, y: false, setScale: false }, points: { show: false } },
      scales: {
        x: { time: true, ...(focusStart !== undefined && focusEnd !== undefined
          ? { range: [focusStart / 1000, focusEnd / 1000] as [number, number] } : {}) },
        y: { range: [0, 1.3] },
      },
      axes: [
        { stroke: textColor, grid: { show: false }, ticks: { stroke: dark ? '#425769' : '#ccd7e4', size: 5 },
          font: '13px system-ui, sans-serif', size: 36, space: 85,
          values: (_plot, ticks) => {
            if (ticks.length < 2 || ticks[1] - ticks[0] >= 60) return ticks.map(value => clock(value * 1000));
            const precise = new Intl.DateTimeFormat('en-GB', {
              hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Seoul',
            });
            return ticks.map(value => precise.format(value * 1000));
          } },
        { show: false },
      ],
      series: [
        {},
        { label: 'EEG reference', show: dark, stroke: '#31ded0', width: 2.5, spanGaps: false, points: { show: false } },
        { label: 'Watch estimate', stroke: dark ? '#97d8ff' : '#079c96', width: 2.5,
          dash: [2, 7], cap: 'round', spanGaps: false, points: { show: false } },
        { label: 'Baseline lower', width: 0, stroke: 'transparent', spanGaps: false, points: { show: false } },
        { label: 'Baseline upper', width: 0, stroke: 'transparent', spanGaps: false, points: { show: false } },
      ],
      bands: dark ? [] : [{ series: [4, 3], fill: 'rgba(7, 143, 132, 0.075)' }],
      hooks: {
        drawClear: [(plot) => {
          const { ctx, bbox } = plot;
          ctx.save();
          ctx.beginPath(); ctx.rect(bbox.left, bbox.top, bbox.width, bbox.height); ctx.clip();
          const shade = (start: number, end: number, color: string) => {
            const x1 = plot.valToPos(start / 1000, 'x', true);
            const x2 = plot.valToPos(end / 1000, 'x', true);
            ctx.fillStyle = color; ctx.fillRect(x1, bbox.top, x2 - x1, bbox.height);
          };
          gaps.forEach(([start, end]) => shade(start, end, dark ? '#294457' : '#eff2f5'));
          if (selected && selected.kind !== 'unassessed') {
            shade(selected.start, selected.end, dark ? 'rgba(214, 153, 30, .22)' : 'rgba(7, 143, 132, .07)');
          }
          ctx.restore();
        }],
        draw: [(plot) => {
          const { ctx, bbox } = plot;
          const density = window.devicePixelRatio || 1;
          ctx.save();
          ctx.beginPath(); ctx.rect(bbox.left, bbox.top, bbox.width, bbox.height); ctx.clip();
          ctx.font = `${12 * density}px system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.fillStyle = textColor;
          gaps.forEach(([start, end]) => {
            const left = plot.valToPos(start / 1000, 'x', true);
            const right = plot.valToPos(end / 1000, 'x', true);
            if (right - left > 45 * density) {
              ctx.fillText(copy(locale, '신호 부족', 'Signal gap'), (left + right) / 2, bbox.top + 27 * density);
            }
          });
          markers.forEach((at) => {
            const index = series.points.findIndex((point) => point.at >= at);
            const value = data[2][index];
            if (index < 0 || value === null || value === undefined) return;
            const x = plot.valToPos(at / 1000, 'x', true);
            const y = plot.valToPos(value, 'y', true);
            ctx.strokeStyle = '#079c96'; ctx.lineWidth = density;
            ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, bbox.top + bbox.height); ctx.stroke();
            ctx.fillStyle = '#079c96'; ctx.beginPath(); ctx.arc(x, y, 4.5 * density, 0, Math.PI * 2); ctx.fill();
          });
          if (selected && selected.kind === 'difference') {
            ctx.strokeStyle = '#dda639'; ctx.lineWidth = 1.3 * density; ctx.setLineDash([4 * density, 4 * density]);
            [selected.start, selected.end].forEach((at) => {
              const x = plot.valToPos(at / 1000, 'x', true);
              ctx.beginPath(); ctx.moveTo(x, bbox.top); ctx.lineTo(x, bbox.top + bbox.height); ctx.stroke();
            });
          }
          ctx.restore();
        }],
      },
    };
    const plot = new uPlot(options, data, element);
    plotRef.current = plot;
    const onClick = (event: MouseEvent) => {
      const rect = plot.over.getBoundingClientRect();
      selectRef.current?.(plot.posToVal(event.clientX - rect.left, 'x') * 1000);
    };
    plot.over.addEventListener('click', onClick);
    const observer = new ResizeObserver(([entry]) => {
      const width = Math.floor(entry.contentRect.width);
      if (width > 0 && Math.abs(plot.width - width) > 1) plot.setSize({ width, height });
    });
    observer.observe(element);
    return () => { observer.disconnect(); plot.over.removeEventListener('click', onClick); plot.destroy(); plotRef.current = null; };
  }, [data, series, locale, dark, height, intervalKey, selected, markerKey, focusStart, focusEnd, hasData]);

  return <figure className={`sb-chart${dark ? ' sb-chart--dark' : ''}`} aria-describedby={captionId}>
    {hasData ? <div ref={host} className="sb-chart-canvas" role="img"
      aria-label={`${series.label[locale]}. ${dark
        ? copy(locale, '실선은 참고 관측, 점선은 워치 추정입니다. 신호가 없는 구간은 비어 있습니다.', 'Solid lines are reference observations; dotted lines are watch estimates. Missing intervals are left empty.')
        : copy(locale, '점선은 워치 추정, 밝은 영역은 평소 범위입니다. 신호가 없는 구간은 비어 있습니다.', 'The dotted line is the watch estimate and the shaded band is the usual range. Missing intervals are left empty.')}`} />
      : <div className="sb-chart-empty" style={{ minHeight: height }}><strong>{copy(locale, '확인할 신호가 부족해요', 'Not enough signal to review')}</strong>
        <p>{copy(locale, '신호를 확인할 때까지 변화 여부를 판단하지 않아요.', 'Changes will remain unassessed until signal is available.')}</p></div>}
    <figcaption id={captionId}>{series.unit[locale]}<span>{copy(locale, '합성 예시', 'Simulated example')}</span></figcaption>
  </figure>;
}
