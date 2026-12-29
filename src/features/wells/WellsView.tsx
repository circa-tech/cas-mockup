import { ArrowLeft } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import type { PendingMeasurementOverwrite } from "./measurementOverwrite";
import type { WellMapPoint } from "../../data/mockupData";
import { fetchWritableWellIds, type WellRegistryEntry, type WorkCodeInUse } from "../../services/wellsApi";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "../../lib/queryKeys";
import type { RemoteLoadStatus } from "../../types/remote";
import type { MeasurementValidationReport } from "./measurementWorkbook";
import { type MeasurementWellsStatus, WellMeasurementIngestPanel } from "./WellMeasurementIngestPanel";
import { WellRegistryAdminPanel } from "./WellRegistryAdminPanel";
import { Panel } from "../../components/Panel";
import { RemoteDataState } from "../../components/RemoteDataState";
import { defaultWellChartPreferences, WellDetailScreen, type WellChartPreferences } from "./WellDetailScreen";
import { WellsSelectionScreen } from "./WellsSelectionScreen";
import { buildWellListItems, findRegistryEntry } from "./wellSelection";
import { parentWellsRoute, readWellsRoute, wellsRouteHash, type WellsRoute } from "./wellsNavigation";
import type { WellMeasurementFormState, WellRegistryFormState } from "./wellsView.types";
export type { WellMeasurementFormState, WellRegistryFormState } from "./wellsView.types";

export function WellsView({
  authIdToken,
  authUid,
  canAddMeasurements,
  canCreateWells,
  canDeleteWells,
  canManageWells,
  canManageCas,
  errorMessage,
  isLoggedIn,
  now,
  onWellRegistryChange,
  onWellRegistryDelete,
  onWellRegistrySubmit,
  onWellRegistryUpdate,
  onWellMeasurementChange,
  onWellMeasurementExcelUpload,
  onWellMeasurementValidationClear,
  wellMeasurementValidationReport,
  wellMeasurementOverwrite,
  onWellMeasurementOverwriteConfirm,
  onWellMeasurementSubmit,
  onSelectWell,
  selectedWellId,
  status,
  wellMeasurementExcelMessage,
  wellMeasurementExcelStatus,
  wellMeasurementForm,
  wellMeasurementMessage,
  wellMeasurementStatus,
  wellRegistryEntries,
  wellRegistryForm,
  wellRegistryMessage,
  wellCreationConnectionMessage,
  wellRegistryStatus,
  wells,
}: {
  authIdToken: string | null;
  authUid: string | null;
  /** Can write measurements to at least one well. */
  canAddMeasurements: boolean;
  canCreateWells: boolean;
  canDeleteWells: boolean;
  canManageWells: boolean;
  canManageCas: boolean;
  errorMessage: string | null;
  isLoggedIn: boolean;
  now: Date;
  onWellRegistryChange: (next: Partial<WellRegistryFormState>) => void;
  onWellRegistryDelete: (wellId: string) => Promise<void>;
  onWellRegistrySubmit: (event: FormEvent<HTMLFormElement>) => void;
  onWellRegistryUpdate: (
    wellId: string,
    event: FormEvent<HTMLFormElement>,
    confirmWorkCodeChange: (warning: WorkCodeInUse) => Promise<boolean>,
  ) => Promise<void>;
  onWellMeasurementChange: (next: Partial<WellMeasurementFormState>) => void;
  onWellMeasurementValidationClear: () => void;
  wellMeasurementValidationReport: MeasurementValidationReport | null;
  wellMeasurementOverwrite: PendingMeasurementOverwrite | null;
  onWellMeasurementOverwriteConfirm: () => Promise<boolean>;
  onWellMeasurementExcelUpload: (file: File, uploadWellId: string) => Promise<boolean>;
  onWellMeasurementSubmit: (event: FormEvent<HTMLFormElement>, userRut: string) => void;
  onSelectWell: (wellId: string) => void;
  selectedWellId: string;
  status: RemoteLoadStatus;
  wellMeasurementExcelMessage: string | null;
  wellMeasurementExcelStatus: RemoteLoadStatus;
  wellMeasurementForm: WellMeasurementFormState;
  wellMeasurementMessage: string | null;
  wellMeasurementStatus: RemoteLoadStatus;
  wellRegistryEntries: WellRegistryEntry[];
  wellRegistryForm: WellRegistryFormState;
  wellRegistryMessage: string | null;
  wellCreationConnectionMessage: string | null;
  wellRegistryStatus: RemoteLoadStatus;
  wells: WellMapPoint[];
}) {
  const queryClient = useQueryClient();
  const writableQuery = useQuery({
    queryKey: queryKeys.wells.writable(authIdToken),
    queryFn: () => fetchWritableWellIds(authIdToken!),
    enabled: Boolean(authIdToken && canAddMeasurements),
  });
  const writableIds = new Set(writableQuery.data ?? []);
  const writableEntries = wellRegistryEntries.filter((entry) => writableIds.has(entry.id));
  // Only report "no assigned wells" once both the permissions and the registry have loaded.
  const writableStatus: MeasurementWellsStatus =
    (writableQuery.isError && !writableQuery.data) || (wellRegistryStatus === "error" && !wellRegistryEntries.length)
      ? "error"
      : writableQuery.isPending || (wellRegistryStatus === "loading" && !wellRegistryEntries.length)
        || (writableQuery.isFetching && writableEntries.length === 0)
        ? "loading"
        : "ready";
  const items = buildWellListItems(wells, wellRegistryEntries);
  const singleItem = items.length === 1 ? items[0] : null;

  const [chartPreferences, setChartPreferences] = useState<WellChartPreferences>(defaultWellChartPreferences);
  const [route, setRoute] = useState<WellsRoute>(
    () => readWellsRoute(window.location.hash) ?? { screen: "list" },
  );
  useEffect(() => {
    if (!readWellsRoute(window.location.hash)) {
      const url = new URL(window.location.href);
      url.hash = wellsRouteHash({ screen: "list" });
      window.history.replaceState(window.history.state, "", url);
    }
    const sync = () => setRoute(readWellsRoute(window.location.hash) ?? { screen: "list" });
    window.addEventListener("popstate", sync);
    window.addEventListener("hashchange", sync);
    return () => {
      window.removeEventListener("popstate", sync);
      window.removeEventListener("hashchange", sync);
    };
  }, []);
  const navigate = (next: WellsRoute, { replace = false } = {}) => {
    const url = new URL(window.location.href);
    url.hash = wellsRouteHash(next);
    if (replace) {
      window.history.replaceState(window.history.state, "", url);
    } else {
      const depth = Number(window.history.state?.wellsDepth ?? 0);
      window.history.pushState({ ...window.history.state, wellsDepth: depth + 1 }, "", url);
    }
    setRoute(next);
  };
  /** Return to the previous wells screen, or to the parent one after opening a shared link. */
  const goBack = () => {
    if (Number(window.history.state?.wellsDepth ?? 0) > 0) window.history.back();
    else navigate(parentWellsRoute(route), { replace: true });
  };
  const openWell = (wellId: string) => {
    onSelectWell(wellId);
    navigate({ screen: "detail", wellId });
  };

  const routeWellId = route.screen === "list" ? null : route.wellId;
  useEffect(() => {
    if (route.screen !== "measurement") return;
    // Permissions may have changed since they were cached.
    if (authIdToken && canAddMeasurements) void writableQuery.refetch({ cancelRefetch: false });
    onWellMeasurementValidationClear();
    if (routeWellId) {
      const entryId = findRegistryEntry(wellRegistryEntries, routeWellId)?.id ?? routeWellId;
      onWellMeasurementChange({ wellId: entryId });
    }
    // Runs when the measurement screen opens, not on each data refresh.
  }, [route.screen, routeWellId]);

  const routeEntry = routeWellId ? findRegistryEntry(wellRegistryEntries, routeWellId) : undefined;
  const routeWellName = routeWellId
    ? items.find((item) => item.well.id === routeWellId)?.well.name ?? routeEntry?.name
    : undefined;
  const connectionNotice = wellCreationConnectionMessage
    ? <p className="form-feedback is-error" role="alert">{wellCreationConnectionMessage}</p>
    : null;

  if (route.screen === "measurement" && canAddMeasurements) {
    return (
      <div className="view-stack">
        <WellsSectionHeader
          backLabel={route.wellId || singleItem ? "Volver a la ficha" : "Todos los pozos"}
          onBack={goBack}
          subtitle={routeWellName ? `Pozo ${routeWellName}` : "Registra los valores medidos en tus pozos."}
          title="Agregar medición"
        />
        <WellMeasurementIngestPanel
          key={`${authUid}:${routeEntry?.id ?? ""}:${Boolean(routeEntry && writableIds.has(routeEntry.id))}`}
          authIdToken={authIdToken}
          authUid={authUid}
          excelMessage={wellMeasurementExcelMessage}
          excelStatus={wellMeasurementExcelStatus}
          entries={writableEntries}
          entriesStatus={writableStatus}
          onRetryEntries={() => void queryClient.refetchQueries({ queryKey: ["wells"], type: "active" })}
          form={wellMeasurementForm}
          initialUploadWellId={routeEntry && writableIds.has(routeEntry.id) ? routeEntry.id : ""}
          individualStatus={wellMeasurementStatus}
          message={wellMeasurementMessage}
          onChange={onWellMeasurementChange}
          onExcelUpload={onWellMeasurementExcelUpload}
          onValidationClear={onWellMeasurementValidationClear}
          validationReport={wellMeasurementValidationReport}
          overwrite={wellMeasurementOverwrite}
          onOverwriteConfirm={onWellMeasurementOverwriteConfirm}
          onSubmit={onWellMeasurementSubmit}
        />
      </div>
    );
  }

  if (route.screen === "admin" && canCreateWells) {
    return (
      <div className="view-stack">
        <WellsSectionHeader
          backLabel={route.wellId || singleItem ? "Volver a la ficha" : "Todos los pozos"}
          onBack={goBack}
          subtitle={routeWellName ? `Editando ${routeWellName}` : "Registra pozos, sus accesos y organizaciones CAS."}
          title="Administrar pozos"
        />
        <WellRegistryAdminPanel
          authIdToken={authIdToken}
          authUid={authUid}
          canDeleteWells={canDeleteWells}
          canManageCas={canManageCas}
          canManageWells={canManageWells}
          entries={wellRegistryEntries}
          form={wellRegistryForm}
          initialEditingWellId={routeEntry?.id ?? null}
          message={wellRegistryMessage}
          onChange={onWellRegistryChange}
          onDeleteWell={onWellRegistryDelete}
          onSubmit={onWellRegistrySubmit}
          onUpdateWell={onWellRegistryUpdate}
          status={wellRegistryStatus}
        />
      </div>
    );
  }

  if (isLoggedIn && (status === "loading" || status === "error" || items.length === 0)) {
    // With no measured wells, wait for the registry before saying there are none.
    const isLoading = status === "loading" || (items.length === 0 && wellRegistryStatus === "loading");
    return (
      <div className="view-stack well-monitoring">
        <WellsSectionHeader
          subtitle="Revisa a qué profundidad está el agua en tus pozos, cómo ha cambiado y si están enviando datos."
          title="Pozos y calidad de agua"
        />
        {connectionNotice}
        <Panel
          title={isLoading ? "Cargando pozos" : "Pozos sin datos"}
          subtitle="Lectura de mediciones subterraneas desde la API"
        >
          <RemoteDataState
            message={
              isLoading
                ? "Consultando datos reales de pozos."
                : errorMessage ?? "La API no entrego pozos disponibles para este usuario."
            }
            title={isLoading ? "Cargando datos reales" : "Sin datos disponibles"}
            tone={isLoading ? "loading" : "error"}
          />
        </Panel>
      </div>
    );
  }

  // An unknown or inaccessible well shows the selection; a single well opens directly.
  const detailItem = (route.screen === "detail"
    ? items.find((item) => item.well.id === route.wellId)
    : undefined) ?? singleItem;

  if (detailItem) {
    const entryId = detailItem.entry?.id ?? detailItem.well.id;
    return (
      <WellDetailScreen
        authIdToken={authIdToken}
        chartPreferences={chartPreferences}
        onChartPreferencesChange={setChartPreferences}
        // If permissions fail to load, keep the button: the next screen explains it and offers a retry.
        canAddMeasurement={canAddMeasurements && (writableIds.has(entryId) || writableStatus === "error")}
        canEditWell={canCreateWells && canManageWells && Boolean(detailItem.entry)}
        // Same rule as the API: general admins, or whoever records measurements in this well.
        canManagePhotos={canManageWells || (canAddMeasurements && writableIds.has(entryId))}
        entry={detailItem.entry}
        isLoggedIn={isLoggedIn}
        notice={connectionNotice}
        now={now}
        onAddMeasurement={() => navigate({ screen: "measurement", wellId: detailItem.well.id })}
        onBack={singleItem ? null : goBack}
        onEditWell={() => navigate({ screen: "admin", wellId: detailItem.well.id })}
        onManageWells={singleItem && canCreateWells ? () => navigate({ screen: "admin", wellId: null }) : null}
        status={status}
        subsector={detailItem.subsector}
        well={detailItem.well}
      />
    );
  }

  return (
    <WellsSelectionScreen
      canAddMeasurements={canAddMeasurements}
      canManageWells={canCreateWells}
      items={items}
      notice={connectionNotice}
      onAddMeasurement={() => navigate({ screen: "measurement", wellId: null })}
      onManageWells={() => navigate({ screen: "admin", wellId: null })}
      onOpenWell={openWell}
    />
  );
}

function WellsSectionHeader({
  backLabel,
  onBack,
  subtitle,
  title,
}: {
  backLabel?: string;
  onBack?: () => void;
  subtitle: string;
  title: string;
}) {
  return (
    <div className="well-detail-head">
      {onBack && (
        <a
          href="#pozos"
          className="well-back-link"
          onClick={(event) => {
            event.preventDefault();
            onBack();
          }}
        >
          <ArrowLeft size={16} aria-hidden="true" />
          {backLabel}
        </a>
      )}
      <div className="view-intro">
        <h2>{title}</h2>
        <p>{subtitle}</p>
      </div>
    </div>
  );
}
