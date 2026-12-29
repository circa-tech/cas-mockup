import { normalizeTitularRut, invalidTitularRutMessage } from "./titular";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getFreshnessStatus, staleThresholdDaysDefault, type WellMapPoint } from "../../data/mockupData";
import { queryKeys } from "../../lib/queryKeys";
import { ApiRequestError, ApiTransportError } from "../../services/apiError";
import {
  createWellRegistryEntry,
  deleteWellRegistryEntry,
  fetchMyWellRegistryEntries,
  fetchWellMapPoints,
  fetchWellRegistryEntries,
  fetchWellsAdminStatus,
  fetchWritableWellIds,
  ingestWellMeasurement,
  ingestWellMeasurementsBatch,
  previewWellMeasurementsBatch,
  updateWellRegistryEntry,
  workCodeInUse,
  type WorkCodeInUse,
  type CatchmentStatus,
  type CreateWellRegistryEntryPayload,
  type WaterLevelCondition,
  type WellsCapabilities,
} from "../../services/wellsApi";
import type { RemoteLoadStatus } from "../../types/remote";
import { toRemoteErrorMessage } from "../../app/remoteError";
import { dateInChile } from "../../utils/date";
import { measurementUploadSummary, summarizeMeasurementPreview, type PendingMeasurementOverwrite } from "./measurementOverwrite";
import { findMeasurementSheet, parseMeasurementWorkbook, readMeasurementFile, type MeasurementValidationReport } from "./measurementWorkbook";
import { workbookUploadErrorMessage, workbookUploadIssues } from "./measurementErrors";
import { reportWellCreationFailure } from "./wellCreationErrors";
import type { WellMeasurementFormState, WellRegistryFormState } from "./WellsView";
import { resolveWellsAccess } from "./wellsAccess";

const noWells: WellMapPoint[] = [];

const emptyCapabilities: WellsCapabilities = {
  canAddMeasurements: false,
  canCreateWells: false,
  canDeleteWells: false,
  canDeleteMeasurements: false,
  canManageWells: false,
  canManageCas: false,
  canViewWells: false,
  isAdmin: false,
};

const toWaterLevelCondition = (value: string): WaterLevelCondition | null =>
  value === "static" || value === "dynamic" || value === "unknown" ? value : null;

const toCatchmentStatus = (value: string): CatchmentStatus | null =>
  value === "operativa" || value === "deshabilitada" || value === "pozo_monitoreo"
    ? value
    : null;

const parseOptionalMetadataNumber = (value: string): number | null => {
  if (value.trim() === "") return null;
  return Number.parseFloat(value);
};

const emptyWaterRight = () => ({
  anio: "",
  authorizedFlowRate: "",
  authorizedVolume: "",
  cbr: "",
  fojas: "",
  holderName: "",
  holderRut: "",
  numero: "",
});

const emptyOwnerContact = () => ({
  email: "",
  phone: "",
  representative: "",
  rut: "",
});

const emptyWellRegistryForm = (): WellRegistryFormState => ({
  aquiferSector: "",
  casId: "",
  catchmentStatus: "",
  centroControlRut: "",
  codigoObra: "",
  datum: "WGS84",
  fieldContactEmail: "",
  fieldContactPhone: "",
  fieldContactRepresentative: "",
  flowmeterBrand: "",
  flowmeterDiameter: "",
  flowmeterInstallationDate: "",
  flowmeterModel: "",
  habilitationDiameter: "",
  huso: "19S",
  lat: "",
  levelProbeBrand: "",
  levelProbeDiameter: "",
  levelProbeInstallationDate: "",
  levelProbeInstallationDepth: "",
  locationReference: "",
  lng: "",
  name: "",
  observations: "",
  externalFolderUrl: "",
  titularName: "",
  titularRut: "",
  ownerContacts: [emptyOwnerContact()],
  provider: "",
  pumpDepth: "",
  shac: "",
  shacSubsector: "",
  telemetryEnabled: "",
  utmEasting: "",
  utmNorthing: "",
  waterRights: [emptyWaterRight()],
  wellDepth: "",
});

const emptyWellMeasurementForm = (): WellMeasurementFormState => ({
  wellId: "",
  conductivity: "",
  flowRate: "",
  isOperating: "",
  measurementDate: dateInChile(),
  measurementTime: "10:00",
  observations: "",
  ph: "",
  pressure: "",
  totalizer: "",
  waterTableDepth: "",
  waterLevelCondition: "",
});

const getWellUpdateErrorMessage = (error: unknown) => {
  if (error instanceof ApiRequestError) {
    if (error.status === 409) return "Este código de obra ya está registrado.";
    if (error.status === 422 && /casId|cas_id/i.test(error.detail)) {
      return "Debes seleccionar una CAS válida.";
    }
  }
  return "No fue posible conectar con la API. Intenta nuevamente.";
};

const buildWellRegistryPayload = (
  form: WellRegistryFormState,
): { error: string } | { payload: CreateWellRegistryEntryPayload } => {
  const workCode = form.codigoObra.trim();
  const titularRut = normalizeTitularRut(form.titularRut);
  if (form.titularRut.trim() && !titularRut) return { error: invalidTitularRutMessage };
  if (!form.casId) return { error: "Debes seleccionar una CAS válida." };

  const lat = Number.parseFloat(form.lat);
  const lng = Number.parseFloat(form.lng);
  const wellDepth = parseOptionalMetadataNumber(form.wellDepth);
  const pumpDepth = parseOptionalMetadataNumber(form.pumpDepth);
  const habilitationDiameter = parseOptionalMetadataNumber(form.habilitationDiameter);
  const flowmeterDiameter = parseOptionalMetadataNumber(form.flowmeterDiameter);
  const levelProbeDiameter = parseOptionalMetadataNumber(form.levelProbeDiameter);
  const levelProbeInstallationDepth = parseOptionalMetadataNumber(
    form.levelProbeInstallationDepth,
  );
  const utmEasting = parseOptionalMetadataNumber(form.utmEasting);
  const utmNorthing = parseOptionalMetadataNumber(form.utmNorthing);
  const waterRights = form.waterRights
    .map((right) => ({
      anio: right.anio.trim() === "" ? null : Number.parseInt(right.anio, 10),
      authorizedFlowRate: right.authorizedFlowRate.trim() === ""
        ? null
        : Number.parseFloat(right.authorizedFlowRate),
      authorizedVolume: right.authorizedVolume.trim() === ""
        ? null
        : Number.parseFloat(right.authorizedVolume),
      cbr: right.cbr.trim() || null,
      fojas: right.fojas.trim() || null,
      holderName: right.holderName.trim() || null,
      holderRut: right.holderRut.trim() || null,
      numero: right.numero.trim() || null,
    }));
  const invalidWaterRight = waterRights.find((right) =>
    right.authorizedFlowRate === null || !Number.isFinite(right.authorizedFlowRate) ||
    right.authorizedFlowRate < 0 ||
    right.authorizedVolume === null || !Number.isFinite(right.authorizedVolume) ||
    right.authorizedVolume < 0 ||
    right.holderName === null || right.holderRut === null
  );
  const ownerContacts = form.ownerContacts
    .map((contact) => ({
      email: contact.email.trim() || null,
      phone: contact.phone.trim() || null,
      representative: contact.representative.trim() || null,
      rut: contact.rut.trim() || null,
    }))
    .filter((contact) =>
      contact.representative !== null ||
      contact.rut !== null ||
      contact.phone !== null ||
      contact.email !== null
    );
  const invalidMetadataNumber = [
    ["Profundidad pozo", wellDepth],
    ["Profundidad bomba", pumpDepth],
    ["Diámetro habilitación", habilitationDiameter],
    ["Diámetro caudalímetro", flowmeterDiameter],
    ["Diámetro sonda de nivel", levelProbeDiameter],
    ["Profundidad instalación sonda de nivel", levelProbeInstallationDepth],
    ["UTM Este", utmEasting],
    ["UTM Norte", utmNorthing],
  ].find(([, value]) => typeof value === "number" && (!Number.isFinite(value) || value < 0));

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return { error: "Latitud y longitud deben ser números válidos." };
  }
  if (invalidMetadataNumber) {
    return { error: `${invalidMetadataNumber[0]} debe ser un número positivo.` };
  }
  if (waterRights.length === 0) {
    return { error: "Debes registrar al menos un derecho de aprovechamiento." };
  }
  if (invalidWaterRight) {
    return {
      error: "Cada derecho debe incluir caudal, volumen anual, nombre y RUT del titular válidos.",
    };
  }
  if (waterRights.some((right) => right.anio !== null && !Number.isFinite(right.anio))) {
    return { error: "Año de derecho de aprovechamiento debe ser un número válido." };
  }

  return {
    payload: {
      casId: form.casId,
      codigoObra: workCode || null,
      lat,
      lng,
      name: form.name,
      provider: form.provider || null,
      centroControlRut: form.centroControlRut || null,
      catchmentStatus: toCatchmentStatus(form.catchmentStatus),
      aquiferSector: form.aquiferSector || null,
      wellDepth: wellDepth === null ? null : wellDepth.toFixed(2),
      pumpDepth: pumpDepth === null ? null : pumpDepth.toFixed(2),
      habilitationDiameter:
        habilitationDiameter === null ? null : habilitationDiameter.toFixed(2),
      flowmeterDiameter: flowmeterDiameter === null ? null : flowmeterDiameter.toFixed(2),
      flowmeterBrand: form.flowmeterBrand || null,
      flowmeterModel: form.flowmeterModel || null,
      flowmeterInstallationDate: form.flowmeterInstallationDate || null,
      titularName: form.titularName.trim() || null,
      titularRut,
      ownerContacts,
      fieldContactRepresentative: form.fieldContactRepresentative || null,
      fieldContactPhone: form.fieldContactPhone || null,
      fieldContactEmail: form.fieldContactEmail || null,
      levelProbeDiameter: levelProbeDiameter === null ? null : levelProbeDiameter.toFixed(2),
      levelProbeBrand: form.levelProbeBrand || null,
      levelProbeInstallationDate: form.levelProbeInstallationDate || null,
      levelProbeInstallationDepth:
        levelProbeInstallationDepth === null
          ? null
          : levelProbeInstallationDepth.toFixed(2),
      telemetryEnabled:
        form.telemetryEnabled === "" ? null : form.telemetryEnabled === "true",
      observations: form.observations || null,
      externalFolderUrl: form.externalFolderUrl.trim() || null,
      huso: form.huso || null,
      datum: form.datum || null,
      locationReference: form.locationReference || null,
      shac: form.shac || null,
      shacSubsector: form.shacSubsector || null,
      utmEasting: utmEasting === null ? null : utmEasting.toFixed(2),
      utmNorthing: utmNorthing === null ? null : utmNorthing.toFixed(2),
      waterRights,
    },
  };
};

export function useWellsController({
  authIdToken,
  authRole,
  authUid,
  hasAuthenticatedApiSession,
  now,
  signedIn,
}: {
  authIdToken: string | null;
  authRole: string;
  authUid: string | null;
  hasAuthenticatedApiSession: boolean;
  now: Date;
  signedIn: boolean;
}) {
  const [selectedWellId, setSelectedWellId] = useState("");
  const [wellRegistryStatus, setWellRegistryStatus] = useState<RemoteLoadStatus>("idle");
  const [wellRegistryMessage, setWellRegistryMessage] = useState<string | null>(null);
  const [wellCreationConnectionMessage, setWellCreationConnectionMessage] = useState<string | null>(null);
  const [wellMeasurementStatus, setWellMeasurementStatus] =
    useState<RemoteLoadStatus>("idle");
  const [wellMeasurementMessage, setWellMeasurementMessage] = useState<string | null>(null);
  const [wellMeasurementExcelStatus, setWellMeasurementExcelStatus] =
    useState<RemoteLoadStatus>("idle");
  const [wellMeasurementExcelMessage, setWellMeasurementExcelMessage] =
    useState<string | null>(null);
  const uploadGeneration = useRef(0);
  const [wellMeasurementValidationReport, setWellMeasurementValidationReport] = useState<MeasurementValidationReport | null>(null);
  const [wellMeasurementOverwrite, setWellMeasurementOverwrite] = useState<PendingMeasurementOverwrite | null>(null);
  const [wellRegistryForm, setWellRegistryForm] =
    useState<WellRegistryFormState>(emptyWellRegistryForm);
  const [wellMeasurementForm, setWellMeasurementForm] =
    useState<WellMeasurementFormState>(emptyWellMeasurementForm);

  const clearWellMeasurementValidation = useCallback(() => {
    uploadGeneration.current++;
    setWellMeasurementValidationReport(null);
    setWellMeasurementOverwrite(null);
    setWellMeasurementExcelMessage(null);
    setWellMeasurementExcelStatus("idle");
  }, []);
  useEffect(clearWellMeasurementValidation, [authUid, clearWellMeasurementValidation]);

  useEffect(() => {
    setWellCreationConnectionMessage(null);
    setWellRegistryForm(emptyWellRegistryForm());
    setWellMeasurementForm(emptyWellMeasurementForm());
    setWellMeasurementValidationReport(null);
  }, [authUid]);

  const measurementsQuery = useQuery({
    queryKey: queryKeys.wells.measurements(authIdToken),
    queryFn: () => fetchWellMapPoints(authIdToken!),
    enabled: hasAuthenticatedApiSession,
    staleTime: 2 * 60 * 1000,
  });
  const queryClient = useQueryClient();
  const capabilitiesQuery = useQuery({
    queryKey: queryKeys.wells.capabilities(authIdToken),
    queryFn: () => fetchWellsAdminStatus(authIdToken!),
    enabled: hasAuthenticatedApiSession,
    staleTime: 5 * 60 * 1000,
  });
  const wellsCapabilities = capabilitiesQuery.data ?? emptyCapabilities;
  const wellsAccess = resolveWellsAccess({
    signedIn,
    hasSession: hasAuthenticatedApiSession,
    role: authRole,
    canViewWells: capabilitiesQuery.data?.canViewWells,
    failed: capabilitiesQuery.isError,
  });
  const registryQuery = useQuery({
    queryKey: queryKeys.wells.registry(authIdToken, !wellsCapabilities.canManageCas),
    queryFn: () =>
      wellsCapabilities.canManageCas
        ? fetchWellRegistryEntries(authIdToken!)
        : fetchMyWellRegistryEntries(authIdToken!),
    enabled:
      hasAuthenticatedApiSession &&
      capabilitiesQuery.isSuccess,
    staleTime: 5 * 60 * 1000,
  });
  const wellRegistryEntries = registryQuery.data ?? [];
  const wellState = hasAuthenticatedApiSession
    ? (measurementsQuery.data ?? noWells)
    : noWells;
  const wellsStatus: RemoteLoadStatus = !hasAuthenticatedApiSession
    ? "idle"
    : measurementsQuery.isPending
      ? "loading"
      // An empty answer is not an error: registered wells without data still show up.
      : measurementsQuery.isError && !measurementsQuery.data
        ? "error"
        : "ready";
  const wellsErrorMessage = (measurementsQuery.isError && !measurementsQuery.data)
    ? toRemoteErrorMessage(
        measurementsQuery.error,
        "No fue posible cargar datos reales de pozos.",
      )
    : measurementsQuery.isSuccess && wellState.length === 0
      ? "La API respondió sin pozos."
      : null;

  const wells = useMemo(
    () =>
      wellState.map((well) => ({
        ...well,
        status: getFreshnessStatus(well.lastUpdate, now, staleThresholdDaysDefault),
      })),
    [now, wellState],
  );

  useEffect(() => {
    if (wells.length > 0 && !wells.some((well) => well.id === selectedWellId)) {
      setSelectedWellId(wells[0].id);
    }
  }, [selectedWellId, wells]);

  useEffect(() => {
    if (!hasAuthenticatedApiSession || !authIdToken) {
      setWellRegistryStatus("idle");
      setWellRegistryMessage(null);
      setWellMeasurementStatus("idle");
      setWellMeasurementMessage(null);
      clearWellMeasurementValidation();
      return;
    }
    if ((capabilitiesQuery.isError && !capabilitiesQuery.data) || (registryQuery.isError && !registryQuery.data)) {
      setWellRegistryStatus("error");
      setWellRegistryMessage("No fue posible cargar permisos o registro de pozos.");
    } else if (capabilitiesQuery.isPending || registryQuery.isPending) {
      setWellRegistryStatus("loading");
    } else {
      setWellRegistryStatus("ready");
    }
  }, [
    authIdToken,
    clearWellMeasurementValidation,
    (capabilitiesQuery.isError && !capabilitiesQuery.data),
    capabilitiesQuery.isPending,
    hasAuthenticatedApiSession,
    (registryQuery.isError && !registryQuery.data),
    registryQuery.isPending,
  ]);

  useEffect(() => {
    if (wells.length && !wells.some((well) => well.id === selectedWellId)) {
      setSelectedWellId(wells[0].id);
    }
  }, [selectedWellId, wells]);

  const refreshWells = async () => {
    if (!authIdToken) return [];
    const result = await measurementsQuery.refetch();
    if (result.error) throw result.error;
    return result.data ?? [];
  };

  const handleWellRegistrySubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!authIdToken) return;
    setWellCreationConnectionMessage(null);
    const result = buildWellRegistryPayload(wellRegistryForm);
    if ("error" in result) {
      setWellRegistryStatus("error");
      setWellRegistryMessage(result.error);
      return;
    }

    setWellRegistryStatus("loading");
    setWellRegistryMessage(null);
    const diagnosticId = crypto.randomUUID();
    try {
      const created = await createWellRegistryEntry(authIdToken, result.payload, diagnosticId);
      await registryQuery.refetch().catch(() => undefined);
      // The creator can record measurements in the new well right away.
      void queryClient.invalidateQueries({ queryKey: queryKeys.wells.writable(authIdToken) });
      setWellRegistryForm((previous) => ({
        ...emptyWellRegistryForm(),
        casId: previous.casId,
      }));
      setWellRegistryStatus("ready");
      setWellRegistryMessage(
        `Pozo ${created.name} asociado a ${created.casCode}.`,
      );
    } catch (error) {
      setWellRegistryStatus("error");
      const errorMessage = reportWellCreationFailure(error, diagnosticId);
      setWellRegistryMessage(errorMessage);
      if (error instanceof ApiTransportError) setWellCreationConnectionMessage(errorMessage);
    }
  };

  const handleWellRegistryUpdate = async (
    wellId: string,
    event: FormEvent<HTMLFormElement>,
    confirmWorkCodeChange: (warning: WorkCodeInUse) => Promise<boolean> = async () => false,
  ) => {
    event.preventDefault();
    if (!authIdToken) return;
    setWellCreationConnectionMessage(null);
    const result = buildWellRegistryPayload(wellRegistryForm);
    if ("error" in result) {
      setWellRegistryStatus("error");
      setWellRegistryMessage(result.error);
      return;
    }

    setWellRegistryStatus("loading");
    setWellRegistryMessage(null);
    try {
      let updated: Awaited<ReturnType<typeof updateWellRegistryEntry>>;
      try {
        updated = await updateWellRegistryEntry(authIdToken, wellId, result.payload);
      } catch (error) {
        // Telemetry is identified by the work code: changing it needs an explicit confirmation.
        const warning = error instanceof ApiRequestError && error.status === 409 ? workCodeInUse(error.rawDetail) : null;
        if (!warning) throw error;
        if (!(await confirmWorkCodeChange(warning))) {
          setWellRegistryStatus("ready");
          setWellRegistryMessage("No se guardaron los cambios. El código de obra se mantiene.");
          return;
        }
        updated = await updateWellRegistryEntry(authIdToken, wellId, result.payload, { confirmWorkCodeChange: true });
      }
      await registryQuery.refetch();
      await refreshWells();
      setWellRegistryStatus("ready");
      setWellRegistryMessage(`Pozo ${updated.name} actualizado.`);
    } catch (error) {
      setWellRegistryStatus("error");
      setWellRegistryMessage(getWellUpdateErrorMessage(error));
    }
  };

  const handleWellRegistryDelete = async (wellId: string) => {
    if (!authIdToken) return;
    setWellRegistryStatus("loading");
    setWellRegistryMessage(null);
    try {
      await deleteWellRegistryEntry(authIdToken, wellId);
      await registryQuery.refetch();
      await refreshWells();
      setWellRegistryForm(emptyWellRegistryForm());
      setWellRegistryStatus("ready");
      setWellRegistryMessage("Pozo eliminado del registro activo.");
    } catch (error) {
      setWellRegistryStatus("error");
      setWellRegistryMessage(toRemoteErrorMessage(error, "No fue posible eliminar el pozo."));
    }
  };

  const handleWellMeasurementSubmit = async (event: FormEvent<HTMLFormElement>, userRut: string) => {
    event.preventDefault();
    if (!authIdToken || !userRut) return;
    const form = wellMeasurementForm;
    if (![form.flowRate, form.totalizer, form.waterTableDepth, form.pressure, form.ph, form.conductivity, form.isOperating].some((value) => value.trim())) {
      setWellMeasurementStatus("error");
      setWellMeasurementMessage("Completa al menos un valor medido: nivel, caudal, totalizador, presión, pH, conductividad o estado operacional.");
      return;
    }
    setWellMeasurementStatus("loading");
    setWellMeasurementMessage(null);
    try {
      await ingestWellMeasurement(authIdToken, {
        ...wellMeasurementForm,
        userRut,
        flowRate: wellMeasurementForm.flowRate || null,
        totalizer: wellMeasurementForm.totalizer || null,
        conductivity: wellMeasurementForm.conductivity || null,
        isOperating:
          wellMeasurementForm.isOperating === ""
            ? null
            : wellMeasurementForm.isOperating === "true",
        observations: wellMeasurementForm.observations || null,
        ph: wellMeasurementForm.ph || null,
        pressure: wellMeasurementForm.pressure || null,
        waterTableDepth: wellMeasurementForm.waterTableDepth || null,
        waterLevelCondition: toWaterLevelCondition(wellMeasurementForm.waterLevelCondition),
      });
      const nextWells = await refreshWells();
      if (nextWells.some((well) => well.id === wellMeasurementForm.wellId)) {
        setSelectedWellId(wellMeasurementForm.wellId);
      }
      setWellMeasurementStatus("ready");
      setWellMeasurementMessage("Medición guardada correctamente.");
      setWellMeasurementForm((previous) => ({
        ...previous,
        conductivity: "",
        flowRate: "",
        isOperating: "",
        observations: "",
        ph: "",
        pressure: "",
        totalizer: "",
        waterTableDepth: "",
        waterLevelCondition: "",
      }));
    } catch (error) {
      setWellMeasurementStatus("error");
      setWellMeasurementMessage(
        toRemoteErrorMessage(error, "No fue posible guardar la medición."),
      );
    }
  };

  const handleWellMeasurementExcelUpload = async (file: File, uploadWellId: string) => {
    if (!authIdToken) return false;
    const selectedWell = wellRegistryEntries.find((entry) => entry.id === uploadWellId);
    const generation = ++uploadGeneration.current;
    const isCurrentUpload = () => generation === uploadGeneration.current;
    setWellMeasurementExcelStatus("loading");
    setWellMeasurementExcelMessage(null);
    setWellMeasurementValidationReport(null);
    setWellMeasurementOverwrite(null);
    let workbook: MeasurementValidationReport["workbook"] | undefined;
    let rowNumbers: number[] = [];
    try {
      if (!uploadWellId) throw new Error("Selecciona un pozo para cargar las mediciones.");
      workbook = await readMeasurementFile(file);
      if (!isCurrentUpload()) return false;
      const writableIds = new Set(await fetchWritableWellIds(authIdToken));
      if (!isCurrentUpload()) return false;
      if (!selectedWell || !writableIds.has(selectedWell.id)) {
        throw new Error("El pozo seleccionado ya no está disponible para la carga. Actualiza la página y selecciona un pozo donde tengas permiso.");
      }
      const parsed = parseMeasurementWorkbook(workbook, wellRegistryEntries, selectedWell.id);
      rowNumbers = parsed.rowNumbers;
      // Validate on the server and find stored values this file would replace.
      const preview = summarizeMeasurementPreview(await previewWellMeasurementsBatch(authIdToken, parsed.payloads), rowNumbers);
      if (!isCurrentUpload()) return false;
      if (preview.changedCount > 0 || parsed.warnings.length > 0) {
        setWellMeasurementOverwrite({ wellId: selectedWell.id, wellName: selectedWell.name, payloads: parsed.payloads, rowNumbers, warnings: parsed.warnings, ...preview });
        setWellMeasurementExcelStatus("idle");
        return false;
      }
      const result = await ingestWellMeasurementsBatch(authIdToken, parsed.payloads);
      if (!isCurrentUpload()) return false;
      setWellMeasurementExcelStatus("ready");
      setWellMeasurementExcelMessage(measurementUploadSummary(selectedWell.name, result));
      // A failed summary refresh must not report a committed batch as unsuccessful.
      await refreshWells().catch(() => undefined);
      return isCurrentUpload();
    } catch (error) {
      if (!isCurrentUpload()) return false;
      setWellMeasurementExcelStatus("error");
      setWellMeasurementExcelMessage(workbookUploadErrorMessage(error, rowNumbers));
      const { issues, total } = workbookUploadIssues(error, rowNumbers);
      if (selectedWell && workbook && findMeasurementSheet(workbook) && issues.length) {
        setWellMeasurementValidationReport({ workbook, issues, total, filename: file.name, selectedWell });
      }
      return false;
    }
  };

  /** Save a reviewed upload whose rows replace stored values. */
  const confirmWellMeasurementOverwrite = async () => {
    const pending = wellMeasurementOverwrite;
    if (!authIdToken || !pending) return false;
    const generation = ++uploadGeneration.current;
    const isCurrentUpload = () => generation === uploadGeneration.current;
    setWellMeasurementExcelStatus("loading");
    setWellMeasurementExcelMessage(null);
    try {
      const result = await ingestWellMeasurementsBatch(authIdToken, pending.payloads);
      if (!isCurrentUpload()) return false;
      setWellMeasurementOverwrite(null);
      setWellMeasurementExcelStatus("ready");
      setWellMeasurementExcelMessage(measurementUploadSummary(pending.wellName, result));
      await refreshWells().catch(() => undefined);
      return isCurrentUpload();
    } catch (error) {
      if (!isCurrentUpload()) return false;
      setWellMeasurementOverwrite(null);
      setWellMeasurementExcelStatus("error");
      setWellMeasurementExcelMessage(error instanceof ApiRequestError && error.status === 409
        ? "Las mediciones del pozo cambiaron mientras revisabas la carga. No se guardó nada. Vuelve a cargar la planilla para revisar los cambios."
        : workbookUploadErrorMessage(error, pending.rowNumbers));
      return false;
    }
  };

  return {
    confirmWellMeasurementOverwrite,
    wellMeasurementOverwrite,
    handleWellMeasurementChange: (next: Partial<WellMeasurementFormState>) =>
      setWellMeasurementForm((previous) => ({ ...previous, ...next })),
    handleWellMeasurementExcelUpload,
    clearWellMeasurementValidation,
    handleWellMeasurementSubmit,
    handleWellRegistryChange: (next: Partial<WellRegistryFormState>) => {
      setWellCreationConnectionMessage(null);
      setWellRegistryForm((previous) => ({ ...previous, ...next }));
      setWellRegistryMessage(null);
      setWellRegistryStatus("ready");
    },
    handleWellRegistryDelete,
    handleWellRegistrySubmit,
    handleWellRegistryUpdate,
    selectedWellId,
    setSelectedWellId,
    wellMeasurementValidationReport,
    wellMeasurementExcelMessage,
    wellMeasurementExcelStatus,
    wellMeasurementForm,
    wellMeasurementMessage,
    wellMeasurementStatus,
    wellCreationConnectionMessage,
    wellRegistryEntries,
    wellRegistryForm,
    wellRegistryMessage,
    wellRegistryStatus,
    wells,
    wellsCapabilities,
    wellsErrorMessage,
    wellsAccess,
    wellsStatus,
  };
}
