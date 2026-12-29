import type { LineSeries } from "../../components/SimpleLineChart";

/** A zero-based axis starts at 0 and only goes below it to show negative readings. */
export const getSeriesDomain = (series: LineSeries[], zeroBased = false) => {
  const values = series.flatMap((item) => item.points.map((point) => point.value));
  if (values.length === 0) return zeroBased ? [0, 1] as const : [-0.1, 0.1] as const;
  const dataMin = Math.min(...values);
  const max = Math.max(...values);
  const min = zeroBased ? Math.min(0, dataMin) : dataMin;
  const padding = Math.max((max - min) * 0.05, Math.abs(max) * 0.01, 0.1);
  return [zeroBased && dataMin >= 0 ? 0 : min - padding, max + padding] as const;
};
