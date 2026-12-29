import type { LineSeries } from "../../components/SimpleLineChart";
import type {
  MeteoStationPoint,
  OverviewCard,
  ViewId,
  WellMapPoint,
} from "../../data/mockupData";
import type { RemoteLoadStatus } from "../../types/remote";
import { formatDate, formatDateTimeLong } from "../../utils/date";
import { freshnessClassMap } from "../../utils/freshness";
import { getCurrentValue, getDailyChangeValue } from "../wells/wellMetrics";
import { OverviewMiniLine } from "./OverviewMiniLine";

type OverviewViewProps = {
  canViewWells: boolean;
  cards: OverviewCard[];
  etrErrorMessage: string | null;
  etrSeries: LineSeries[];
  etrStatus: RemoteLoadStatus;
  meteoErrorMessage: string | null;
  meteoStatus: RemoteLoadStatus;
  onOpenView: (viewId: Exclude<ViewId, "overview">) => void;
  snowErrorMessage: string | null;
  snowSeries: LineSeries[];
  snowStatus: RemoteLoadStatus;
  stations: MeteoStationPoint[];
  wellsErrorMessage: string | null;
  wellsStatus: RemoteLoadStatus;
  wells: WellMapPoint[];
};

const freshnessCompactLabelMap = {
  fresh: "OK",
  warning: "Seguim.",
  stale: "Alerta",
} as const;

const freshnessLabelMap = {
  fresh: "Actualizado",
  warning: "En ventana de actualización",
  stale: "Desactualizado",
} as const;

const freshnessTooltipMap = {
  fresh: "Estamos recibiendo datos constantemente.",
  warning: "Un nuevo dato llegará próximamente.",
  stale: "Estamos trabajando en solucionar un problema con la actualización de datos.",
} as const;

export function OverviewView({
  canViewWells,
  cards: allCards,
  etrErrorMessage,
  etrSeries,
  etrStatus,
  meteoErrorMessage,
  meteoStatus,
  onOpenView,
  snowErrorMessage,
  snowSeries,
  snowStatus,
  stations,
  wellsErrorMessage,
  wellsStatus,
  wells,
}: OverviewViewProps) {
  const cards = canViewWells ? allCards : allCards.filter((card) => card.targetView !== "wells");
  const etrMiniLines = etrSeries.map((line, index) => ({
    color: line.color,
    label: index === 0 ? "Evapotranspiración real (ETR)" : "Evapotranspiración máxima (ETmax)",
    values: line.points.slice(-12).map((point) => point.value),
  }));
  const etrMiniLabels =
    etrSeries[0]?.points.slice(-12).map((point) => point.label) ?? [];

  const snowMiniLabels = snowSeries[0]?.points.map((point) => point.label) ?? [];
  const snowMiniLines = snowSeries.map((line) => ({
    color: line.color,
    label: line.label,
    values: snowMiniLabels.map((label) => line.points.find((point) => point.label === label)?.value ?? null),
  }));

  const recentWells = [...wells]
    .sort((a, b) => new Date(b.lastUpdate).getTime() - new Date(a.lastUpdate).getTime())
    .slice(0, 4)
    .map((well) => ({
      id: well.id,
      name: well.name.replace("Pozo ", ""),
      level: getCurrentValue(well.levelSeries),
      dailyChange: well.dailyChange ?? getDailyChangeValue(well.levelSeries),
      status: well.status,
    }));

  const meteoSnapshot = [...stations]
    .sort((a, b) => new Date(b.lastUpdate).getTime() - new Date(a.lastUpdate).getTime())
    .slice(0, 3)
    .map((station) => ({
      id: station.id,
      name: station.name.replace("Estación ", ""),
      status: station.status,
      temperature: station.temperatureValue,
    }));

  return (
    <div className="view-stack">
      <div className="view-intro">
        <h2>Resumen del valle</h2>
        <p>
          Lo más reciente de{" "}
          {canViewWells ? "evapotranspiración, nieve, pozos y clima" : "evapotranspiración, nieve y clima"}.
          Toca una tarjeta para ver el detalle.
        </p>
      </div>
      <div className="overview-grid">
        {cards.map((card) => {
          const wellsHasNoData = card.targetView === "wells" && wells.length === 0;
          const wellsIsLoading = wellsHasNoData && wellsStatus === "loading";
          const meteoHasNoData = card.targetView === "meteo" && stations.length === 0;
          const meteoIsLoading = meteoHasNoData && meteoStatus === "loading";
          const chartLoading = card.targetView === "etr" ? etrStatus === "loading" : card.targetView === "snow" && snowStatus === "loading";
          const loading = chartLoading || wellsIsLoading || meteoIsLoading;
          const hasUpdate = Number.isFinite(Date.parse(card.lastUpdate));
          const cardStatusLabel = loading ? "Cargando…" : hasUpdate ? freshnessLabelMap[card.status] : "Sin datos";

          const cardSecondaryKpi =
            card.targetView === "wells"
              ? wellsIsLoading
                ? "Cargando datos reales"
                : wellsHasNoData
                  ? wellsErrorMessage ?? "Sin datos disponibles"
                  : wells.length === 1 ? "1 pozo monitoreado" : `${wells.length} pozos monitoreados`
              : card.targetView === "meteo"
                ? meteoIsLoading
                  ? "Cargando datos reales"
                  : meteoHasNoData
                    ? meteoErrorMessage ?? "Sin datos disponibles"
                    : stations.length === 1 ? "1 estación monitoreada" : `${stations.length} estaciones monitoreadas`
                : card.targetView === "etr" && etrErrorMessage
                  ? etrErrorMessage
                  : card.targetView === "snow" && snowErrorMessage
                    ? snowErrorMessage
                    : card.secondaryKpi;
          const cardPrimaryKpi =
            card.targetView === "wells" && wellsHasNoData
              ? wellsIsLoading
                ? "Pozos Cargando..."
                : "Pozos Sin datos"
              : card.targetView === "meteo" && meteoHasNoData
                ? meteoIsLoading
                  ? "Temperatura promedio: cargando…"
                  : "Temperatura promedio sin datos"
                : card.primaryKpi;

          return (
            <button
              key={card.id}
              type="button"
              className="overview-card"
              onClick={() => onOpenView(card.targetView)}
            >
              <div className="overview-card-header">
                <h3>{card.title}</h3>
                <span
                  className={`status-pill ${loading || !hasUpdate ? "is-neutral" : freshnessClassMap[card.status]}`}
                  title={loading ? "Consultando las últimas mediciones." : hasUpdate ? freshnessTooltipMap[card.status] : "Aún no hay mediciones disponibles."}
                >
                  {cardStatusLabel}
                </span>
              </div>
              <strong>{chartLoading ? "Cargando resumen…" : cardPrimaryKpi}</strong>
              <p>{chartLoading ? "El gráfico aparecerá en cuanto lleguen los datos." : cardSecondaryKpi}</p>
              {card.targetView === "etr" && (etrMiniLabels.length ? (
                <OverviewMiniLine
                  labels={etrMiniLabels}
                  lines={etrMiniLines}
                  showLegend
                  showYAxisUnit
                  unit="mm/día"
                />
              ) : <div className="overview-chart-placeholder">{chartLoading ? "Cargando gráfico…" : "Gráfico no disponible. Consulta el estado de la copia sin conexión."}</div>)}
              {card.targetView === "snow" && (snowMiniLabels.length ? (
                <OverviewMiniLine labels={snowMiniLabels} lines={snowMiniLines} unit="%" />
              ) : <div className="overview-chart-placeholder">{chartLoading ? "Cargando gráfico…" : "Gráfico no disponible. Consulta el estado de la copia sin conexión."}</div>)}
              {card.targetView === "wells" && (
                <div className="overview-mini-table">
                  <div className="overview-mini-table-head">
                    <span>Pozo</span>
                    <span>Nivel</span>
                    <span>Cambio</span>
                    <span>Estado</span>
                  </div>
                  {recentWells.map((well) => (
                    <div key={well.id} className="overview-mini-table-row">
                      <span className="overview-mini-name">{well.name}</span>
                      <span>{well.level.toFixed(2)} m</span>
                      <span
                        className={`overview-mini-delta ${well.dailyChange >= 0 ? "is-up" : "is-down"}`}
                      >
                        {well.dailyChange >= 0 ? "+" : ""}
                        {well.dailyChange.toFixed(2)} m
                      </span>
                      <span className={`overview-mini-status ${well.status}`}>
                        {freshnessCompactLabelMap[well.status]}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              {card.targetView === "meteo" && !meteoHasNoData && (
                <div className="overview-mini-table">
                  <div className="overview-mini-table-head">
                    <span>Estación</span>
                    <span>Temp</span>
                    <span>Estado</span>
                  </div>
                  {meteoSnapshot.map((station) => (
                    <div key={station.id} className="overview-mini-table-row">
                      <span className="overview-mini-name">{station.name}</span>
                      <span>{station.temperature === null ? "Sin datos" : `${station.temperature.toFixed(1)}°C`}</span>
                      <span className={`overview-mini-status ${station.status}`}>
                        {freshnessCompactLabelMap[station.status]}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              <small>
                {hasUpdate ? `Última actualización: ${card.targetView === "etr" || card.targetView === "snow"
                  ? formatDate(card.lastUpdate)
                  : formatDateTimeLong(card.lastUpdate)}` : loading ? "Consultando fecha de actualización…" : "Sin fecha de actualización disponible"}
              </small>
            </button>
          );
        })}
      </div>
    </div>
  );
}
