import type { ChartPoint, Series } from './types.ts';

/** A quality gate: absence or rejected quality must stay an explicit gap. */
export function maskPoint(point: ChartPoint): ChartPoint {
  if (point.quality === 'valid' || point.quality === 'usable_with_caution') {
    return { ...point };
  }
  return { ...point, reference: null, estimate: null, low: null, high: null };
}

/** Reject malformed input rather than silently sorting, interpolating, or coercing. */
export function validateSeries(series: Series): void {
  let previous = Number.NEGATIVE_INFINITY;
  for (const point of series.points) {
    if (!Number.isFinite(point.at) || point.at <= previous) {
      throw new Error(`${series.id}: timestamps must be finite and strictly increasing.`);
    }
    for (const field of ['reference', 'estimate', 'low', 'high'] as const) {
      const value = point[field];
      if (value !== null && !Number.isFinite(value)) {
        throw new Error(`${series.id}: ${field} must be a finite value or null.`);
      }
    }
    if ((point.low === null) !== (point.high === null)) {
      throw new Error(`${series.id}: a baseline band requires both bounds.`);
    }
    if (point.low !== null && point.high !== null && point.low > point.high) {
      throw new Error(`${series.id}: baseline lower bound exceeds its upper bound.`);
    }
    previous = point.at;
  }
}

export type ChartData = [number[], (number | null)[], (number | null)[], (number | null)[], (number | null)[]];

/** uPlot uses seconds. Each row retains a shared timestamp, including null gaps. */
export function getChartData(series: Series): ChartData {
  validateSeries(series);
  const data: ChartData = [[], [], [], [], []];
  for (const source of series.points) {
    const point = maskPoint(source);
    data[0].push(point.at / 1000);
    data[1].push(point.reference);
    data[2].push(point.estimate);
    data[3].push(point.low);
    data[4].push(point.high);
  }
  return data;
}
