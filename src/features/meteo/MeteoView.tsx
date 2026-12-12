import { Panel } from "../../components/Panel";
import { RemoteDataState } from "../../components/RemoteDataState";
import { StatusLeafletMap } from "../../components/StatusLeafletMap";
import type { MeteoMeasurement, MeteoStationPoint } from "../../data/mockupData";
import type { RemoteLoadStatus } from "../../types/remote";
import { formatRelativeAge, formatShortDateTimeParts } from "../../utils/date";
import { freshnessClassMap, freshnessLabelMap } from "../../utils/freshness";
import { MeteorologicalCards } from "./MeteorologicalCards";
import { useMeteoNow } from "./useMeteoNow";
import { AgrometeorologicalCards } from "./AgrometeorologicalCards";
import { MeteoTrendLine } from "./MeteoTrendLine";
import { secondaryHasTrend } from "./trends";
import { useState, type KeyboardEvent } from "react";
import { OtherWeatherNetworks } from "./MeteoInfo";
import { formatMeteoValue } from "./metrics";

type MeteoViewProps = {
  isLoggedIn: boolean;
  now: Date;
  onRetry: () => void;
  onSelectStation: (stationId: string) => void;
  selectedStationId: string;
  stations: MeteoStationPoint[];
  status: RemoteLoadStatus;
};

type DisplayedMeasurement = {
  key: string;
  label: string;
  measurement: MeteoMeasurement | null;
};

const displayedVariables = [
  { name: "Air Temperature", label: "Temperatura del aire", aliases: ["air temperature"] },
  { name: "Atmospheric Pressure", label: "Presión atmosférica", aliases: ["atmospheric pressure"] },
  { name: "Gust Speed", label: "Ráfaga de viento", aliases: ["gust speed"] },
  { name: "Max Precip Rate", label: "Tasa máxima de precipitación", aliases: ["max precip rate"] },
  { name: "NDVI", label: "NDVI", aliases: ["ndvi"] },
  { name: "Precipitation", label: "Precipitación", aliases: ["precipitation"] },
  { name: "Reference Pressure", label: "Presión de referencia", aliases: ["reference pressure"] },
  { name: "Saturation Extract EC", label: "Conductividad eléctrica", aliases: ["saturation extract ec", "electrical conductivity"] },
  { name: "Soil Temperature", label: "Temperatura del suelo", aliases: ["soil temperature"] },
  { name: "Solar Radiation", label: "Radiación solar", aliases: ["solar radiation"] },
  { name: "Vapor Pressure", label: "Presión de vapor", aliases: ["vapor pressure"] },
  { name: "VPD", label: "Déficit de presión de vapor", aliases: ["vpd", "vapor pressure deficit"] },
  { name: "Water Content", label: "Contenido de agua", aliases: ["water content"] },
  { name: "Wind Direction", label: "Dirección del viento", aliases: ["wind direction"] },
  { name: "Wind Speed", label: "Velocidad del viento", aliases: ["wind speed"] },
] as const;

const normalizeMeasurementName = (name: string) => name.trim().toLocaleLowerCase("en");

// Already summarized in the "Hoy" tab, so "Otras variables" leaves them out.
// Wind variables stay on purpose: they add detail not shown in "Hoy".
const shownInTodayTab = new Set(["air temperature", "atmospheric pressure", "precipitation", "vpd", "vapor pressure deficit", "solar radiation"]);

const getDisplayedMeasurements = (allMeasurements: MeteoMeasurement[]): DisplayedMeasurement[] => {
  const measurements = allMeasurements.filter((measurement) => !shownInTodayTab.has(normalizeMeasurementName(measurement.measurementName)));
  return [
  ...displayedVariables.filter((variable) => !variable.aliases.some((alias) => shownInTodayTab.has(alias))).flatMap<DisplayedMeasurement>((variable) => {
    const matches = measurements.filter((measurement) => {
      const measurementName = normalizeMeasurementName(measurement.measurementName);
      return variable.aliases.some((alias) => alias === measurementName);
    });
    return matches.length > 0
      ? matches.map((measurement, index) => ({
        key: `${variable.name}-${index}`,
        label: variable.label,
        measurement,
      }))
      : [{ key: variable.name, label: variable.label, measurement: null }];
  }),
  ...measurements.filter((measurement) => !displayedVariables.some((variable) => variable.aliases.some((alias) => alias === normalizeMeasurementName(measurement.measurementName))))
    .map((measurement) => ({ key: `${measurement.portNumber}:${measurement.sensorName}:${measurement.measurementName}`, label: measurement.measurementName, measurement })),
  ];
};

const formatMeasurementValue = (value: number | null) =>
  value === null ? "Sin datos" : new Intl.NumberFormat("es-CL", { maximumFractionDigits: 2 }).format(value);

const getMeasurement = (station: MeteoStationPoint, name: string) =>
  station.measurements.find(
    (measurement) => normalizeMeasurementName(measurement.measurementName) === normalizeMeasurementName(name),
  ) ?? null;

const formatCompactMeasurement = (measurement: MeteoMeasurement | null) =>
  measurement === null
    ? "Sin datos"
    : `${formatMeasurementValue(measurement.value)}${measurement.unit ? ` ${measurement.unit}` : ""}`;

const detailTabs = [
  { id: "today", label: "Hoy" },
  { id: "season", label: "Temporada agrícola" },
  { id: "variables", label: "Otras variables" },
] as const;

type DetailTabId = (typeof detailTabs)[number]["id"];

export function MeteoView({
  isLoggedIn,
  now: initialNow,
  onRetry,
  onSelectStation,
  selectedStationId,
  stations,
  status,
}: MeteoViewProps) {
  const now = useMeteoNow(initialNow, isLoggedIn);
  const [activeTab, setActiveTab] = useState<DetailTabId>("today");
  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const index = detailTabs.findIndex((tab) => tab.id === activeTab);
    const nextIndex = event.key === "ArrowRight" ? (index + 1) % detailTabs.length
      : event.key === "ArrowLeft" ? (index - 1 + detailTabs.length) % detailTabs.length
        : event.key === "Home" ? 0
          : event.key === "End" ? detailTabs.length - 1
            : -1;
    if (nextIndex < 0) return;
    event.preventDefault();
    const next = detailTabs[nextIndex];
    setActiveTab(next.id);
    document.getElementById(`meteo-tab-${next.id}`)?.focus();
  };
  if (isLoggedIn && (status === "loading" || status === "error" || stations.length === 0)) {
    const isLoading = status === "loading";

    return (
      <div className="view-stack">
        <div className="view-intro">
          <h2>Meteorología en el valle</h2>
          <p>Últimas mediciones de las estaciones meteorológicas del valle. Elige una estación para ver su detalle.</p>
        </div>

        <section className="panel">
          <RemoteDataState
            message={isLoading ? undefined : "Inténtalo de nuevo en unos minutos."}
            title={isLoading ? "Cargando estaciones…" : "No pudimos cargar las estaciones."}
            tone={isLoading ? "loading" : "error"}
          />
          {!isLoading && (
            <div className="meteo-retry-action">
              <button type="button" onClick={onRetry}>Reintentar</button>
            </div>
          )}
        </section>

        <OtherWeatherNetworks />
      </div>
    );
  }

  const selectedStation =
    stations.find((station) => station.id === selectedStationId) ?? stations[0];
  const selectedStationUpdate = formatShortDateTimeParts(selectedStation.lastUpdate);

  return (
    <div className="view-stack">
      <div className="view-intro">
        <h2>Meteorología en el valle</h2>
        <p>Últimas mediciones de las estaciones meteorológicas del valle. Elige una estación para ver su detalle.</p>
      </div>

      <section className="meteo-subsection" aria-labelledby="meteo-select-title">
        <header className="meteo-subsection-header">
          <h3 id="meteo-select-title">Selecciona una estación</h3>
        </header>
        <div className="meteo-selection">
        <div className="meteo-station-list">
          {stations.map((station) => {
            const isSelected = selectedStation.id === station.id;
            return (
              <button
                key={station.id}
                type="button"
                aria-pressed={isSelected}
                className={`station-card meteo-station-card ${isSelected ? "is-selected" : ""}`}
                onClick={() => onSelectStation(station.id)}
              >
                <span className="station-card-head">
                  <strong>{station.name}</strong>
                  <span className={`status-pill ${freshnessClassMap[station.status]}`}>
                    {freshnessLabelMap[station.status]}
                  </span>
                </span>
                <span className="meteo-station-card-main">
                  <span className="meteo-station-card-temp">{formatCompactMeasurement(getMeasurement(station, "Air Temperature"))}</span>
                  <span>temperatura del aire</span>
                </span>
                <span className="meteo-station-card-secondary">
                  <span>Viento {formatCompactMeasurement(getMeasurement(station, "Wind Speed"))}</span>
                  <span>Humedad {formatMeteoValue(station.derived?.metrics.relative_humidity?.current, 0, "%")}</span>
                </span>
              </button>
            );
          })}
        </div>

        <Panel
          className="meteo-map-panel"
          title="Mapa de estaciones"
          subtitle="Color = antigüedad del último dato"
        >
          <StatusLeafletMap
            points={stations.map((station) => ({
              id: station.id,
              iconType: "weather-station",
              name: station.name,
              lat: station.lat,
              lng: station.lng,
              status: station.status,
              sourceType: station.sourceType,
              lastUpdate: station.lastUpdate,
            }))}
            selectedPointId={selectedStation.id}
            selectedPointZoom={15}
            onSelect={onSelectStation}
          />
          <div className="map-legend">
            <span><i className="legend-dot fresh" /> Al día (menos de 24 h)</span>
            <span><i className="legend-dot warning" /> Atrasado (1 a 2 días)</span>
            <span><i className="legend-dot stale" /> Sin datos (más de 2 días)</span>
          </div>
        </Panel>
        </div>
      </section>

      <section className="meteo-subsection has-divider" aria-labelledby="meteo-station-title">
        <header className="meteo-subsection-header">
          <h3 id="meteo-station-title">{selectedStation.name}</h3>
          <p>{[
            selectedStation.lastUpdate === "Sin datos"
              ? "Sin datos disponibles"
              : `Medición de las ${selectedStationUpdate.time} del ${selectedStationUpdate.date} (${formatRelativeAge(selectedStation.lastUpdate, now).toLocaleLowerCase("es-CL")})`,
            freshnessLabelMap[selectedStation.status],
            "Fuente: telemetría",
          ].join(" · ")}</p>
        </header>
      <section className="panel meteo-detail-panel" aria-label={`Datos de ${selectedStation.name}`}>
        <div className="panel-content">
        <div className="meteo-detail-tabs" role="tablist" aria-label="Datos de la estación">
          {detailTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`meteo-tab-${tab.id}`}
              aria-selected={activeTab === tab.id}
              aria-controls={`meteo-tabpanel-${tab.id}`}
              tabIndex={activeTab === tab.id ? 0 : -1}
              className={activeTab === tab.id ? "is-active" : undefined}
              onClick={() => setActiveTab(tab.id)}
              onKeyDown={onTabKeyDown}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <div
          role="tabpanel"
          id={`meteo-tabpanel-${activeTab}`}
          aria-labelledby={`meteo-tab-${activeTab}`}
          className="meteo-detail-tabpanel"
        >
          {activeTab === "today" && (
            <MeteorologicalCards data={selectedStation.derived} trends={selectedStation.trends} now={now} />
          )}
          {activeTab === "season" && (
            <AgrometeorologicalCards data={selectedStation.agrometeorology} now={now} />
          )}
          {activeTab === "variables" && (
            <div className="meteo-measurement-grid">
              {getDisplayedMeasurements(selectedStation.measurements).map(({ key, label, measurement }) => (
                <article className="detail-kpi" key={key}>
                  <span>{label}</span>
                  <strong>
                    {formatMeasurementValue(measurement?.value ?? null)}
                    {measurement?.unit ? ` ${measurement.unit}` : ""}
                  </strong>
                  {measurement?.sensorName && (
                    <small className="meteo-measurement-sensor">{measurement.sensorName}</small>
                  )}
                  {measurement?.trendKey && secondaryHasTrend(measurement.measurementName) && (
                    <MeteoTrendLine series={selectedStation.trends?.[measurement.trendKey]} label={`${label} ${measurement.sensorName}`} now={now} unit={measurement.unit ?? ""} />
                  )}
                </article>
              ))}
            </div>
          )}
        </div>
        </div>
      </section>
      </section>

      <OtherWeatherNetworks />
    </div>
  );
}
