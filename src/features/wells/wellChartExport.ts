import { buildLineChartRows, type LineChartBrushRange } from "../../components/lineChartData";
import type { LineSeries } from "../../components/SimpleLineChart";
import { createWorkbook, excelDateFormat, excelDateInChile } from "../../utils/workbook";

export type PlottedWellRow = { timestamp: number; primary: number | null; type: string | null; secondary: number | null };
export type ChartAxis = "primary" | "secondary";
const types = { static: "Estático", dynamic: "Dinámico", unknown: "Otra" };

/**
 * Receives the exact filtered/aggregated series passed to the chart. Never re-fetches raw data.
 * `levelAxis` names the axis that plots the water level: its readings carry a type (static/dynamic).
 */
export const plottedWellRows = (
  primary: LineSeries[], secondary: LineSeries[], brushRange?: LineChartBrushRange, levelAxis?: ChartAxis,
): PlottedWellRow[] => {
  const validPoint = (point: LineSeries["points"][number]) => point.timestamp !== undefined && Number.isFinite(point.timestamp) && Number.isFinite(point.value);
  if (![...primary, ...secondary].some((series) => series.points.some(validPoint))) return [];
  const chartRows = buildLineChartRows([...primary, ...secondary]);
  const visibleTimestamps = new Set((brushRange
    ? chartRows.slice(brushRange.startIndex, brushRange.endIndex + 1)
    : chartRows).map((row) => row.timestamp));
  const visible = (point: LineSeries["points"][number]) => validPoint(point) && visibleTimestamps.has(point.timestamp);
  // The level side leads: daily static and dynamic levels can share a source/timestamp key.
  const levelLeads = levelAxis === "secondary";
  const [lead, other] = levelLeads ? [secondary, primary] : [primary, secondary];
  const otherBySourceTime = new Map<string, { timestamp: number; value: number }>();
  for (const series of other) {
    for (const point of series.points.filter(visible)) {
      otherBySourceTime.set(`${series.source}:${point.timestamp}`, { timestamp: point.timestamp!, value: point.value });
    }
  }
  const toRow = (timestamp: number, leadValue: number | null, otherValue: number | null, type: string | null) => ({
    timestamp,
    primary: levelLeads ? otherValue : leadValue,
    type,
    secondary: levelLeads ? leadValue : otherValue,
  });
  const leadKeys = new Set<string>();
  const rows: PlottedWellRow[] = lead.flatMap((series) => series.points.filter(visible).map((point) => {
    const key = `${series.source}:${point.timestamp}`;
    leadKeys.add(key);
    return toRow(point.timestamp!, point.value, otherBySourceTime.get(key)?.value ?? null,
      levelAxis ? types[point.condition ?? "unknown"] : null);
  }));
  for (const [key, point] of otherBySourceTime) if (!leadKeys.has(key)) rows.push(toRow(point.timestamp, null, point.value, null));
  return rows.sort((a, b) => a.timestamp - b.timestamp);
};

export type ChartWorkbookColumns = { primaryLabel: string; secondaryLabel?: string; levelAxis?: ChartAxis };

export const createChartWorkbook = async (
  rows: PlottedWellRow[], { primaryLabel, secondaryLabel, levelAxis }: ChartWorkbookColumns,
) => {
  const workbook = await createWorkbook();
  const sheet = workbook.addWorksheet("Mediciones");
  const typeColumn = { header: "Tipo", key: "type", width: 18 };
  sheet.columns = [
    { header: "Fecha", key: "date", width: 23 },
    { header: primaryLabel, key: "primary", width: 26 },
    ...(levelAxis === "primary" ? [typeColumn] : []),
    ...(secondaryLabel ? [{ header: secondaryLabel, key: "secondary", width: 26 }] : []),
    ...(secondaryLabel && levelAxis === "secondary" ? [typeColumn] : []),
  ];
  for (const row of rows) sheet.addRow({ date: excelDateInChile(row.timestamp), ...row });
  sheet.getColumn("date").numFmt = excelDateFormat;
  sheet.getColumn("primary").numFmt = "0.###############";
  if (secondaryLabel) sheet.getColumn("secondary").numFmt = "0.###############";
  sheet.getRow(1).font = { bold: true };
  sheet.views = [{ state: "frozen", ySplit: 1 }];
  sheet.autoFilter = `A1:${String.fromCharCode(64 + sheet.columns.length)}1`;
  return workbook;
};

export const chartExportFilename = (well: string, variable: string, rows: PlottedWellRow[]) => {
  const safe = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 80);
  const day = (timestamp: number) => excelDateInChile(timestamp).toISOString().slice(0, 10);
  return `Pozo_${safe(well)}_${safe(variable || "Nivel")}_${day(rows[0].timestamp)}_${day(rows.at(-1)!.timestamp)}.xlsx`;
};
