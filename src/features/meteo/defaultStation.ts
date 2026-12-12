import type { GeoPointStatus } from "../../data/mockupData";

const FALLBACK_STATION_NAME = "san francisco";

const normalizeName = (name: string) =>
  name.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLocaleLowerCase("es-CL");

/** First station with up-to-date data; otherwise San Francisco; otherwise the first station. */
export const pickDefaultStationId = (stations: { id: string; name: string; status: GeoPointStatus }[]): string =>
  (stations.find((station) => station.status === "fresh")
    ?? stations.find((station) => normalizeName(station.name).includes(FALLBACK_STATION_NAME))
    ?? stations[0])?.id ?? "";
