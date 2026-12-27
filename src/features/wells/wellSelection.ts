import type { WellMapPoint, WellMetricReading } from "../../data/mockupData";
import type { WellRegistryEntry } from "../../services/wellsApi";

export const NO_SUBSECTOR = "Sin subsector";

export type WellListItem = {
  well: WellMapPoint;
  entry: WellRegistryEntry | undefined;
  codigoObra: string | null;
  titular: string | null;
  subsector: string;
  level: WellMetricReading | null;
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

export const buildWellListItems = (
  wells: readonly WellMapPoint[],
  entries: readonly WellRegistryEntry[],
): WellListItem[] =>
  wells.map((well) => {
    const entry = findRegistryEntry(entries, well.id);
    return {
      well,
      entry,
      codigoObra: text(entry?.codigoObra),
      titular: text(entry?.titularName),
      subsector: text(entry?.shacSubsector) ?? NO_SUBSECTOR,
      level: latestLevelReading(well),
    };
  });

const normalize = (value: string) =>
  value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("es-CL");

const naturalCompare = new Intl.Collator("es-CL", { numeric: true, sensitivity: "base" }).compare;

/** Search by name, titular and work code, and keep only the chosen subsectors (none chosen: all). */
export const filterWellListItems = (
  items: readonly WellListItem[],
  query: string,
  subsectors: readonly string[],
) => {
  const terms = normalize(query).split(/\s+/).filter(Boolean);
  return items.filter((item) => {
    if (subsectors.length > 0 && !subsectors.includes(item.subsector)) return false;
    const haystack = normalize([item.well.name, item.titular, item.codigoObra].filter(Boolean).join(" "));
    return terms.every((term) => haystack.includes(term));
  });
};

/** Subsector names in natural order, with "Sin subsector" last. */
export const subsectorOptions = (items: readonly WellListItem[]) => {
  const names = [...new Set(items.map((item) => item.subsector))];
  return names.sort((a, b) =>
    a === NO_SUBSECTOR ? 1 : b === NO_SUBSECTOR ? -1 : naturalCompare(a, b));
};

export const groupBySubsector = (items: readonly WellListItem[]) =>
  subsectorOptions(items).map((name) => ({
    name,
    items: items
      .filter((item) => item.subsector === name)
      .sort((a, b) => naturalCompare(a.well.name, b.well.name)),
  }));
