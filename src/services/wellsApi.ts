import { toApiMeasurement } from "./wellMeasurementApiPayload";
import { apiFetch, OfflineDataUnavailableError, type ApiFetchInit } from "../offline/apiFetch";
import { isReadOnly } from "../offline/state";
import type { LinePoint } from "../components/SimpleLineChart";
import type { WellMapPoint, WellMeasurementVariable } from "../data/mockupData";
import { authQueryScope, queryClient } from "../lib/queryClient";
import { toZonedDateTimeIso } from "../utils/date";
import { ApiTransportError, diagnosticHeader, throwApiError } from "./apiError";

type GroundwaterMeasurement = {
  conductivity?: string | number | null;
  flowRate?: string | number | null;
  isOperating?: boolean | null;
  measurementDate: string;
  measurementTime: string;
  observations?: string | null;
  ph?: string | number | null;
  pressure?: string | number | null;
  source?: "api" | "manual" | string | null;
  totalizer?: string | number | null;
  waterTableDepth?: string | number | null;
  waterLevelCondition?: WaterLevelCondition | null;
};

export type WellMeasurementHistoryPoint = {
  measurement_id: string;
  measurement_date: string;
  measured_at: string;
  source: "api" | "manual" | null;
  water_level_condition: "static" | "dynamic" | "unknown" | null;
  values: Record<string, number | null>;
  minimum?: Record<string, number | null>;
  maximum?: Record<string, number | null>;
  count?: Record<string, number>;
};

export type WellMeasurementHistoryResolution = "native" | "daily";

export type WellMeasurementHistoryResponse = {
  well_id: string;
  start_date: string | null;
  end_date: string;
  available_from: string | null;
  available_to: string | null;
  generated_at: string;
  version: string;
  resolution: WellMeasurementHistoryResolution;
  points: WellMeasurementHistoryPoint[];
};

export type WaterLevelCondition = "static" | "dynamic" | "unknown";
export type CatchmentStatus = "operativa" | "deshabilitada" | "pozo_monitoreo";

export type WaterRight = {
  anio?: number | string | null;
  authorizedFlowRate?: string | number | null;
  authorizedVolume?: string | number | null;
  cbr?: string | null;
  fojas?: string | null;
  holderName?: string | null;
  holderRut?: string | null;
  numero?: string | null;
};

export type OwnerContact = {
  email?: string | null;
  phone?: string | null;
  representative?: string | null;
  rut?: string | null;
};

type WellMeasurement = {
  latestStaticLevel?: WellMapPoint["latestStaticLevel"];
  latestDynamicLevel?: WellMapPoint["latestDynamicLevel"];
  latestFlow?: WellMapPoint["latestFlow"];
  aquiferSector?: string | null;
  codigoObra?: string | null;
  createdAt?: string | null;
  dailyChange?: string | number | null;
  groundwaterMeasurement: GroundwaterMeasurement;
  id?: number | null;
  lat?: number | null;
  lng?: number | null;
  name?: string | null;
  provider?: string | null;
  wellId?: string | null;
};

export type WellRegistryEntry = {
  titularName?: string | null;
  titularRut?: string | null;
  active: boolean;
  aquiferSector?: string | null;
  authorizedFlowRate?: string | number | null;
  authorizedVolume?: string | number | null;
  casCode: string;
  casId: string;
  casName: string;
  centroControlRut?: string | null;
  catchmentStatus?: CatchmentStatus | null;
  codigoObra: string | null;
  createdAt: string;
  datum?: string | null;
  fieldContactEmail?: string | null;
  fieldContactPhone?: string | null;
  fieldContactRepresentative?: string | null;
  flowmeterBrand?: string | null;
  flowmeterDiameter?: string | number | null;
  flowmeterInstallationDate?: string | null;
  flowmeterModel?: string | null;
  habilitationDiameter?: string | number | null;
  huso?: string | null;
  id: string;
  lat: number;
  levelProbeBrand?: string | null;
  levelProbeDiameter?: string | number | null;
  levelProbeInstallationDate?: string | null;
  levelProbeInstallationDepth?: string | number | null;
  locationReference?: string | null;
  lng: number;
  name: string;
  observations?: string | null;
  ownerContacts?: OwnerContact[] | null;
  provider?: string | null;
  pumpDepth?: string | number | null;
  shac?: string | null;
  shacSubsector?: string | null;
  telemetryEnabled?: boolean | null;
  utmEasting?: string | number | null;
  utmNorthing?: string | number | null;
  waterRights?: WaterRight[] | null;
  updatedAt: string;
  wellDepth?: string | number | null;
  /** Folder outside the platform (Google Drive or similar); Drive decides who can open it. */
  externalFolderUrl?: string | null;
};

export type CreateWellRegistryEntryPayload = {
  externalFolderUrl?: string | null;
  titularName?: string | null;
  titularRut?: string | null;
  aquiferSector?: string | null;
  casId: string;
  centroControlRut?: string | null;
  catchmentStatus?: CatchmentStatus | null;
  codigoObra: string | null;
  datum?: string | null;
  fieldContactEmail?: string | null;
  fieldContactPhone?: string | null;
  fieldContactRepresentative?: string | null;
  flowmeterBrand?: string | null;
  flowmeterDiameter?: string | null;
  flowmeterInstallationDate?: string | null;
  flowmeterModel?: string | null;
  habilitationDiameter?: string | null;
  huso?: string | null;
  lat: number;
  levelProbeBrand?: string | null;
  levelProbeDiameter?: string | null;
  levelProbeInstallationDate?: string | null;
  levelProbeInstallationDepth?: string | null;
  locationReference?: string | null;
  lng: number;
  name: string;
  observations?: string | null;
  ownerContacts?: OwnerContact[] | null;
  provider?: string | null;
  pumpDepth?: string | null;
  shac?: string | null;
  shacSubsector?: string | null;
  telemetryEnabled?: boolean | null;
  utmEasting?: string | null;
  utmNorthing?: string | null;
  waterRights?: WaterRight[] | null;
  wellDepth?: string | null;
};

export type CasOrganization = {
  active: boolean;
  code: string;
  createdAt: string;
  id: string;
  name: string;
  updatedAt: string;
};

export type CasMembership = {
  active: boolean;
  casId: string;
  createdAt: string;
  firebaseUid: string;
  id: number;
  updatedAt: string;
};

export type CasMembershipUser = {
  displayName: string | null;
  email: string | null;
  role: string;
  uid: string;
};

export type WellWriter = {
  firebaseUid: string;
  email?: string | null;
  displayName?: string | null;
};

export type IngestWellMeasurementPayload = {
  wellId: string;
  conductivity: string | null;
  flowRate: string | null;
  isOperating: boolean | null;
  measurementDate: string;
  measurementTime: string;
  observations: string | null;
  ph: string | null;
  pressure: string | null;
  waterTableDepth: string | null;
  waterLevelCondition: WaterLevelCondition | null;
  /** Static (NE) and dynamic (ND) levels of one visit; the API stores each as its own record. */
  staticWaterTableDepth?: string | null;
  dynamicWaterTableDepth?: string | null;
  /** Chile wall-clock time of the pH/conductivity sample (yyyy-mm-ddThh:mm:ss). */
  qualitySampledAt?: string | null;
  totalizer: string | null;
  userRut: string;
};

export type WellsCapabilities = {
  canAddMeasurements: boolean;
  canCreateWells: boolean;
  canDeleteWells: boolean;
  canDeleteMeasurements: boolean;
  canManageWells: boolean;
  canManageCas: boolean;
  canViewWells: boolean;
  isAdmin: boolean;
};

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL?.replace(/\/$/, "") ?? "";

export const fetchWellMapPoints = async (idToken: string | null): Promise<WellMapPoint[]> => {
  if (!apiBaseUrl) {
    throw new Error("Missing VITE_API_BASE_URL");
  }

  const response = await apiFetch(`${apiBaseUrl}/api/v1/wells/groundwater-measurements`, {
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });
  if (!response.ok) await throwApiError(response, "Wells measurements");
  return mapMeasurementsToWells((await response.json()) as WellMeasurement[]);
};

export const fetchWellMeasurementHistory = async (
  idToken: string | null,
  wellId: string,
  range: { start_date?: string; end_date: string },
  options: {
    maxPoints?: number;
    resolution?: "auto" | WellMeasurementHistoryResolution;
    signal?: AbortSignal;
  } = {},
): Promise<WellMeasurementHistoryResponse> => {
  if (!apiBaseUrl) {
    throw new Error("Missing VITE_API_BASE_URL");
  }
  const params = new URLSearchParams({
    wellId,
    end_date: range.end_date,
    resolution: options.resolution ?? "auto",
    max_points: String(options.maxPoints ?? 1200),
  });
  if (range.start_date) params.set("start_date", range.start_date);
  const response = await apiFetch(
    `${apiBaseUrl}/api/v1/wells/groundwater-measurements/history?${params}`,
    {
      headers: { Authorization: `Bearer ${idToken}` },
      signal: options.signal,
    },
  );
  if (!response.ok) await throwApiError(response, "Wells measurement history");
  return response.json() as Promise<WellMeasurementHistoryResponse>;
};

export const fetchWellsAdminStatus = async (
  idToken: string | null,
): Promise<WellsCapabilities> => {
  const response = await requestWells("admin/me", idToken);
  return response.json() as Promise<WellsCapabilities>;
};

export const fetchWellRegistryEntries = async (
  idToken: string | null,
): Promise<WellRegistryEntry[]> => {
  const response = await requestWells("registry", idToken);
  return response.json() as Promise<WellRegistryEntry[]>;
};

export const fetchMyWellRegistryEntries = async (
  idToken: string | null,
): Promise<WellRegistryEntry[]> => {
  const response = await requestWells("registry/mine", idToken);
  return response.json() as Promise<WellRegistryEntry[]>;
};

export const createWellRegistryEntry = async (
  idToken: string | null,
  payload: CreateWellRegistryEntryPayload,
  diagnosticId: string,
): Promise<WellRegistryEntry> => {
  if (isReadOnly()) throw new ApiTransportError("offline");
  let response: Response;
  try {
    response = await requestWells("registry", idToken, {
      body: JSON.stringify(payload),
      headers: { [diagnosticHeader]: diagnosticId },
      method: "POST",
    });
  } catch (error) {
    if (error instanceof OfflineDataUnavailableError) throw new ApiTransportError("offline");
    if (error instanceof TypeError || (error instanceof DOMException && error.name === "AbortError")) {
      throw new ApiTransportError("no_response");
    }
    throw error;
  }
  const created = (await response.json()) as WellRegistryEntry;
  // A failed list refresh does not undo a successful POST.
  await invalidateWells(idToken).catch(() => undefined);
  return created;
};

/** Raised by the API when the work code of a well with recent telemetry would change. */
export type WorkCodeInUse = { code: "work_code_in_use"; workCode: string; lastTelemetry: string; message: string };
export const workCodeInUse = (detail: unknown): WorkCodeInUse | null =>
  detail && typeof detail === "object" && (detail as { code?: unknown }).code === "work_code_in_use" ? detail as WorkCodeInUse : null;

export const updateWellRegistryEntry = async (
  idToken: string | null,
  wellId: string,
  payload: CreateWellRegistryEntryPayload,
  { confirmWorkCodeChange = false }: { confirmWorkCodeChange?: boolean } = {},
): Promise<WellRegistryEntry> => {
  const query = confirmWorkCodeChange ? "?confirmWorkCodeChange=true" : "";
  const response = await requestWells(`registry/${wellId}${query}`, idToken, {
    body: JSON.stringify(payload),
    method: "PUT",
  });
  await invalidateWells(idToken);
  return response.json() as Promise<WellRegistryEntry>;
};

export type WellPhoto = {
  id: string;
  wellId: string;
  /** Written by users; null when the photo has none. */
  description?: string | null;
  originalFilename: string;
  contentType: string;
  /** Signed link, valid for a few hours. */
  url: string;
  createdAt: string;
  /** Display name of who uploaded it, when known. */
  createdByName?: string | null;
};

export const fetchWellPhotos = async (
  idToken: string | null,
  wellId: string,
): Promise<WellPhoto[]> => {
  const response = await requestWells(`registry/${encodeURIComponent(wellId)}/photos`, idToken);
  return response.json() as Promise<WellPhoto[]>;
};

/** One file per request keeps each upload well under the API's request limit. */
export const uploadWellPhoto = async (
  idToken: string | null,
  wellId: string,
  file: File,
): Promise<WellPhoto> => {
  const body = new FormData();
  body.append("file", file, file.name);
  const response = await requestWells(`registry/${encodeURIComponent(wellId)}/photos`, idToken, {
    body,
    method: "POST",
    // Field connections can be slow: a 10 MB photo needs more than the default 15 s.
    timeoutMs: 120_000,
  });
  return response.json() as Promise<WellPhoto>;
};

/** Sets the photo's description; null removes it. The image and the photo order stay the same. */
export const updateWellPhotoDescription = async (
  idToken: string | null,
  wellId: string,
  photoId: string,
  description: string | null,
): Promise<WellPhoto> => {
  const response = await requestWells(
    `registry/${encodeURIComponent(wellId)}/photos/${encodeURIComponent(photoId)}`,
    idToken,
    { body: JSON.stringify({ description }), method: "PATCH" },
  );
  return response.json() as Promise<WellPhoto>;
};

export const deleteWellPhoto = async (
  idToken: string | null,
  wellId: string,
  photoId: string,
): Promise<void> => {
  await requestWells(
    `registry/${encodeURIComponent(wellId)}/photos/${encodeURIComponent(photoId)}`,
    idToken,
    { method: "DELETE" },
  );
};

export const deleteWellRegistryEntry = async (
  idToken: string | null,
  wellId: string,
): Promise<void> => {
  await requestWells(`registry/${wellId}`, idToken, {
    method: "DELETE",
  });
  await invalidateWells(idToken);
};

export const fetchCasOrganizations = async (
  idToken: string | null,
): Promise<CasOrganization[]> => {
  const response = await requestWells("cas", idToken);
  return response.json() as Promise<CasOrganization[]>;
};

export const fetchMyCasOrganizations = async (
  idToken: string | null,
): Promise<CasOrganization[]> => {
  const response = await requestWells("cas/mine", idToken);
  return response.json() as Promise<CasOrganization[]>;
};

export const createCasOrganization = async (
  idToken: string | null,
  payload: { code: string; name: string },
): Promise<CasOrganization> => {
  const response = await requestWells("cas", idToken, {
    body: JSON.stringify(payload),
    method: "POST",
  });
  await invalidateWells(idToken);
  return response.json() as Promise<CasOrganization>;
};

export const updateCasOrganization = async (
  idToken: string | null,
  casId: string,
  payload: { code: string; name: string },
): Promise<CasOrganization> => {
  const response = await requestWells(`cas/${casId}`, idToken, {
    body: JSON.stringify(payload),
    method: "PUT",
  });
  await invalidateWells(idToken);
  return response.json() as Promise<CasOrganization>;
};

export const deleteCasOrganization = async (
  idToken: string | null,
  casId: string,
): Promise<void> => {
  await requestWells(`cas/${casId}`, idToken, {
    method: "DELETE",
  });
  await invalidateWells(idToken);
};

export const fetchCasMemberships = async (
  idToken: string | null,
  casId: string,
): Promise<CasMembership[]> => {
  const response = await requestWells(`cas/${casId}/memberships`, idToken);
  return response.json() as Promise<CasMembership[]>;
};

export const fetchCasMembershipUsers = async (
  idToken: string | null,
): Promise<CasMembershipUser[]> => {
  const response = await requestWells("cas/users", idToken);
  return response.json() as Promise<CasMembershipUser[]>;
};

export const setCasMembership = async (
  idToken: string | null,
  casId: string,
  firebaseUid: string,
): Promise<CasMembership> => {
  const response = await requestWells(`cas/${casId}/memberships`, idToken, {
    body: JSON.stringify({ firebaseUid }),
    method: "PUT",
  });
  await invalidateWells(idToken);
  return response.json() as Promise<CasMembership>;
};

export const revokeCasMembership = async (
  idToken: string | null,
  casId: string,
  firebaseUid: string,
): Promise<void> => {
  await requestWells(`cas/${casId}/memberships/${encodeURIComponent(firebaseUid)}`, idToken, {
    method: "DELETE",
  });
  await invalidateWells(idToken);
};

export type MeasurementRecorder = {
  id: string;
  name: string;
  rut: string;
};

export const fetchMeasurementRecorders = async (
  idToken: string,
  signal: AbortSignal,
): Promise<MeasurementRecorder[]> => {
  const response = await requestWells("measurement-recorders", idToken, { signal });
  return response.json();
};

export const createMeasurementRecorder = async (
  idToken: string,
  recorder: Pick<MeasurementRecorder, "name" | "rut">,
): Promise<MeasurementRecorder> => {
  const response = await requestWells("measurement-recorders", idToken, {
    method: "POST",
    body: JSON.stringify(recorder),
  });
  return response.json();
};

export const fetchWritableWellIds = async (idToken: string | null): Promise<string[]> => {
  const response = await requestWells("registry/writable", idToken);
  return response.json() as Promise<string[]>;
};

export const fetchWellWriters = async (
  idToken: string | null,
  wellId: string,
): Promise<WellWriter[]> => {
  const response = await requestWells(`registry/${wellId}/writers`, idToken);
  return response.json() as Promise<WellWriter[]>;
};

export const fetchWellWriterCandidates = async (
  idToken: string | null,
  wellId: string,
): Promise<CasMembershipUser[]> => {
  const response = await requestWells(`registry/${wellId}/writer-candidates`, idToken);
  return response.json() as Promise<CasMembershipUser[]>;
};

export const addWellWriter = async (
  idToken: string | null,
  wellId: string,
  firebaseUid: string,
): Promise<WellWriter> => {
  const response = await requestWells(`registry/${wellId}/writers`, idToken, {
    body: JSON.stringify({ firebaseUid }), method: "POST",
  });
  await invalidateWells(idToken);
  return response.json() as Promise<WellWriter>;
};

export const revokeWellWriter = async (
  idToken: string | null,
  wellId: string,
  firebaseUid: string,
): Promise<void> => {
  await requestWells(`registry/${wellId}/writers/${encodeURIComponent(firebaseUid)}`, idToken, {
    method: "DELETE",
  });
  await invalidateWells(idToken);
};

export const ingestWellMeasurement = async (
  idToken: string | null,
  payload: IngestWellMeasurementPayload,
): Promise<void> => {
  await requestWells("groundwater-measurements", idToken, {
    body: JSON.stringify(toApiMeasurement(payload)),
    headers: {
      measurementSource: "manual",
      sourceTimestamp: toSourceTimestamp(new Date()),
      wellId: payload.wellId,
    },
    method: "POST",
  });
  await invalidateWells(idToken);
};

export type MeasurementBatchPreview = {
  newCount: number;
  unchangedCount: number;
  changedCount: number;
  items: {
    row: number;
    waterLevelCondition: WaterLevelCondition | null;
    status: "new" | "unchanged" | "changed";
    changes: { field: string; previous: string | boolean | null; new: string | boolean | null }[];
  }[];
};

const measurementBatchBody = (payloads: IngestWellMeasurementPayload[]) => JSON.stringify({
  measurements: payloads.map((payload) => ({
    wellId: payload.wellId,
    ...toApiMeasurement(payload),
  })),
});

/** Validate a manual batch and list which stored values it would change, without saving. */
export const previewWellMeasurementsBatch = async (
  idToken: string | null,
  payloads: IngestWellMeasurementPayload[],
): Promise<MeasurementBatchPreview> => {
  const response = await requestWells("groundwater-measurements/batch/preview", idToken, {
    body: measurementBatchBody(payloads),
    headers: {
      measurementSource: "manual",
      sourceTimestamp: toSourceTimestamp(new Date()),
    },
    method: "POST",
  });
  return response.json() as Promise<MeasurementBatchPreview>;
};

/** Save a manual batch; changed values replace stored ones (a blank keeps them). */
export const ingestWellMeasurementsBatch = async (
  idToken: string | null,
  payloads: IngestWellMeasurementPayload[],
): Promise<{ insertedCount: number; skippedCount: number; updatedCount?: number }> => {
  const response = await requestWells("groundwater-measurements/batch?overwrite=true", idToken, {
    body: measurementBatchBody(payloads),
    headers: {
      measurementSource: "manual",
      sourceTimestamp: toSourceTimestamp(new Date()),
    },
    method: "POST",
  });
  await invalidateWells(idToken);
  return response.json() as Promise<{ insertedCount: number; skippedCount: number; updatedCount?: number }>;
};

const invalidateWells = (idToken: string | null) =>
  queryClient.invalidateQueries({
    queryKey: ["wells", authQueryScope(idToken)],
  });


const requestWells = async (
  path: string,
  idToken: string | null,
  init?: ApiFetchInit,
): Promise<Response> => {
  if (!apiBaseUrl) {
    throw new Error("Missing VITE_API_BASE_URL");
  }

  const headers = new Headers(init?.headers);
  headers.set("Authorization", `Bearer ${idToken}`);
  // JSON bodies are strings; a FormData upload sets its own multipart boundary.
  if (typeof init?.body === "string") {
    headers.set("Content-Type", "application/json");
  }

  const response = await apiFetch(`${apiBaseUrl}/api/v1/wells/${path}`, {
    ...init,
    headers,
  });

  if (!response.ok) {
    await throwApiError(response, `Wells ${path}`);
  }

  return response;
};




const toSourceTimestamp = (value: Date): string => {
  const pad = (input: number) => String(input).padStart(2, "0");
  const year = value.getFullYear();
  const month = pad(value.getMonth() + 1);
  const day = pad(value.getDate());
  const hours = pad(value.getHours());
  const minutes = pad(value.getMinutes());
  const seconds = pad(value.getSeconds());
  const offsetMinutes = -value.getTimezoneOffset();
  const sign = offsetMinutes >= 0 ? "+" : "-";
  const absoluteOffset = Math.abs(offsetMinutes);
  const offsetHours = pad(Math.floor(absoluteOffset / 60));
  const offsetRemainder = pad(absoluteOffset % 60);

  return `${year}-${month}-${day}T${hours}:${minutes}:${seconds}${sign}${offsetHours}${offsetRemainder}`;
};

const mapMeasurementsToWells = (measurements: WellMeasurement[]): WellMapPoint[] => {
  const grouped = new Map<string, WellMeasurement[]>();

  measurements.forEach((measurement) => {
    const wellKey = measurement.wellId ?? measurement.codigoObra;
    if (!wellKey) {
      return;
    }

    grouped.set(wellKey, [...(grouped.get(wellKey) ?? []), measurement]);
  });

  return [...grouped.entries()].flatMap(([wellKey, rows]) => {
    const sortedRows = [...rows].sort(compareByMeasurementTimestamp);
    const latest = sortedRows[sortedRows.length - 1];

    if (!latest || !hasRegistryLocation(latest)) {
      return [];
    }

    return {
      id: wellKey,
      name: latest.name ?? latest.codigoObra ?? wellKey,
      lat: latest.lat,
      lng: latest.lng,
      lastUpdate: toMeasurementIso(latest.groundwaterMeasurement),
      sourceType: "telemetry",
      provider: latest.provider ?? "Sin proveedor",
      aquiferSector: latest.aquiferSector ?? "Sin sector",
      dailyChange: toNumber(latest.dailyChange) ?? undefined,
      latestStaticLevel: latest.latestStaticLevel,
      latestDynamicLevel: latest.latestDynamicLevel,
      latestFlow: latest.latestFlow,
      levelSeries: buildLevelSeries(sortedRows),
      measurementSeriesByVariable: buildMeasurementSeriesByVariable(sortedRows),
      status: "stale",
    };
  });
};

const hasRegistryLocation = (
  measurement: WellMeasurement,
): measurement is WellMeasurement & { lat: number; lng: number; name: string } =>
  typeof measurement.lat === "number" &&
  !Number.isNaN(measurement.lat) &&
  typeof measurement.lng === "number" &&
  !Number.isNaN(measurement.lng) &&
  typeof measurement.name === "string" &&
  measurement.name.trim().length > 0;

const compareByMeasurementTimestamp = (left: WellMeasurement, right: WellMeasurement) =>
  Date.parse(toMeasurementIso(left.groundwaterMeasurement)) -
  Date.parse(toMeasurementIso(right.groundwaterMeasurement));

const buildLevelSeries = (measurements: WellMeasurement[]): LinePoint[] => {
  const points = measurements.flatMap((measurement) => {
    const value = toNumber(measurement.groundwaterMeasurement.waterTableDepth);
    if (value === null) {
      return [];
    }

    return {
      label: toChartLabel(measurement.groundwaterMeasurement),
      timestamp: Date.parse(toMeasurementIso(measurement.groundwaterMeasurement)),
      value,
    };
  });

  return points;
};

const chartVariables: WellMeasurementVariable[] = [
  "waterTableDepth", "flowRate", "pressure", "ph", "conductivity", "totalizer",
];

const buildMeasurementSeriesByVariable = (
  measurements: WellMeasurement[],
): NonNullable<WellMapPoint["measurementSeriesByVariable"]> => {
  const result: NonNullable<WellMapPoint["measurementSeriesByVariable"]> = {};

  for (const variable of chartVariables) {
    const points = (source?: "manual" | "api") => measurements
      .filter((measurement) =>
        source === undefined || measurement.groundwaterMeasurement.source === source,
      )
      .flatMap((measurement) => {
        const value = toNumber(measurement.groundwaterMeasurement[variable]);
        const levelCondition = measurement.groundwaterMeasurement.waterLevelCondition;
        return value === null
          ? []
          : [{
              label: toChartLabel(measurement.groundwaterMeasurement),
              timestamp: Date.parse(toMeasurementIso(measurement.groundwaterMeasurement)),
              ...(variable === "waterTableDepth"
                ? {
                    condition: levelCondition === "static" || levelCondition === "dynamic"
                      ? levelCondition
                      : "unknown" as const,
                  }
                : {}),
              value,
            }];
      });

    result[variable] = {
      all: points(),
      manual: points("manual"),
      telemetry: points("api"),
    };
  }

  return result;
};

const toMeasurementIso = (measurement: GroundwaterMeasurement) =>
  toZonedDateTimeIso(
    measurement.measurementDate,
    measurement.measurementTime,
  ) ?? `${measurement.measurementDate}T${measurement.measurementTime}`;

const toChartLabel = (measurement: GroundwaterMeasurement) => {
  const [, month, day] = measurement.measurementDate.split("-");
  const time = measurement.measurementTime.slice(0, 5);
  return month && day ? `${day}/${month} ${time}` : measurement.measurementDate;
};

const toNumber = (value: string | number | null | undefined): number | null => {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isNaN(parsed) ? null : parsed;
};
