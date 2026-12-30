import type { WellMapPoint, WellMetricReading } from "../../data/mockupData";
import type { WellRegistryEntry } from "../../services/wellsApi";

export const NO_SUBSECTOR = "Sin subsector";
export const NO_CAS = "Sin CAS";

export type WellListItem = {
  well: WellMapPoint;
  entry: WellRegistryEntry | undefined;
  codigoObra: string | null;
  titular: string | null;
  subsector: string;
  cas: string;
  level: WellMetricReading | null;
  /** False for a registered well that has never reported a measurement. */
  hasMeasurements: boolean;
};

const text = (value: string | null | undefined) => value?.trim() || null;

/** Measurements identify a well by registry id or, in older data, by work code. */
export const findRegistryEntry = (entries: readonly WellRegistryEntry[], wellId: string) =>
  entries.find((entry) => entry.id === wellId || entry.codigoObra === wellId);

/** The most recent level reading, static or dynamic. */
export const latestLevelReading = (well: WellMapPoint): WellMetricReading | null => {
  const readings = [well.latestDynamicLevel, well.latestStaticLevel].filter(
    (reading): reading is WellMetricReading => Boolean(reading),
  );
  return readings.sort((a, b) => Date.parse(b.measuredAt) - Date.parse(a.measuredAt))[0] ?? null;
};

/** Only active registry wells with a name and coordinates can be placed on the map. */
const isListable = (entry: WellRegistryEntry) =>
  entry.active !== false &&
  Boolean(text(entry.name)) &&
  Number.isFinite(entry.lat) &&
  Number.isFinite(entry.lng);

/** A registered well without measurements: "Sin datos", empty series and no date. */
const wellWithoutMeasurements = (entry: WellRegistryEntry): WellMapPoint => ({
  id: entry.id,
  name: text(entry.name)!,
  lat: entry.lat,
  lng: entry.lng,
  lastUpdate: "",
  sourceType: entry.telemetryEnabled ? "telemetry" : "manual",
  status: "stale",
  provider: text(entry.provider) ?? "Sin proveedor",
  aquiferSector: text(entry.aquiferSector) ?? "Sin sector",
  levelSeries: [],
});

const toItem = (
  well: WellMapPoint,
  entry: WellRegistryEntry | undefined,
  hasMeasurements: boolean,
): WellListItem => ({
  well,
  entry,
  codigoObra: text(entry?.codigoObra),
  titular: text(entry?.titularName),
  subsector: text(entry?.shacSubsector) ?? NO_SUBSECTOR,
  cas: text(entry?.casName) ?? text(entry?.casCode) ?? NO_CAS,
  level: latestLevelReading(well),
  hasMeasurements,
});

/**
 * Every listable registry well, with its measurements when it has them, plus measured
 * wells missing from the registry (snapshot lag or an inactive CAS) so none disappear.
 * The registry is the source of truth for name and coordinates.
 */
export const buildWellListItems = (
  wells: readonly WellMapPoint[],
  entries: readonly WellRegistryEntry[],
): WellListItem[] => {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const matched = new Map<WellMapPoint, WellRegistryEntry>();
  const used = new Set<WellRegistryEntry>();
  for (const well of wells) {
    const entry = byId.get(well.id);
    if (entry && !used.has(entry)) {
      matched.set(well, entry);
      used.add(entry);
    }
  }
  // Older measurement rows carry only the work code.
  for (const well of wells) {
    if (matched.has(well)) continue;
    const entry = entries.find((candidate) => !used.has(candidate) && candidate.codigoObra === well.id);
    if (entry) {
      matched.set(well, entry);
      used.add(entry);
    }
  }

  const measured = wells.map((well) => {
    const entry = matched.get(well);
    const located = entry && isListable(entry)
      ? { ...well, name: text(entry.name)!, lat: entry.lat, lng: entry.lng }
      : well;
    return toItem(located, entry, true);
  });
  const unmeasured = entries
    .filter((entry) => !used.has(entry) && isListable(entry))
    .map((entry) => toItem(wellWithoutMeasurements(entry), entry, false));
  return [...measured, ...unmeasured];
};

const normalize = (value: string) =>
  value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("es-CL");

const naturalCompare = new Intl.Collator("es-CL", { numeric: true, sensitivity: "base" }).compare;

/** Search by name, titular and work code, and keep only the chosen subsectors and CAS (none chosen: all). */
export const filterWellListItems = (
  items: readonly WellListItem[],
  query: string,
  subsectors: readonly string[],
  casNames: readonly string[] = [],
) => {
  const terms = normalize(query).split(/\s+/).filter(Boolean);
  return items.filter((item) => {
    if (subsectors.length > 0 && !subsectors.includes(item.subsector)) return false;
    if (casNames.length > 0 && !casNames.includes(item.cas)) return false;
    const haystack = normalize([item.well.name, item.titular, item.codigoObra].filter(Boolean).join(" "));
    return terms.every((term) => haystack.includes(term));
  });
};

/** Distinct names in natural order, with the "no value" name last. */
const sortedNames = (names: readonly string[], missing: string) =>
  [...new Set(names)].sort((a, b) => a === missing ? 1 : b === missing ? -1 : naturalCompare(a, b));

/** Subsectors with wells in the chosen CAS (none chosen: all). */
export const subsectorOptions = (items: readonly WellListItem[], casNames: readonly string[] = []) =>
  sortedNames(items.filter((item) => casNames.length === 0 || casNames.includes(item.cas))
    .map((item) => item.subsector), NO_SUBSECTOR);

export const casOptions = (items: readonly WellListItem[]) =>
  sortedNames(items.map((item) => item.cas), NO_CAS);

/** Short CAS name for the filter: the official names all start with the same long words. */
export const shortCasName = (name: string) => name.replace(/^comunidad de aguas subterr[aá]neas(?=\s|$)/i, "CAS");

export const groupBySubsector = (items: readonly WellListItem[]) =>
  subsectorOptions(items).map((name) => ({
    name,
    items: items
      .filter((item) => item.subsector === name)
      .sort((a, b) => naturalCompare(a.well.name, b.well.name)),
  }));
