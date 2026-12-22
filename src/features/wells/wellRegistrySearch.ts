import type { WellRegistryEntry } from "../../services/wellsApi";

/** Rows shown before "Mostrar más"; the full registry is always searchable. */
export const REGISTRY_PAGE_SIZE = 20;

const normalize = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

type SearchableWell = Pick<WellRegistryEntry, "name" | "codigoObra" | "casCode" | "casName" | "titularName" | "titularRut">;

/** Wells whose name, work code, CAS or holder contain every word of the query (accents and case ignored). */
export const filterRegistryEntries = <T extends SearchableWell>(entries: readonly T[], query: string): T[] => {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [...entries];
  return entries.filter((entry) => {
    const text = normalize([entry.name, entry.codigoObra, entry.casCode, entry.casName, entry.titularName, entry.titularRut,
      entry.codigoObra ? "" : "sin codigo de obra"].filter(Boolean).join(" "));
    return words.every((word) => text.includes(word));
  });
};
