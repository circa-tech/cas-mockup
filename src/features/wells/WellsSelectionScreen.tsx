import { ClipboardPlus, Search, Settings2 } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { Panel } from "../../components/Panel";
import { StatusLeafletMap } from "../../components/StatusLeafletMap";
import type { GeoPointStatus } from "../../data/mockupData";
import { freshnessClassMap } from "../../utils/freshness";
import {
  casOptions,
  filterWellListItems,
  groupBySubsector,
  shortCasName,
  subsectorOptions,
  type WellListItem,
} from "./wellSelection";

export const shortStatusLabel: Record<GeoPointStatus, string> = {
  fresh: "Al día",
  warning: "Atrasado",
  stale: "Sin datos",
};

const decimal = new Intl.NumberFormat("es-CL", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Multiple-choice filter. */
function ChipFilter({ label, onChange, optionLabel = (name) => name, options, selected }: {
  label: string;
  /** Shorter text for a button; the full name stays in its tooltip. */
  optionLabel?: (name: string) => string;
  onChange: (names: string[]) => void;
  options: string[];
  selected: string[];
}) {
  return (
    <div className="well-chip-filter" role="group" aria-label={`Filtrar por ${label === "CAS" ? label : label.toLowerCase()}`}>
      <span>{label}</span>
      {options.map((name) => (
        <button
          key={name}
          type="button"
          className="well-chip"
          title={optionLabel(name) === name ? undefined : name}
          aria-pressed={selected.includes(name)}
          onClick={() => onChange(selected.includes(name) ? selected.filter((item) => item !== name) : [...selected, name])}
        >
          {optionLabel(name)}
        </button>
      ))}
      {selected.length > 0 && (
        <button type="button" className="well-clear-filter" onClick={() => onChange([])}>
          Limpiar
        </button>
      )}
    </div>
  );
}

export function WellsSelectionScreen({
  canAddMeasurements,
  canManageWells,
  items,
  notice,
  onAddMeasurement,
  onManageWells,
  onOpenWell,
}: {
  canAddMeasurements: boolean;
  canManageWells: boolean;
  items: WellListItem[];
  notice?: ReactNode;
  onAddMeasurement: () => void;
  onManageWells: () => void;
  onOpenWell: (wellId: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [subsectors, setSubsectors] = useState<string[]>([]);
  const [casNames, setCasNames] = useState<string[]>([]);
  const allCas = useMemo(() => casOptions(items), [items]);
  const activeCas = casNames.filter((name) => allCas.includes(name));
  const allSubsectors = useMemo(() => subsectorOptions(items), [items]);
  const availableSubsectors = subsectorOptions(items, activeCas);
  const activeSubsectors = subsectors.filter((name) => availableSubsectors.includes(name));
  const changeCas = (names: string[]) => {
    setCasNames(names);
    // Forget subsectors the new CAS do not have, so they do not come back selected later.
    const available = subsectorOptions(items, names);
    setSubsectors((current) => current.filter((name) => available.includes(name)));
  };
  const visible = filterWellListItems(items, query, activeSubsectors, activeCas);
  const groups = groupBySubsector(visible);
  const mapPoints = visible.map(({ well }) => ({
    id: well.id,
    name: well.name,
    lat: well.lat,
    lng: well.lng,
    status: well.status,
    sourceType: well.sourceType,
    lastUpdate: well.lastUpdate,
  }));

  return (
    <div className="view-stack well-selection">
      <div className="well-page-head">
        <div className="view-intro">
          <h2>Pozos y calidad de agua</h2>
          <p>Busca un pozo en el mapa o en la lista para ver su ficha.</p>
        </div>
        {(canAddMeasurements || canManageWells) && (
          <div className="well-page-actions">
            {canManageWells && (
              <button type="button" className="well-action" onClick={onManageWells}>
                <Settings2 size={16} aria-hidden="true" />
                Administrar pozos
              </button>
            )}
            {canAddMeasurements && (
              <button type="button" className="well-action is-primary" onClick={onAddMeasurement}>
                <ClipboardPlus size={16} aria-hidden="true" />
                Agregar medición
              </button>
            )}
          </div>
        )}
      </div>
      {notice}

      <section className="panel well-filter-bar" aria-label="Buscar y filtrar pozos">
        <label className="well-search">
          <Search size={18} aria-hidden="true" />
          <span className="visually-hidden">Buscar pozo</span>
          <input
            type="search"
            value={query}
            placeholder="Buscar por nombre, titular o código de obra"
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        {allCas.length > 1 && (
          <ChipFilter label="CAS" optionLabel={shortCasName} options={allCas} selected={activeCas} onChange={changeCas} />
        )}
        {allSubsectors.length > 1 && (
          <ChipFilter label="Subsector" options={availableSubsectors} selected={activeSubsectors} onChange={setSubsectors} />
        )}
        <p className="well-result-count" role="status">
          {visible.length} de {items.length} {items.length === 1 ? "pozo" : "pozos"}
        </p>
      </section>

      <div className="well-selection-grid">
        <Panel className="well-selection-map" title="Mapa de pozos">
          <StatusLeafletMap fitToPoints points={mapPoints} onSelect={onOpenWell} />
          <div className="map-legend">
            <span><i className="legend-dot fresh" /> Al día (menos de 24 h)</span>
            <span><i className="legend-dot warning" /> Atrasado (1 a 2 días)</span>
            <span><i className="legend-dot stale" /> Sin datos (más de 2 días o sin mediciones)</span>
          </div>
        </Panel>

        <Panel className="well-selection-list" title="Lista de pozos" subtitle="Agrupados por subsector">
          {visible.length === 0 ? (
            <p className="well-list-empty">Ningún pozo coincide con la búsqueda o los filtros.</p>
          ) : (
            <div className="well-list">
              <div className="well-list-row is-head" aria-hidden="true">
                <span>Pozo</span><span>Titular</span><span>Nivel</span><span>Caudal</span><span>Estado</span>
              </div>
              {groups.map((group) => (
                <section key={group.name} className="well-list-group" aria-label={group.name}>
                  <h4>
                    {group.name}
                    <span> · {group.items.length} {group.items.length === 1 ? "pozo" : "pozos"}</span>
                  </h4>
                  <ul>
                    {group.items.map((item) => (
                      <li key={item.well.id}>
                        <button type="button" className="well-list-row" onClick={() => onOpenWell(item.well.id)}>
                          <span className="well-list-name">
                            <strong>{item.well.name}</strong>
                            <small>{item.codigoObra ?? "Sin código de obra"}</small>
                          </span>
                          <span className="well-list-titular">{item.titular ?? "Sin titular"}</span>
                          <span data-label="Nivel">{item.level ? `${decimal.format(item.level.value)} m` : "Sin dato"}</span>
                          <span data-label="Caudal">{item.well.latestFlow ? `${decimal.format(item.well.latestFlow.value)} L/s` : "Sin dato"}</span>
                          <span className={`status-pill ${freshnessClassMap[item.well.status]}`}>
                            {shortStatusLabel[item.well.status]}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
