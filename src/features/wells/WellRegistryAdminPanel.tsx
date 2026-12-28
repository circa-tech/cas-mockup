import { useQuery } from "@tanstack/react-query";
import { FormEvent, useEffect, useState } from "react";
import { toRemoteErrorMessage } from "../../app/remoteError";
import { Panel } from "../../components/Panel";
import { queryKeys } from "../../lib/queryKeys";
import {
  fetchCasOrganizations,
  fetchMyCasOrganizations,
  type CasOrganization,
  type WellRegistryEntry,
  type WorkCodeInUse,
} from "../../services/wellsApi";
import type { RemoteLoadStatus } from "../../types/remote";
import { WellCasAdminPanel } from "./WellCasAdminPanel";
import { WellRegistryEditor } from "./WellRegistryEditor";
import { WellWritersPanel } from "./WellWritersPanel";
import type { WellRegistryFormState } from "./wellsView.types";

export function WellRegistryAdminPanel({
  authIdToken,
  authUid,
  canDeleteWells,
  canManageCas,
  canManageWells,
  entries,
  form,
  initialEditingWellId = null,
  message,
  onChange,
  onDeleteWell,
  onSubmit,
  onUpdateWell,
  status,
}: {
  authIdToken: string | null;
  authUid: string | null;
  canDeleteWells: boolean;
  canManageCas: boolean;
  canManageWells: boolean;
  entries: WellRegistryEntry[];
  form: WellRegistryFormState;
  initialEditingWellId?: string | null;
  message: string | null;
  onChange: (next: Partial<WellRegistryFormState>) => void;
  onDeleteWell: (wellId: string) => Promise<void>;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onUpdateWell: (wellId: string, event: FormEvent<HTMLFormElement>, confirmWorkCodeChange: (warning: WorkCodeInUse) => Promise<boolean>) => Promise<void>;
  status: RemoteLoadStatus;
}) {
  const [activeAdminView, setActiveAdminView] =
    useState<"registry" | "writers" | "cas">("registry");
  const organizationsQuery = useQuery({
    queryKey: canManageCas
      ? queryKeys.wells.casOrganizations(authIdToken)
      : queryKeys.wells.myCasOrganizations(authIdToken),
    queryFn: () => canManageCas
      ? fetchCasOrganizations(authIdToken!)
      : fetchMyCasOrganizations(authIdToken!),
    enabled: Boolean(authIdToken),
    staleTime: 5 * 60 * 1000,
  });
  const organizations = organizationsQuery.data ?? [];
  const organizationsError = organizationsQuery.error
    ? toRemoteErrorMessage(
        organizationsQuery.error,
        "No fue posible cargar las organizaciones CAS.",
      )
    : null;

  useEffect(() => {
    const firstOrganization = organizations[0];
    if (firstOrganization && !form.casId) onChange({ casId: firstOrganization.id });
  }, [form.casId, onChange, organizations]);

  const refreshOrganizations = async (): Promise<CasOrganization[]> => {
    const result = await organizationsQuery.refetch();
    return result.data ?? [];
  };

  return (
    <Panel
      title="Administrar pozos"
      subtitle={`${entries.length} ${entries.length === 1 ? "pozo registrado" : "pozos registrados"}`}
    >
      <div className="well-admin-view-nav" role="tablist" aria-label="Administrar pozos">
        <button
          type="button"
          role="tab"
          aria-selected={activeAdminView === "registry"}
          className={activeAdminView === "registry" ? "is-active" : ""}
          onClick={() => setActiveAdminView("registry")}
        >
          Registro
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeAdminView === "writers"}
          className={activeAdminView === "writers" ? "is-active" : ""}
          onClick={() => setActiveAdminView("writers")}
        >
          Accesos
        </button>
        {canManageCas && (
          <button
            type="button"
            role="tab"
            aria-selected={activeAdminView === "cas"}
            className={activeAdminView === "cas" ? "is-active" : ""}
            onClick={() => setActiveAdminView("cas")}
          >
            Gestion CAS
          </button>
        )}
      </div>

      {activeAdminView === "registry" && (
        <WellRegistryEditor
          canDeleteWells={canDeleteWells}
          canManageWells={canManageWells}
          entries={entries}
          form={form}
          initialEditingWellId={initialEditingWellId}
          message={message}
          onChange={onChange}
          onDeleteWell={onDeleteWell}
          onSubmit={onSubmit}
          onUpdateWell={onUpdateWell}
          organizations={organizations}
          organizationsError={organizationsError}
          status={status}
        />
      )}

      {activeAdminView === "cas" && canManageCas && (
        <WellCasAdminPanel
          authIdToken={authIdToken}
          onDefaultCasChange={(casId) => onChange({ casId })}
          organizations={organizations}
          refreshOrganizations={refreshOrganizations}
        />
      )}

      {activeAdminView === "writers" && (
        <WellWritersPanel
          authIdToken={authIdToken}
          authUid={authUid}
          canManageCas={canManageCas}
          entries={entries}
        />
      )}
    </Panel>
  );
}
