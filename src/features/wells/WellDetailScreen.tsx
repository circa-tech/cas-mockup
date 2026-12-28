import type { LineChartBrushRange } from "../../components/lineChartData";
import { chartExportFilename, createChartWorkbook, plottedWellRows } from "./wellChartExport";
import { downloadWorkbook } from "../../utils/workbook";
import { ArrowLeft, ClipboardPlus, Download, FolderOpen, Pencil, Settings2 } from "lucide-react";
import { type Dispatch, type ReactNode, type SetStateAction, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Panel } from "../../components/Panel";
import { RemoteDataState } from "../../components/RemoteDataState";
import { SimpleLineChart, type LinePoint, type LineSeries } from "../../components/SimpleLineChart";
import { StatusLeafletMap } from "../../components/StatusLeafletMap";
import {
  fetchWellMeasurementHistory,
  type WellMeasurementHistoryPoint,
  type WellMeasurementHistoryResponse,
  type WellMeasurementHistoryResolution,
  type WellRegistryEntry,
} from "../../services/wellsApi";
import { queryKeys } from "../../lib/queryKeys";
import { geographicToUtm, parseUtmZone } from "./coordinateConversion";
import type { WellMapPoint, WellMeasurementVariable } from "../../data/mockupData";
import type { RemoteLoadStatus } from "../../types/remote";
import { chileTimeZone, dateInChile, toZonedDateTimeIso, formatRelativeAge } from "../../utils/date";
import { freshnessClassMap } from "../../utils/freshness";
import { WellDataDialog } from "./WellDataDialog";
import { WellPhotos } from "./WellPhotos";
import { shortStatusLabel } from "./WellsSelectionScreen";

type WellDetailScreenProps = {
  authIdToken: string | null;
  /** Chart controls are kept while the user moves between wells. */
  chartPreferences: WellChartPreferences;
  onChartPreferencesChange: Dispatch<SetStateAction<WellChartPreferences>>;
  canAddMeasurement: boolean;
  canEditWell: boolean;
  /** Administrators and the well's measurement writers upload and delete photos. */
  canManagePhotos: boolean;
  entry: WellRegistryEntry | undefined;
  isLoggedIn: boolean;
  notice?: ReactNode;
  now: Date;
  onAddMeasurement: () => void;
  onBack: (() => void) | null;
  onEditWell: () => void;
  /** Only when there is no selection screen to reach it from (single-well users). */
  onManageWells: (() => void) | null;
  status: RemoteLoadStatus;
  subsector: string;
  well: WellMapPoint;
};

type LevelCondition = NonNullable<LinePoint["condition"]>;
type MeasurementSource = "api" | "manual";
type SelectableLevelCondition = LevelCondition;

const chartVariables: { value: WellMeasurementVariable; label: string; unit: string }[] = [
  { value: "waterTableDepth", label: "Nivel freático", unit: "m" },
  { value: "flowRate", label: "Caudal", unit: "L/s" },
  { value: "pressure", label: "Presión", unit: "" },
  { value: "ph", label: "pH", unit: "" },
  { value: "conductivity", label: "Conductividad", unit: "" },
  { value: "totalizer", label: "Totalizador", unit: "" },
];

const secondaryChartVariables = chartVariables.filter(
  (variable) => variable.value !== "waterTableDepth",
);
const levelSeriesColors: Record<SelectableLevelCondition, string> = {
  static: "#0072B2",
  dynamic: "#B74700",
  unknown: "#4B5563",
};
const secondarySeriesColor = "#007A59";

type ChartPeriod = "24h" | "7d" | "1m" | "3m" | "6m" | "1y" | "all";

export type WellChartPreferences = {
  period: ChartPeriod;
  secondaryVariable: WellMeasurementVariable | null;
  levelConditions: SelectableLevelCondition[];
  sources: MeasurementSource[];
};

export const defaultWellChartPreferences: WellChartPreferences = {
  period: "7d",
  secondaryVariable: "flowRate",
  levelConditions: ["static", "dynamic", "unknown"],
  sources: ["api", "manual"],
};

const chartPeriodOptions: { value: ChartPeriod; label: string }[] = [
  { value: "24h", label: "Últimas 24 Horas" },
  { value: "7d", label: "Últimos 7 Días" },
  { value: "1m", label: "Último Mes" },
  { value: "3m", label: "Últimos 3 Meses" },
  { value: "6m", label: "Últimos 6 Meses" },
  { value: "1y", label: "Último Año" },
  { value: "all", label: "Todo el historial" },
];

const measurementSourceOptions: { value: MeasurementSource; label: string }[] = [
  { value: "api", label: "Medición API" },
  { value: "manual", label: "Medición manual" },
];
const levelConditionOptions: { value: SelectableLevelCondition; label: string }[] = [
  { value: "static", label: "Nivel estático" },
  { value: "dynamic", label: "Nivel dinámico" },
  { value: "unknown", label: "Otra" },
];

const formatMeters = (value: number) =>
  `${new Intl.NumberFormat("es-CL", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value)} m`;

const formatOptionalNumber = (
  value: number | string | null | undefined,
  fractionDigits: number,
) => {
  if (value === null || value === undefined || String(value).trim() === "") {
    return "Sin dato";
  }
  const numericValue = Number(value);
  if (!Number.isFinite(numericValue)) return "Sin dato";
  return new Intl.NumberFormat("es-CL", {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(numericValue);
};

const formatOptionalMeters = (value: number | string | null | undefined) => {
  const formatted = formatOptionalNumber(value, 2);
  return formatted === "Sin dato" ? formatted : `${formatted} m`;
};

const hasMetadataValue = (value: number | string | null | undefined) =>
  value !== null && value !== undefined && String(value).trim() !== "";

const toLevelChartSeries = (
  well: WellMapPoint,
  selectedConditions: SelectableLevelCondition[],
  selectedSources: MeasurementSource[],
  showDailyPoints: boolean,
): LineSeries[] => {
  const levelBySource = well.measurementSeriesByVariable?.waterTableDepth;
  return ([
    { source: "api" as const, label: "Medición API", points: levelBySource?.telemetry ?? [] },
    { source: "manual" as const, label: "Medición manual", points: levelBySource?.manual ?? [] },
  ]).flatMap(({ source, label, points }) => {
    if (!selectedSources.includes(source)) return [];
    return ([
      { condition: "static" as const, conditionLabel: "estático", strokeDasharray: null },
      { condition: "dynamic" as const, conditionLabel: "dinámico", strokeDasharray: "6 4" },
      { condition: "unknown" as const, conditionLabel: "Otra", strokeDasharray: "2 3" },
    ]).flatMap(({ condition, conditionLabel, strokeDasharray }) => {
      if (!selectedConditions.includes(condition)) return [];
      const conditionPoints = points.filter((point) => point.condition === condition);
      return conditionPoints.length > 0
        ? [{
            label: condition === "unknown"
              ? `${label} · ${conditionLabel}`
              : `${label} · Nivel ${conditionLabel}`,
            source,
            color: levelSeriesColors[condition],
            points: conditionPoints,
            markerShape: source === "manual" ? "square" : "circle",
            showDots: showDailyPoints,
            ...(strokeDasharray ? { strokeDasharray } : {}),
            unit: "m",
            yAxisId: "primary" as const,
            connectNulls: true,
          }]
        : [];
    });
  });
};

const toVariableChartSeries = (
  well: WellMapPoint,
  variable: (typeof secondaryChartVariables)[number],
  selectedSources: MeasurementSource[],
): LineSeries[] => {
  const sourceSeries = well.measurementSeriesByVariable?.[variable.value];
  return ([
    { source: "api" as const, label: "telemetría", points: sourceSeries?.telemetry ?? [] },
    { source: "manual" as const, label: "manual", points: sourceSeries?.manual ?? [] },
  ]).flatMap(({ source, label, points }) => selectedSources.includes(source) && points.length > 0
    ? [{
        label: `${variable.label} · ${label}`,
        source,
        color: secondarySeriesColor,
        strokeDasharray: "10 3 2 3",
        points,
        markerShape: source === "manual" ? "square" : "circle",
        unit: variable.unit,
        yAxisId: "secondary" as const,
        connectNulls: true,
      }]
    : []);
};

const getSeriesDomain = (series: LineSeries[]) => {
  const values = series.flatMap((item) => item.points.map((point) => point.value));
  if (values.length === 0) return [-0.1, 0.1] as const;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const padding = Math.max((max - min) * 0.05, Math.abs(max) * 0.01, 0.1);
  return [min - padding, max + padding] as const;
};

const getPeriodStart = (now: Date, period: ChartPeriod): number | null => {
  const start = new Date(now);
  switch (period) {
    case "24h":
      start.setTime(now.getTime() - 24 * 60 * 60 * 1000);
      break;
    case "7d":
      start.setTime(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      break;
    case "1m":
    case "3m":
    case "6m":
    case "1y": {
      const months = { "1m": 1, "3m": 3, "6m": 6, "1y": 12 }[period];
      const day = start.getDate();
      start.setDate(1);
      start.setMonth(start.getMonth() - months);
      const lastDayOfTargetMonth = new Date(
        start.getFullYear(),
        start.getMonth() + 1,
        0,
      ).getDate();
      start.setDate(Math.min(day, lastDayOfTargetMonth));
      break;
    }
    case "all":
      return null;
  }
  return start.getTime();
};

const filterSeriesByPeriod = (
  series: LineSeries[],
  period: ChartPeriod,
  now: Date,
  resolution: WellMeasurementHistoryResponse["resolution"],
): LineSeries[] => {
  const start = getPeriodStart(now, period);
  if (start === null) return series;

  const startOfDay = (timestamp: number) => {
    const date = new Date(timestamp);
    date.setHours(0, 0, 0, 0);
    return date.getTime();
  };
  const endOfDay = (timestamp: number) => {
    const date = new Date(timestamp);
    date.setHours(23, 59, 59, 999);
    return date.getTime();
  };
  const startTimestamp = resolution === "daily" ? startOfDay(start) : start;
  const endTimestamp = resolution === "daily" ? endOfDay(now.getTime()) : now.getTime();

  return series.map((item) => ({
    ...item,
    points: item.points.filter((point) =>
      point.timestamp !== undefined && point.timestamp >= startTimestamp && point.timestamp <= endTimestamp,
    ),
  }));
};

const formatLocalDateParam = dateInChile;

const getChartHistoryRange = (now: Date, period: ChartPeriod) => {
  const start = getPeriodStart(now, period);
  return {
    ...(start === null ? {} : { start_date: formatLocalDateParam(new Date(start)) }),
    end_date: formatLocalDateParam(now),
  };
};

const getChartHistoryResolution = (period: ChartPeriod): WellMeasurementHistoryResolution =>
  period === "24h" || period === "7d" ? "native" : "daily";

const historyMetricByVariable: Record<WellMeasurementVariable, string> = {
  waterTableDepth: "water_table_depth",
  flowRate: "flow_rate",
  pressure: "pressure",
  ph: "ph",
  conductivity: "conductivity",
  totalizer: "totalizer",
};

const getDailyTimestamp = (measurementDate: string) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(measurementDate);
  if (!match) return Number.NaN;
  return Date.parse(toZonedDateTimeIso(measurementDate.slice(0, 10), "12:00:00") ?? "");
};

const toHistoryLinePoint = (
  point: WellMeasurementHistoryPoint,
  variable: WellMeasurementVariable,
  resolution: WellMeasurementHistoryResponse["resolution"],
): LinePoint[] => {
  const value = point.values[historyMetricByVariable[variable]];
  const timestamp = resolution === "daily"
    ? getDailyTimestamp(point.measurement_date)
    : Date.parse(point.measured_at);
  if (value === null || value === undefined || !Number.isFinite(timestamp)) return [];
  return [{
    label: new Intl.DateTimeFormat("es-CL", {
      timeZone: chileTimeZone,
      day: "2-digit",
      ...(resolution === "native" ? { hour: "2-digit", hourCycle: "h23" as const, minute: "2-digit" } : {}),
      month: "2-digit",
    }).format(new Date(timestamp)),
    timestamp,
    ...(variable === "waterTableDepth"
      ? { condition: point.water_level_condition ?? "unknown" }
      : {}),
    value,
  }];
};

const collapseDailyVariablePoints = (
  points: WellMeasurementHistoryPoint[],
  variable: WellMeasurementVariable,
) => {
  const metric = historyMetricByVariable[variable];
  const groups = new Map<string, WellMeasurementHistoryPoint[]>();
  for (const point of points) {
    if (point.values[metric] === null || point.values[metric] === undefined) continue;
    const key = `${point.measurement_date}:${point.source ?? "unknown"}`;
    groups.set(key, [...(groups.get(key) ?? []), point]);
  }

  return [...groups.values()].map((group) => {
    const latest = group.reduce((current, point) =>
      Date.parse(point.measured_at) > Date.parse(current.measured_at) ? point : current,
    );
    const latestValue = latest.values[metric] ?? null;
    const value = variable === "totalizer"
      ? latestValue
      : group.reduce((sum, point) => {
          const count = point.count?.[metric] ?? 1;
          return sum + (point.values[metric] ?? 0) * count;
        }, 0) / group.reduce((sum, point) => sum + (point.count?.[metric] ?? 1), 0);

    return {
      ...latest,
      values: { ...latest.values, [metric]: value },
    };
  });
};

const buildHistoricalMeasurementSeries = (
  points: WellMeasurementHistoryPoint[],
  resolution: WellMeasurementHistoryResponse["resolution"],
): NonNullable<WellMapPoint["measurementSeriesByVariable"]> => {
  const result: NonNullable<WellMapPoint["measurementSeriesByVariable"]> = {};
  for (const variable of chartVariables) {
    const variablePoints = resolution === "daily" && variable.value !== "waterTableDepth"
      ? collapseDailyVariablePoints(points, variable.value)
      : points;
    const bySource = (source?: MeasurementSource) => variablePoints
      .filter((point) => source === undefined || point.source === source)
      .flatMap((point) => toHistoryLinePoint(point, variable.value, resolution));
    result[variable.value] = {
      all: bySource(),
      manual: bySource("manual"),
      telemetry: bySource("api"),
    };
  }
  return result;
};

const formatReadingDate = (value: string) => new Intl.DateTimeFormat("es-CL", {
  timeZone: chileTimeZone,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
}).format(new Date(value));

type CurrentReading = { value: number; measuredAt: string } | null;

/** The latest totalizer reading in the history the record already loads. */
const latestTotalizer = (points: readonly WellMeasurementHistoryPoint[]): CurrentReading =>
  points.reduce<CurrentReading>((latest, point) => {
    const value = point.values.totalizer;
    if (value === null || value === undefined || !Number.isFinite(value)) return latest;
    return !latest || Date.parse(point.measured_at) > Date.parse(latest.measuredAt)
      ? { value, measuredAt: point.measured_at }
      : latest;
  }, null);

const latestSeriesReading = (points: readonly LinePoint[] | undefined): CurrentReading => {
  const last = points?.at(-1);
  return last?.timestamp === undefined ? null : { value: last.value, measuredAt: new Date(last.timestamp).toISOString() };
};

export function WellDetailScreen({
  authIdToken,
  chartPreferences,
  onChartPreferencesChange,
  canAddMeasurement,
  canEditWell,
  canManagePhotos,
  entry,
  isLoggedIn,
  notice,
  now,
  onAddMeasurement,
  onBack,
  onEditWell,
  onManageWells,
  status,
  subsector,
  well,
}: WellDetailScreenProps) {
  const [chartBrush, setChartBrush] = useState<{ scope: string; range: LineChartBrushRange } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [dataDialogOpen, setDataDialogOpen] = useState(false);
  const preference = <K extends keyof WellChartPreferences>(key: K) =>
    (value: SetStateAction<WellChartPreferences[K]>) => onChartPreferencesChange((current) => ({
      ...current,
      [key]: typeof value === "function"
        ? (value as (previous: WellChartPreferences[K]) => WellChartPreferences[K])(current[key])
        : value,
    }));
  const {
    period: selectedChartPeriod,
    secondaryVariable: selectedSecondaryVariable,
    levelConditions: selectedLevelConditions,
    sources: selectedMeasurementSources,
  } = chartPreferences;
  const setSelectedChartPeriod = preference("period");
  const setSelectedSecondaryVariable = preference("secondaryVariable");
  const setSelectedLevelConditions = preference("levelConditions");
  const setSelectedMeasurementSources = preference("sources");
  const historyRange = getChartHistoryRange(now, selectedChartPeriod);
  const historyResolution = getChartHistoryResolution(selectedChartPeriod);
  const historyWellId = entry?.id ?? well.id;
  const historyQuery = useQuery({
    queryKey: queryKeys.wells.history(authIdToken, historyWellId, historyRange, historyResolution),
    queryFn: ({ signal }) => fetchWellMeasurementHistory(
      authIdToken,
      historyWellId,
      historyRange,
      {
        resolution: historyResolution,
        maxPoints: historyResolution === "native" ? 20_000 : 1_200,
        signal,
      },
    ),
    enabled: isLoggedIn && status === "ready" && Boolean(authIdToken && historyWellId),
    staleTime: 5 * 60 * 1000,
  });
  const measurementSourceSummary = selectedMeasurementSources.length === measurementSourceOptions.length
    ? "Medición API y manual"
    : measurementSourceOptions
      .filter((source) => selectedMeasurementSources.includes(source.value))
      .map((source) => source.label)
      .join(", ") || "Ningún origen";
  const levelConditionSummary = selectedLevelConditions.length === levelConditionOptions.length
    ? "Todos los tipos de nivel"
    : levelConditionOptions
      .filter((condition) => selectedLevelConditions.includes(condition.value))
      .map((condition) => condition.label)
      .join(", ") || "Ninguna condición";

  const chartResolution = isLoggedIn
    ? historyQuery.data?.resolution ?? historyResolution
    : "native";
  const secondaryVariable = secondaryChartVariables.find(
    (variable) => variable.value === selectedSecondaryVariable,
  );
  const secondaryAxisLabel = secondaryVariable
    ? `${secondaryVariable.label}${secondaryVariable.unit ? ` (${secondaryVariable.unit})` : ""}`
    : undefined;

  // A new data array makes the Recharts brush reset its drag state.
  // Keep these series stable when only the visible range changes.
  const { primaryChartSeries, secondaryChartSeries, selectedChartSeries } = useMemo(() => {
    const chartWell = !isLoggedIn ? well : {
      ...well,
      measurementSeriesByVariable: buildHistoricalMeasurementSeries(
        historyQuery.data?.points ?? [],
        chartResolution,
      ),
    };
    const primary = filterSeriesByPeriod(toLevelChartSeries(
      chartWell,
      selectedLevelConditions,
      selectedMeasurementSources,
      chartResolution === "daily",
    ), selectedChartPeriod, now, chartResolution);
    const secondary = secondaryVariable ? filterSeriesByPeriod(
      toVariableChartSeries(chartWell, secondaryVariable, selectedMeasurementSources),
      selectedChartPeriod, now, chartResolution,
    ) : [];
    const levelPoints = primary.flatMap((series) => series.points);
    return {
      primaryChartSeries: primary,
      secondaryChartSeries: secondary,
      selectedChartSeries: levelPoints.length > 0 ? [...primary, ...secondary] : [],
    };
  }, [chartResolution, historyQuery.data, isLoggedIn, now, secondaryVariable, selectedChartPeriod,
    selectedLevelConditions, selectedMeasurementSources, well]);

  // A different selection or delivered history starts at full range.
  const brushScope = JSON.stringify([
    historyWellId, selectedChartPeriod, historyRange.start_date, historyRange.end_date,
    selectedSecondaryVariable, selectedLevelConditions, selectedMeasurementSources,
    isLoggedIn ? historyQuery.dataUpdatedAt : well.measurementSeriesByVariable,
  ]);

  const latitude = entry?.lat ?? well.lat;
  const longitude = entry?.lng ?? well.lng;
  const storedUtmZone = parseUtmZone(entry?.huso ?? "");
  const calculatedUtm = geographicToUtm(latitude, longitude, storedUtmZone?.zone);
  const utmEasting = hasMetadataValue(entry?.utmEasting) ? entry?.utmEasting : calculatedUtm?.easting;
  const utmNorthing = hasMetadataValue(entry?.utmNorthing) ? entry?.utmNorthing : calculatedUtm?.northing;
  const utmZone = hasMetadataValue(entry?.huso)
    ? entry?.huso
    : calculatedUtm
      ? `${calculatedUtm.zone}${calculatedUtm.hemisphere}`
      : null;
  const datum = hasMetadataValue(entry?.datum) ? entry?.datum : calculatedUtm ? "WGS84" : null;
  const totalizer = isLoggedIn
    ? latestTotalizer(historyQuery.data?.points ?? [])
    : latestSeriesReading(well.measurementSeriesByVariable?.totalizer?.all);
  const currentReadings: [string, CurrentReading, (value: number) => string][] = [
    ["Nivel dinámico", well.latestDynamicLevel ?? null, formatMeters],
    ["Nivel estático", well.latestStaticLevel ?? null, formatMeters],
    ["Caudal", well.latestFlow ?? null, (value) => `${formatOptionalNumber(value, 2)} L/s`],
    ["Totalizador", totalizer, (value) => `${formatOptionalNumber(value, 0)} m³`],
  ];
  const titular = entry?.titularName?.trim() || null;
  // Only web links open as the information folder; the API validates them too.
  const folderUrl = /^https?:\/\//i.test(entry?.externalFolderUrl?.trim() ?? "")
    ? entry!.externalFolderUrl!.trim()
    : null;
  const codigoObra = entry?.codigoObra?.trim() || null;

  if (chartBrush && chartBrush.scope !== brushScope) setChartBrush(null);
  const brushRange = chartBrush?.scope === brushScope ? chartBrush.range : undefined;
  const exportRows = plottedWellRows(primaryChartSeries, secondaryChartSeries, brushRange);
  const chartLabelCount = new Set(
    selectedChartSeries.flatMap((item) => item.points.map((point) => point.label)),
  ).size;
  const [minSeriesValue, maxSeriesValue] = getSeriesDomain(primaryChartSeries);
  const [minSecondaryValue, maxSecondaryValue] = getSeriesDomain(secondaryChartSeries);
  return (
    <div className="view-stack well-monitoring well-detail">
      <div className="well-detail-head">
        {onBack && (
          <a
            href="#pozos"
            className="well-back-link"
            onClick={(event) => {
              event.preventDefault();
              onBack();
            }}
          >
            <ArrowLeft size={16} aria-hidden="true" />
            Todos los pozos
          </a>
        )}
        <div className="well-page-head">
          <div className="well-detail-title">
            <div>
              <h2>{well.name}</h2>
              <span className={`status-pill ${freshnessClassMap[well.status]}`}>
                {shortStatusLabel[well.status]}
              </span>
            </div>
            <p>
              {[titular ?? "Sin titular", subsector, `último dato ${formatRelativeAge(well.lastUpdate, now).toLocaleLowerCase("es-CL")}`].join(" · ")}
            </p>
          </div>
          {(folderUrl || canEditWell || canAddMeasurement || onManageWells) && (
            <div className="well-page-actions">
              {folderUrl && (
                <a className="well-action" href={folderUrl} target="_blank" rel="noopener noreferrer">
                  <FolderOpen size={16} aria-hidden="true" />
                  Carpeta de información
                </a>
              )}
              {onManageWells && (
                <button type="button" className="well-action" onClick={onManageWells}>
                  <Settings2 size={16} aria-hidden="true" />
                  Administrar pozos
                </button>
              )}
              {canEditWell && (
                <button type="button" className="well-action" onClick={onEditWell}>
                  <Pencil size={16} aria-hidden="true" />
                  Editar pozo
                </button>
              )}
              {canAddMeasurement && (
                <button type="button" className="well-action is-primary" onClick={onAddMeasurement}>
                  <ClipboardPlus size={16} aria-hidden="true" />
                  Agregar medición
                </button>
              )}
            </div>
          )}
        </div>
      </div>
      {notice}

      <section className="panel well-record" aria-label={`Ficha de ${well.name}`}>
        <div className={entry ? "well-record-top has-photos" : "well-record-top"}>
          {entry && (
            <WellPhotos
              authIdToken={authIdToken}
              canManage={canManagePhotos}
              wellId={entry.id}
              wellName={well.name}
            />
          )}
          <div className="well-record-main">
            <div className="detail-kpi-grid well-record-current" aria-label="Datos actuales">
              {currentReadings.map(([label, reading, format]) => (
                <article className="detail-kpi" key={label}>
                  <span>{label}</span>
                  <strong>{reading ? format(reading.value) : "Sin registros"}</strong>
                  {reading && <time dateTime={reading.measuredAt}>{formatReadingDate(reading.measuredAt)}</time>}
                </article>
              ))}
            </div>
            <div className="well-record-body">
              <section className="well-record-section" aria-labelledby="well-record-features">
                <h3 id="well-record-features">Características</h3>
                <dl className="well-record-list">
                  <div><dt>Titular</dt><dd className={titular ? "" : "is-missing"}>{titular ?? "Sin dato"}</dd></div>
                  <div><dt>Código de obra</dt><dd className={codigoObra ? "" : "is-missing"}>{codigoObra ?? "Sin dato"}</dd></div>
                  <div>
                    <dt>Profundidad de bomba</dt>
                    <dd className={hasMetadataValue(entry?.pumpDepth) ? "" : "is-missing"}>{formatOptionalMeters(entry?.pumpDepth)}</dd>
                  </div>
                  <div><dt>Subsector</dt><dd>{subsector}</dd></div>
                </dl>
              </section>
              <section className="well-record-section well-record-location" aria-labelledby="well-record-location">
                <h3 id="well-record-location">Ubicación</h3>
                <StatusLeafletMap
                  className="is-well-location"
                  initialCenter={[latitude, longitude]}
                  initialZoom={16}
                  points={[{
                    id: well.id,
                    name: well.name,
                    lat: latitude,
                    lng: longitude,
                    status: well.status,
                    sourceType: well.sourceType,
                    lastUpdate: well.lastUpdate,
                  }]}
                  selectedPointId={well.id}
                  selectedPointZoom={16}
                />
                <dl className="well-geographic-summary" aria-label="Coordenadas del pozo">
                  <div><dt>Latitud</dt><dd>{formatOptionalNumber(latitude, 5)}°</dd></div>
                  <div><dt>Longitud</dt><dd>{formatOptionalNumber(longitude, 5)}°</dd></div>
                  <div><dt>Este UTM</dt><dd>{formatOptionalMeters(utmEasting)}</dd></div>
                  <div><dt>Norte UTM</dt><dd>{formatOptionalMeters(utmNorthing)}</dd></div>
                  <div><dt>Huso</dt><dd>{utmZone || "Sin dato"}</dd></div>
                  <div><dt>Datum</dt><dd>{datum || "Sin dato"}</dd></div>
                </dl>
              </section>
            </div>
          </div>
        </div>
        {entry && (
          <div className="well-record-footer">
            <button type="button" className="well-action" onClick={() => setDataDialogOpen(true)}>
              Ver todos los datos del pozo
            </button>
          </div>
        )}
      </section>

      {entry && dataDialogOpen && (
        <WellDataDialog
          canEditWell={canEditWell}
          entry={entry}
          onClose={() => setDataDialogOpen(false)}
          onEditWell={() => {
            setDataDialogOpen(false);
            onEditWell();
          }}
        />
      )}

      <Panel
        className="well-chart-panel"
        title={`Nivel freático y otras variables · ${well.name}`}
        subtitle="Profundidad en metros bajo el suelo; los valores mayores indican mayor profundidad."
        actions={
          <button
            type="button"
            className="well-chart-download"
            disabled={exporting || exportRows.length === 0 || (isLoggedIn && (historyQuery.isPending || historyQuery.isError))}
            onClick={async () => {
              setExporting(true);
              setExportError(null);
              try {
                await downloadWorkbook(await createChartWorkbook(exportRows, secondaryAxisLabel),
                  chartExportFilename(well.name, secondaryAxisLabel ?? "Nivel", exportRows));
              } catch {
                setExportError("No pudimos preparar el archivo. Intenta descargarlo nuevamente.");
              } finally {
                setExporting(false);
              }
            }}
          >
            <Download size={16} aria-hidden="true" />
            {exporting ? "Preparando archivo…" : "Descargar"}
          </button>
        }
      >
        {exportError && <p role="alert">{exportError}</p>}
        <div className="well-chart-controls">
          <fieldset className="well-chart-variable-selector">
            <legend>Período</legend>
            <select
              className="well-chart-select"
              value={selectedChartPeriod}
              onChange={(event) => setSelectedChartPeriod(event.target.value as ChartPeriod)}
            >
              {chartPeriodOptions.map((period) => (
                <option key={period.value} value={period.value}>{period.label}</option>
              ))}
            </select>
          </fieldset>
          <fieldset className="well-chart-variable-selector">
            <legend>Origen de las mediciones</legend>
            <details className="well-chart-multiselect">
              <summary className="well-chart-select well-chart-multiselect-trigger">
                {measurementSourceSummary}
              </summary>
              <div className="well-chart-multiselect-menu" role="group" aria-label="Origen de las mediciones">
                {measurementSourceOptions.map((source) => (
                  <label key={source.value}>
                    <input
                      type="checkbox"
                      checked={selectedMeasurementSources.includes(source.value)}
                      onChange={(event) => {
                        setSelectedMeasurementSources((current) => event.target.checked
                          ? [...current, source.value]
                          : current.filter((selected) => selected !== source.value));
                      }}
                    />
                    <span>{source.label}</span>
                  </label>
                ))}
              </div>
            </details>
          </fieldset>
          <fieldset className="well-chart-variable-selector">
            <legend>Variable del eje secundario</legend>
            <select
              className="well-chart-select"
              value={selectedSecondaryVariable ?? ""}
              onChange={(event) => setSelectedSecondaryVariable(
                event.target.value ? event.target.value as WellMeasurementVariable : null,
              )}
            >
              <option value="">Solo profundidad</option>
              {secondaryChartVariables.map((variable) => (
                <option key={variable.value} value={variable.value}>{variable.label}</option>
              ))}
            </select>
          </fieldset>
          <fieldset className="well-chart-variable-selector">
            <legend>Condiciones del nivel freático</legend>
            <details className="well-chart-multiselect">
              <summary className="well-chart-select well-chart-multiselect-trigger">
                {levelConditionSummary}
              </summary>
              <div className="well-chart-multiselect-menu" role="group" aria-label="Condiciones del nivel freático">
                {levelConditionOptions.map((condition) => (
                  <label key={condition.value}>
                    <input
                      type="checkbox"
                      checked={selectedLevelConditions.includes(condition.value)}
                      onChange={(event) => {
                        setSelectedLevelConditions((current) => event.target.checked
                          ? [...current, condition.value]
                          : current.filter((selected) => selected !== condition.value));
                      }}
                    />
                    <span>{condition.label}</span>
                  </label>
                ))}
              </div>
            </details>
          </fieldset>
        </div>
        <div className="well-chart-plot-area">
          {isLoggedIn && historyQuery.isPending ? (
            <RemoteDataState
              className="is-chart"
              tone="loading"
              title="Cargando historial"
              message="Consultando las mediciones del período seleccionado."
            />
          ) : isLoggedIn && historyQuery.isError ? (
            <RemoteDataState
              className="is-chart"
              tone="error"
              title="No se pudo cargar el historial"
              message="Intenta consultar el período nuevamente."
            />
          ) : selectedChartSeries.length > 0 ? (
            <>
              {isLoggedIn && historyQuery.data?.resolution === "daily" && (
                <p className="well-chart-resolution-note">
                  El período tiene muchos datos; se muestran promedios diarios.
                </p>
              )}
              {selectedSecondaryVariable === "flowRate" && secondaryChartSeries.every((series) => series.points.length === 0) && (
                <p className="well-chart-resolution-note" role="status">
                  Sin datos de caudal en el período
                </p>
              )}
            <SimpleLineChart
              key={brushScope}
              brushRange={brushRange}
              onBrushRangeChange={(range) => setChartBrush({ scope: brushScope, range })}
              dotRadius={3.5}
              labelEvery={Math.max(1, Math.ceil(chartLabelCount / 18))}
              maxValue={maxSeriesValue}
              minValue={minSeriesValue}
              mode="linear"
              primaryAxisReversed
              primaryAxisLabel="Nivel freático (m)"
              secondaryAxisLabel={secondaryAxisLabel}
              secondaryMaxValue={maxSecondaryValue}
              secondaryMinValue={minSecondaryValue}
              series={selectedChartSeries}
              fillDots
              showDots
              showBrush
              unit="m"
              xLabelAngle={-40}
            />
            </>
          ) : (
            <p className="well-chart-no-data" role="status">
              No hay mediciones de nivel freático para los filtros seleccionados.
            </p>
          )}
        </div>
      </Panel>

    </div>
  );
}
