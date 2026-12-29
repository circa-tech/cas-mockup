import { HistoricalSeriesChart } from "../../components/HistoricalSeriesChart";
import {
  Droplets,
  Gauge,
  Info,
  MapPinned,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { lazy, useMemo, useState } from "react";
import { KpiCard } from "../../components/KpiCard";
import { Panel } from "../../components/Panel";
import { RemoteDataState } from "../../components/RemoteDataState";
import { SimpleBarChart } from "../../components/SimpleBarChart";
import { queryKeys } from "../../lib/queryKeys";
import {
  fetchEtrCult,
  fetchEtrSectorMap,
  fetchEtrStdAe,
  toEtrBarGroups
} from "../../services/etrApi";
import {
  type EtrSectorSelection
} from "./mapSelections";

const EtrMap = lazy(() =>
  import("./EtrMap").then((module) => ({ default: module.EtrMap })),
);
const etrLoadingStats = [
  { label: "Imagen satelital más reciente", value: "Cargando..." },
  { label: "Evapotranspiración real (ETR)", value: "Cargando..." },
  { label: "Evapotranspiración máxima (ETmax)", value: "Cargando..." },
];

const etrUnavailableStats = [
  { label: "Imagen satelital más reciente", value: "Sin datos" },
  { label: "Evapotranspiración real (ETR)", value: "Sin datos" },
  { label: "Evapotranspiración máxima (ETmax)", value: "Sin datos" },
];

const formatEtrDate = (value: string) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return value;

  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  const parts = new Intl.DateTimeFormat("es-CL", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
    year: "numeric",
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((datePart) => datePart.type === type)?.value ?? "";

  return `${part("day")} ${part("month").replace(/\.$/, "")} ${part("year")}`;
};


const defaultEtrSectorSelection: EtrSectorSelection = {
  sectorId: "19",
  sectorName: "Aguas arriba Embalse Lautaro",
  regionId: "valle-bajo",
  regionLabel: "Valle bajo",
};

const getBarGroupsMaxValue = (groups: ReturnType<typeof toEtrBarGroups>, fallback: number) => {
  const values = groups.flatMap((group) => group.series.map((series) => series.value));
  if (values.length === 0) {
    return fallback;
  }

  return Math.max(fallback, Math.ceil(Math.max(...values) / 5) * 5);
};

export function EtrSectorTab({
  authIdToken,
}: {
  authIdToken: string | null;
}) {
  const [selectedSector, setSelectedSector] = useState<EtrSectorSelection>(
    defaultEtrSectorSelection,
  );
  const overviewQuery = useQuery({
    queryKey: queryKeys.etr.resource(authIdToken, "sector-overview"),
    queryFn: async () => {
      const [summary, crops, map] = await Promise.all([
        fetchEtrStdAe(authIdToken),
        fetchEtrCult(authIdToken),
        fetchEtrSectorMap(authIdToken),
      ]);
      return {
        barGroups: toEtrBarGroups(crops),
        map,
        stats: [
          { label: "Imagen satelital más reciente", value: formatEtrDate(summary.fecha) },
          {
            label: "Evapotranspiración real (ETR)",
            value: `${(summary.etr ?? 0).toLocaleString("es-CL", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mm/día`,
          },
          {
            label: "Evapotranspiración máxima (ETmax)",
            value: `${(summary.etmax ?? 0).toLocaleString("es-CL", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mm/día`,
          },
        ],
      };
    },
    staleTime: 30 * 60 * 1000,
  });
  const sectorQuery = useQuery({
    queryKey: queryKeys.etr.resource(authIdToken, "sector-detail", {
      sectorId: selectedSector.sectorId,
    }),
    queryFn: async () => {
      const crops = await fetchEtrCult(authIdToken, selectedSector.sectorId);
      return { barGroups: toEtrBarGroups(crops) };
    },
    staleTime: 30 * 60 * 1000,
  });
  const overviewStatus = overviewQuery.isPending
    ? "loading"
    : (overviewQuery.isError && !overviewQuery.data)
      ? "error"
      : "ready";
  const selectedSectorStatus = sectorQuery.isPending
    ? "loading"
    : (sectorQuery.isError && !sectorQuery.data)
      ? "error"
      : "ready";
  const overviewBarGroups = overviewQuery.data?.barGroups ?? [];
  const sectorMapData = overviewQuery.data?.map ?? null;
  const selectedSectorBarGroups = sectorQuery.data?.barGroups ?? [];
  const overviewBarMaxValue = useMemo(
    () => getBarGroupsMaxValue(overviewBarGroups, 25),
    [overviewBarGroups],
  );
  const selectedBarMaxValue = useMemo(
    () => getBarGroupsMaxValue(selectedSectorBarGroups, 35),
    [selectedSectorBarGroups],
  );
  const statsForCards = overviewQuery.data?.stats
    ?? (overviewStatus === "error" ? etrUnavailableStats : etrLoadingStats);
  const hasLatestEtrDate = /^\d{1,2} [a-z.]+ \d{4}$/i.test(statsForCards[0].value);
  const overviewDateLabel = hasLatestEtrDate ? statsForCards[0].value : null;
  const showOverviewData = overviewStatus === "ready";
  const showSelectedSectorData = selectedSectorStatus === "ready";
  const overviewStateTone = overviewStatus === "error" ? "error" : "loading";
  const selectedStateTone = selectedSectorStatus === "error" ? "error" : "loading";

  return (
    <div className="view-stack">
      <div className="stat-grid">
        <KpiCard
          delayMs={0}
          icon={Gauge}
          title={statsForCards[0].label}
          value={statsForCards[0].value}
          note={hasLatestEtrDate ? "Próxima en ~7 días" : undefined}
          noteTone="neutral"
        />
        <KpiCard
          delayMs={80}
          icon={Droplets}
          title={statsForCards[1].label}
          value={statsForCards[1].value}
          note="Evapotranspiración real promedio"
          noteTone="neutral"
        />
        <KpiCard
          delayMs={160}
          icon={MapPinned}
          title={statsForCards[2].label}
          value={statsForCards[2].value}
          note="Evapotranspiración máxima sin falta de agua"
          noteTone="neutral"
        />
      </div>

      <h3 className="etr-block-heading">Todo el valle</h3>
      <div className="etr-summary-grid">
        <Panel
          title={`Evapotranspiración por tipo de cultivo${overviewDateLabel ? ` · ${overviewDateLabel}` : ""}`}
        >
          {showOverviewData ? (
            <SimpleBarChart
              chartHeight={418}
              groups={overviewBarGroups}
              maxValue={overviewBarMaxValue}
              tickStep={5}
              unit="mm"
              xLabelAngle={-18}
            />
          ) : (
            <RemoteDataState
              className="is-chart"
              title={overviewStateTone === "error" ? "No se pudo cargar ET-LAT" : "Cargando ET-LAT"}
              message={
                overviewStateTone === "error"
                  ? "El servicio no respondió con datos reales para el resumen por sector."
                  : "Consultando el servicio en GCP."
              }
              tone={overviewStateTone}
            />
          )}
        </Panel>

        <Panel
          title="Historial de evapotranspiración (mm/día)"
        >
          <HistoricalSeriesChart authIdToken={authIdToken} module="et-lat" />
        </Panel>
      </div>

      <div className="etr-block-heading-row">
        <h3 className="etr-block-heading">Detalle por sector: elige un sector en el mapa</h3>
        <span
          className="etr-block-tooltip"
          title="Áreas en que se divide el valle para comparar la evapotranspiración entre zonas. Toca una para ver su detalle."
          aria-label="Información sobre los sectores del valle"
        >
          <Info aria-hidden="true" size={16} />
        </span>
      </div>
      <div className="etr-top-grid">
        <Panel
          className="panel-etr-map"
          title="Sectores del valle"
        >
          {showOverviewData ? (
            <EtrMap
              geoJson={sectorMapData ?? undefined}
              selectedSectorId={selectedSector.sectorId}
              selectedSummaryLabel={selectedSector.sectorName}
              onSelect={setSelectedSector}
            />
          ) : (
            <RemoteDataState
              className="is-map"
              title={overviewStateTone === "error" ? "Mapa no disponible" : "Cargando mapa ET-LAT"}
              message={
                overviewStateTone === "error"
                  ? "No se pudo obtener la geometría real de sectores desde GCP."
                  : "Esperando la geometría real de sectores."
              }
              tone={overviewStateTone}
            />
          )}
        </Panel>

        <Panel
          className="panel-etr-bar"
          title={`Evapotranspiración por tipo de cultivo en ${selectedSector.sectorName}`}
        >
          {showSelectedSectorData ? (
            <SimpleBarChart
              chartHeight="100%"
              groups={selectedSectorBarGroups}
              maxValue={selectedBarMaxValue}
              tickStep={5}
              unit="mm"
              xLabelAngle={-16}
            />
          ) : (
            <RemoteDataState
              className="is-chart"
              title={
                selectedStateTone === "error"
                  ? "No se pudo cargar el sector"
                  : "Cargando sector"
              }
              message={
                selectedStateTone === "error"
                  ? "El servicio no respondió con datos reales para el sector seleccionado."
                  : "Consultando datos reales para el sector seleccionado."
              }
              tone={selectedStateTone}
            />
          )}
        </Panel>
      </div>

      <Panel
        title={`Historial de evapotranspiración en ${selectedSector.sectorName}`}
        className="panel-accent-blue"
      >
        <HistoricalSeriesChart key={selectedSector.sectorId} authIdToken={authIdToken} module="et-lat" selection={{ sector_id: selectedSector.sectorId }} />
      </Panel>
    </div>
  );
}
