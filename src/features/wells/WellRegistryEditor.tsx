import { useConfirmationDialog } from "../../components/useConfirmationDialog";
import { MapPinned, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { FormEvent, ReactNode, lazy, useEffect, useRef, useState } from "react";
import type { CasOrganization, WellRegistryEntry, WorkCodeInUse } from "../../services/wellsApi";
import type { RemoteLoadStatus } from "../../types/remote";
import type { WellRegistryFormState } from "./wellsView.types";
import { geographicToUtm, parseUtmZone, utmToGeographic } from "./coordinateConversion";
import { REGISTRY_PAGE_SIZE, filterRegistryEntries } from "./wellRegistrySearch";

const StatusLeafletMap = lazy(() =>
  import("../../components/StatusLeafletMap").then((module) => ({
    default: module.StatusLeafletMap,
  })),
);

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

// Solo centra la vista inicial del mapa; nunca se copia al formulario ni al payload.
const COPIAPO_MAP_CENTER: [number, number] = [-27.3668, -70.3323];
const COPIAPO_UTM_ZONE = 19;
const COPIAPO_UTM_HUSO = "19S";
const COPIAPO_DATUM = "WGS84";

const emptyOwnerContact = () => ({
  email: "",
  phone: "",
  representative: "",
  rut: "",
});

const stringValue = (value: string | number | null | undefined) =>
  value === null || value === undefined ? "" : String(value);

const dateValue = (value: string | null | undefined) => value?.slice(0, 10) ?? "";

const waterRightLabel = {
  anio: "Año",
  cbr: "CBR",
  fojas: "Fojas",
  numero: "Número",
} as const;

const sumWaterRights = (
  waterRights: WellRegistryFormState["waterRights"],
  field: "authorizedFlowRate" | "authorizedVolume",
) => {
  const values = waterRights.map((right) => Number.parseFloat(right[field]));
  if (values.length === 0 || values.some((value) => !Number.isFinite(value) || value < 0)) {
    return "";
  }
  return new Intl.NumberFormat("es-CL", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(values.reduce((total, value) => total + value, 0));
};

const entryToForm = (entry: WellRegistryEntry): WellRegistryFormState => ({
  aquiferSector: entry.aquiferSector ?? "",
  casId: entry.casId,
  catchmentStatus: entry.catchmentStatus ?? "",
  centroControlRut: entry.centroControlRut ?? "",
  codigoObra: entry.codigoObra ?? "",
  datum: COPIAPO_DATUM,
  fieldContactEmail: entry.fieldContactEmail ?? "",
  fieldContactPhone: entry.fieldContactPhone ?? "",
  fieldContactRepresentative: entry.fieldContactRepresentative ?? "",
  flowmeterBrand: entry.flowmeterBrand ?? "",
  flowmeterDiameter: stringValue(entry.flowmeterDiameter),
  flowmeterInstallationDate: dateValue(entry.flowmeterInstallationDate),
  flowmeterModel: entry.flowmeterModel ?? "",
  habilitationDiameter: stringValue(entry.habilitationDiameter),
  huso: COPIAPO_UTM_HUSO,
  lat: stringValue(entry.lat),
  levelProbeBrand: entry.levelProbeBrand ?? "",
  levelProbeDiameter: stringValue(entry.levelProbeDiameter),
  levelProbeInstallationDate: dateValue(entry.levelProbeInstallationDate),
  levelProbeInstallationDepth: stringValue(entry.levelProbeInstallationDepth),
  locationReference: entry.locationReference ?? "",
  lng: stringValue(entry.lng),
  name: entry.name,
  observations: entry.observations ?? "",
  externalFolderUrl: entry.externalFolderUrl ?? "",
  titularName: entry.titularName ?? "",
  titularRut: entry.titularRut ?? "",
  ownerContacts:
    entry.ownerContacts && entry.ownerContacts.length > 0
      ? entry.ownerContacts.map((contact) => ({
          email: contact.email ?? "",
          phone: contact.phone ?? "",
          representative: contact.representative ?? "",
          rut: contact.rut ?? "",
        }))
      : [emptyOwnerContact()],
  provider: entry.provider ?? "",
  pumpDepth: stringValue(entry.pumpDepth),
  shac: entry.shac ?? "",
  shacSubsector: entry.shacSubsector ?? "",
  telemetryEnabled:
    entry.telemetryEnabled === null || entry.telemetryEnabled === undefined
      ? ""
      : String(entry.telemetryEnabled),
  utmEasting: stringValue(entry.utmEasting),
  utmNorthing: stringValue(entry.utmNorthing),
  waterRights:
    entry.waterRights && entry.waterRights.length > 0
      ? entry.waterRights.map((right) => ({
          anio: stringValue(right.anio),
          authorizedFlowRate: stringValue(right.authorizedFlowRate),
          authorizedVolume: stringValue(right.authorizedVolume),
          cbr: right.cbr ?? "",
          fojas: right.fojas ?? "",
          holderName: right.holderName ?? "",
          holderRut: right.holderRut ?? "",
          numero: right.numero ?? "",
        }))
      : [emptyWaterRight()],
  wellDepth: stringValue(entry.wellDepth),
});

type RegistryEditorProps = {
  canDeleteWells: boolean;
  canManageWells: boolean;
  entries: WellRegistryEntry[];
  form: WellRegistryFormState;
  /** Opens the editor already loaded with this well. */
  initialEditingWellId?: string | null;
  message: string | null;
  onChange: (next: Partial<WellRegistryFormState>) => void;
  onDeleteWell: (wellId: string) => Promise<void>;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onUpdateWell: (wellId: string, event: FormEvent<HTMLFormElement>, confirmWorkCodeChange: (warning: WorkCodeInUse) => Promise<boolean>) => Promise<void>;
  organizations: CasOrganization[];
  organizationsError: string | null;
  status: RemoteLoadStatus;
};

export function WellRegistryEditor({
  canDeleteWells,
  canManageWells,
  entries,
  form,
  initialEditingWellId = null,
  message,
  onChange,
  onDeleteWell,
  onSubmit,
  onUpdateWell,
  organizations,
  organizationsError,
  status,
}: RegistryEditorProps) {
  const { confirm, confirmationDialog } = useConfirmationDialog();
  const [editingWellId, setEditingWellId] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const openedInitialWell = useRef<string | null>(null);
  useEffect(() => {
    if (!canManageWells || !initialEditingWellId || openedInitialWell.current === initialEditingWellId) return;
    const entry = entries.find((item) => item.id === initialEditingWellId);
    if (!entry) return;
    openedInitialWell.current = initialEditingWellId;
    setEditingWellId(entry.id);
    onChange(entryToForm(entry));
    formRef.current?.scrollIntoView({ block: "start" });
  }, [canManageWells, entries, initialEditingWellId, onChange]);
  const [registryQuery, setRegistryQuery] = useState("");
  const [registryLimit, setRegistryLimit] = useState(REGISTRY_PAGE_SIZE);
  const matchingEntries = filterRegistryEntries(entries, registryQuery);
  const visibleEntries = matchingEntries.slice(0, registryLimit);
  const previewLat = Number.parseFloat(form.lat);
  const previewLng = Number.parseFloat(form.lng);
  const hasPreviewLocation = Number.isFinite(previewLat) && Number.isFinite(previewLng);
  const handleGeographicCoordinateChange = (field: "lat" | "lng", value: string) => {
    const nextLatitude = Number(field === "lat" ? value : form.lat);
    const nextLongitude = Number(field === "lng" ? value : form.lng);
    const converted = value.trim() && Number.isFinite(nextLatitude) && Number.isFinite(nextLongitude)
      ? geographicToUtm(nextLatitude, nextLongitude, COPIAPO_UTM_ZONE)
      : null;
    const validCopiapoZone = converted?.hemisphere === "S";
    onChange({
      [field]: value,
      ...(converted && validCopiapoZone
        ? {
            utmEasting: converted.easting.toFixed(2),
            utmNorthing: converted.northing.toFixed(2),
            huso: COPIAPO_UTM_HUSO,
            datum: COPIAPO_DATUM,
          }
        : {
            utmEasting: "",
            utmNorthing: "",
            huso: COPIAPO_UTM_HUSO,
            datum: COPIAPO_DATUM,
          }),
    });
  };
  const handleUtmCoordinateChange = (
    field: "utmEasting" | "utmNorthing",
    value: string,
  ) => {
    const eastingValue = field === "utmEasting" ? value : form.utmEasting;
    const northingValue = field === "utmNorthing" ? value : form.utmNorthing;
    const zone = parseUtmZone(COPIAPO_UTM_HUSO);
    const easting = Number(eastingValue);
    const northing = Number(northingValue);
    const coordinates =
      eastingValue.trim() && northingValue.trim() && zone
        ? utmToGeographic(easting, northing, zone.zone, zone.hemisphere)
        : null;
    onChange({
      [field]: value,
      ...(coordinates
        ? {
            lat: coordinates.latitude.toFixed(6),
            lng: coordinates.longitude.toFixed(6),
            huso: COPIAPO_UTM_HUSO,
            datum: COPIAPO_DATUM,
          }
        : { lat: "", lng: "", huso: COPIAPO_UTM_HUSO, datum: COPIAPO_DATUM }),
    });
  };
  const handleWellDelete = async (entry: WellRegistryEntry) => {
    if (!(await confirm({ title: "¿Eliminar este pozo?", description: `Se eliminará el pozo ${entry.name} del registro activo.`, confirmLabel: "Eliminar pozo", destructive: true }))) return;
    await onDeleteWell(entry.id);
    if (editingWellId === entry.id) setEditingWellId(null);
  };

  return (
    <>
      {confirmationDialog}
      <form
        ref={formRef}
        className="manual-entry-form registry-editor-form"
        onInvalid={(event) => {
          let details = (event.target as HTMLElement).closest("details");
          while (details) {
            details.open = true;
            details = details.parentElement?.closest("details") ?? null;
          }
        }}
        onSubmit={(event) => {
          if (editingWellId) {
            void onUpdateWell(editingWellId, event, (warning) => confirm({
              title: "¿Cambiar el código de obra de un pozo con telemetría?",
              description: `${warning.message} Revisa con el proveedor de telemetría antes de continuar.`,
              confirmLabel: "Cambiar de todos modos",
              destructive: true,
            }));
            return;
          }
          onSubmit(event);
        }}
      >
        <div className="well-admin-intro">
          <span className="well-admin-intro-icon" aria-hidden="true"><MapPinned size={22} /></span>
          <div>
            <h4>Registro de pozos</h4>
            <p>Completa los datos del pozo, revisa su ubicación en el mapa y guárdalo.</p>
          </div>
        </div>
        <div className="registry-primary-grid">
          <section className="registry-required-card" aria-labelledby="registry-required-heading">
            <h4 id="registry-required-heading">Datos principales</h4>
            <label>
              <span>CAS *</span>
              <select
                value={form.casId}
                onChange={(event) => onChange({ casId: event.target.value })}
                aria-describedby={organizationsError ? "organizations-error" : undefined}
                aria-invalid={Boolean(organizationsError)}
                required
              >
                {organizations.length === 0 && <option value="">Sin CAS disponibles</option>}
                {organizations.map((organization) => (
                  <option key={organization.id} value={organization.id}>
                    {organization.code} - {organization.name}
                  </option>
                ))}
              </select>
              {organizationsError && (
                <small id="organizations-error" className="field-error" role="alert">
                  {organizationsError}
                </small>
              )}
            </label>

            <div className="manual-two-col">
              <label>
                <span>Código de obra (opcional)</span>
                <input
                  type="text"
                  value={form.codigoObra}
                  placeholder="Ingresa un código si el pozo lo tiene"
                  onChange={(event) => onChange({ codigoObra: event.target.value })}
                />
              </label>
              <label>
                <span>Nombre *</span>
                <input
                  type="text"
                  value={form.name}
                  placeholder="Pozo Norte"
                  onChange={(event) => onChange({ name: event.target.value })}
                  required
                />
              </label>
            </div>

            <div className="registry-location-intro">
              <h5>Ubicación</h5>
              <p>Puedes ingresar las coordenadas en Latitud/Longitud o en UTM.</p>
            </div>
            <div className="registry-coordinate-row">
              <div className="registry-geographic-fields manual-two-col">
                <label>
                  <span>Latitud *</span>
                  <input
                    type="number"
                    step="0.000001"
                    value={form.lat}
                    placeholder="Ej. -27.3668"
                    onChange={(event) => handleGeographicCoordinateChange("lat", event.target.value)}
                    required
                  />
                </label>
                <label>
                  <span>Longitud *</span>
                  <input
                    type="number"
                    step="0.000001"
                    value={form.lng}
                    placeholder="Ej. -70.3323"
                    onChange={(event) => handleGeographicCoordinateChange("lng", event.target.value)}
                    required
                  />
                </label>
              </div>
              <div className="registry-utm-fields" aria-labelledby="registry-utm-heading">
                <h5 id="registry-utm-heading">Coordenadas UTM *</h5>
                <label>
                  <span>Este *</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.utmEasting}
                    placeholder="368000.00"
                    onChange={(event) => handleUtmCoordinateChange("utmEasting", event.target.value)}
                    required
                  />
                </label>
                <label>
                  <span>Norte *</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.utmNorthing}
                    placeholder="6972000.00"
                    onChange={(event) => handleUtmCoordinateChange("utmNorthing", event.target.value)}
                    required
                  />
                </label>
                <label>
                  <span>Huso</span>
                  <input
                    type="text"
                    value={COPIAPO_UTM_HUSO}
                    readOnly
                  />
                </label>
                <label>
                  <span>Datum</span>
                  <input
                    type="text"
                    value={COPIAPO_DATUM}
                    readOnly
                  />
                </label>
              </div>
            </div>
          </section>
          <section className="registry-map-card" aria-labelledby="registry-map-heading">
            <h4 id="registry-map-heading">Ubicación en mapa</h4>
            <div className="registry-map-preview">
              <StatusLeafletMap
                className="is-registry-preview"
                initialCenter={COPIAPO_MAP_CENTER}
                initialZoom={10}
                points={
                  hasPreviewLocation ? [
                    {
                      id: "new-well-preview",
                      lat: previewLat,
                      lastUpdate: new Date().toISOString(),
                      lng: previewLng,
                      name: form.name || form.codigoObra || "Nuevo pozo",
                      sourceType: "manual",
                      status: "fresh",
                    },
                  ] : []
                }
                selectedPointId={hasPreviewLocation ? "new-well-preview" : undefined}
                selectedPointZoom={hasPreviewLocation ? 16 : undefined}
              />
            </div>
            <p className="registry-map-hint">
              {hasPreviewLocation
                ? "El marcador muestra las coordenadas ingresadas."
                : "Ingresa la latitud y longitud del pozo para marcar su ubicación en el mapa."}
            </p>
          </section>
        </div>

        <section className="registry-required-category" aria-labelledby="water-rights-heading">
          <div className="registry-required-heading">
            <div>
              <h3 id="water-rights-heading">Derechos de aprovechamiento *</h3>
              <p>Registra cada derecho por separado. Los totales se calculan automáticamente.</p>
            </div>
            <button
              type="button"
              className="icon-text-button"
              onClick={() => onChange({ waterRights: [...form.waterRights, emptyWaterRight()] })}
            >
              <Plus size={16} aria-hidden="true" />
              Agregar derecho
            </button>
          </div>
          <div className="registry-category-fields">
            <WaterRightsEditor form={form} onChange={onChange} />

            <div className="water-right-totals">
              <label>
                <span>Caudal autorizado total (L/s)</span>
                <input readOnly value={sumWaterRights(form.waterRights, "authorizedFlowRate")} />
              </label>
              <label>
                <span>Volumen anual autorizado total (m³/año)</span>
                <input readOnly value={sumWaterRights(form.waterRights, "authorizedVolume")} />
              </label>
            </div>
          </div>
        </section>

        <details className="registry-optional-section">
          <summary>
            <span>Datos opcionales</span>
            <small>Completa los que tengas disponibles</small>
          </summary>
          <div className="registry-optional-content">
            <OptionalGroup title="Titular">
              <div className="manual-two-col">
                <label><span>Nombre o razón social</span><input value={form.titularName} onChange={(event) => onChange({ titularName: event.target.value })} /></label>
                <label><span>RUT del titular del pozo</span><input value={form.titularRut} placeholder="12.345.678-5" onChange={(event) => onChange({ titularRut: event.target.value })} /></label>
              </div>
              <small>Ambos datos son opcionales y se pueden completar por separado.</small>
            </OptionalGroup>
            <OptionalGroup title="Telemetría y estado">
              <div className="manual-two-col">
                <label>
                  <span>Proveedor de telemetría</span>
                  <input
                    type="text"
                    value={form.provider}
                    placeholder="Proveedor Norte"
                    onChange={(event) => onChange({ provider: event.target.value })}
                  />
                </label>
                <label>
                  <span>RUT del centro de control</span>
                  <input
                    type="text"
                    value={form.centroControlRut}
                    placeholder="77555666-7"
                    onChange={(event) => onChange({ centroControlRut: event.target.value })}
                  />
                </label>
              </div>

              <label>
                <span>Estado de la captación</span>
                <select
                  value={form.catchmentStatus}
                  onChange={(event) => onChange({ catchmentStatus: event.target.value })}
                >
                  <option value="">Sin dato</option>
                  <option value="operativa">Operativa</option>
                  <option value="deshabilitada">Deshabilitada</option>
                  <option value="pozo_monitoreo">Pozo de monitoreo</option>
                </select>
              </label>

              <label>
                <span>Telemetría</span>
                <select
                  value={form.telemetryEnabled}
                  onChange={(event) => onChange({ telemetryEnabled: event.target.value })}
                >
                  <option value="">Sin dato</option>
                  <option value="true">Sí</option>
                  <option value="false">No</option>
                </select>
              </label>
            </OptionalGroup>

            <OptionalGroup title="Ubicación y sector">
              <label>
                <span>Sector acuífero</span>
                <input
                  type="text"
                  value={form.aquiferSector}
                  placeholder="Acuifero 1"
                  onChange={(event) => onChange({ aquiferSector: event.target.value })}
                />
              </label>

              <div className="manual-two-col">
                <label>
                  <span>SHAC</span>
                  <input
                    type="text"
                    value={form.shac}
                    placeholder="Sector hidrogeológico"
                    onChange={(event) => onChange({ shac: event.target.value })}
                  />
                </label>
                <label>
                  <span>Subsector SHAC</span>
                  <input
                    type="text"
                    value={form.shacSubsector}
                    placeholder="Subsector"
                    onChange={(event) => onChange({ shacSubsector: event.target.value })}
                  />
                </label>
              </div>

              <label>
                <span>Referencia ubicación</span>
                <input
                  type="text"
                  value={form.locationReference}
                  placeholder="Sector norte del predio"
                  onChange={(event) => onChange({ locationReference: event.target.value })}
                />
              </label>
            </OptionalGroup>

            <OptionalGroup title="Características del pozo">
              <div className="manual-two-col">
                <label>
                  <span>Profundidad del pozo (m)</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.wellDepth}
                    placeholder="80.00"
                    onChange={(event) => onChange({ wellDepth: event.target.value })}
                  />
                </label>
                <label>
                  <span>Profundidad de la bomba (m)</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.pumpDepth}
                    placeholder="55.00"
                    onChange={(event) => onChange({ pumpDepth: event.target.value })}
                  />
                </label>
              </div>

              <label>
                <span>Diámetro habilitación</span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.habilitationDiameter}
                  placeholder="8.00"
                  onChange={(event) => onChange({ habilitationDiameter: event.target.value })}
                />
              </label>
            </OptionalGroup>

            <OptionalGroup title="Caudalímetro">
              <div className="manual-two-col">
                <label>
                  <span>Diámetro</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.flowmeterDiameter}
                    placeholder="4.00"
                    onChange={(event) => onChange({ flowmeterDiameter: event.target.value })}
                  />
                </label>
                <label>
                  <span>Marca</span>
                  <input
                    type="text"
                    value={form.flowmeterBrand}
                    placeholder="Marca"
                    onChange={(event) => onChange({ flowmeterBrand: event.target.value })}
                  />
                </label>
              </div>
              <div className="manual-two-col">
                <label>
                  <span>Modelo</span>
                  <input
                    type="text"
                    value={form.flowmeterModel}
                    placeholder="Modelo"
                    onChange={(event) => onChange({ flowmeterModel: event.target.value })}
                  />
                </label>
                <label>
                  <span>Fecha de instalación</span>
                  <input
                    type="date"
                    value={form.flowmeterInstallationDate}
                    onChange={(event) =>
                      onChange({ flowmeterInstallationDate: event.target.value })
                    }
                  />
                </label>
              </div>
            </OptionalGroup>

            <OptionalGroup title="Contacto titular">
              <OwnerContactsEditor form={form} onChange={onChange} />
            </OptionalGroup>

            <OptionalGroup title="Contacto terreno">
              <div className="manual-two-col">
                <label>
                  <span>Representante</span>
                  <input
                    type="text"
                    value={form.fieldContactRepresentative}
                    placeholder="Nombre contacto"
                    onChange={(event) =>
                      onChange({ fieldContactRepresentative: event.target.value })
                    }
                  />
                </label>
                <label>
                  <span>Teléfono</span>
                  <input
                    type="tel"
                    value={form.fieldContactPhone}
                    placeholder="+56 9 1234 5678"
                    onChange={(event) => onChange({ fieldContactPhone: event.target.value })}
                  />
                </label>
              </div>
              <label>
                <span>E-mail</span>
                <input
                  type="email"
                  value={form.fieldContactEmail}
                  placeholder="terreno@cas.cl"
                  onChange={(event) => onChange({ fieldContactEmail: event.target.value })}
                />
              </label>
            </OptionalGroup>

            <OptionalGroup title="Sonda de nivel">
              <div className="manual-two-col">
                <label>
                  <span>Diámetro</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.levelProbeDiameter}
                    placeholder="1.00"
                    onChange={(event) => onChange({ levelProbeDiameter: event.target.value })}
                  />
                </label>
                <label>
                  <span>Marca</span>
                  <input
                    type="text"
                    value={form.levelProbeBrand}
                    placeholder="Marca"
                    onChange={(event) => onChange({ levelProbeBrand: event.target.value })}
                  />
                </label>
              </div>
              <div className="manual-two-col">
                <label>
                  <span>Fecha de instalación</span>
                  <input
                    type="date"
                    value={form.levelProbeInstallationDate}
                    onChange={(event) =>
                      onChange({ levelProbeInstallationDate: event.target.value })
                    }
                  />
                </label>
                <label>
                  <span>Profundidad de instalación</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={form.levelProbeInstallationDepth}
                    placeholder="55.00"
                    onChange={(event) =>
                      onChange({ levelProbeInstallationDepth: event.target.value })
                    }
                  />
                </label>
              </div>
            </OptionalGroup>

            <OptionalGroup title="Carpeta de información">
              <label>
                <span>Enlace a la carpeta (Google Drive u otro)</span>
                <input
                  type="url"
                  inputMode="url"
                  value={form.externalFolderUrl}
                  placeholder="https://drive.google.com/drive/folders/…"
                  onChange={(event) => onChange({ externalFolderUrl: event.target.value })}
                />
                <small>
                  Con un enlace, la ficha muestra el botón “Carpeta de información”. Quién puede
                  abrirla se define en Drive, no en la plataforma.
                </small>
              </label>
            </OptionalGroup>

            <OptionalGroup title="Observaciones">
              <label>
                <span>Observaciones</span>
                <textarea
                  value={form.observations}
                  placeholder="Notas generales del pozo"
                  onChange={(event) => onChange({ observations: event.target.value })}
                />
              </label>
            </OptionalGroup>
          </div>
        </details>

        <div className="registry-form-actions">
          <button type="submit" disabled={status === "loading"}>
            {status === "loading"
              ? "Guardando..."
              : editingWellId
                ? "Guardar cambios"
                : "Crear pozo"}
          </button>
          {editingWellId && (
            <button
              type="button"
              className="secondary-button"
              disabled={status === "loading"}
              onClick={() => setEditingWellId(null)}
            >
              Cancelar edición
            </button>
          )}
        </div>
        {message && (
          <p
            className={`form-feedback ${status === "ready" ? "is-success" : "is-error"}`}
            role={status === "error" ? "alert" : "status"}
            aria-live={status === "error" ? "assertive" : "polite"}
          >
            {message}
          </p>
        )}
      </form>

      {entries.length > 0 && (
        <div className="registry-list">
          <label className="registry-search">
            <Search size={16} aria-hidden="true" />
            <input
              type="search"
              aria-label="Buscar pozo"
              placeholder="Buscar por nombre, código de obra, CAS o titular"
              value={registryQuery}
              onChange={(event) => {
                setRegistryQuery(event.target.value);
                setRegistryLimit(REGISTRY_PAGE_SIZE);
              }}
            />
          </label>
          <small className="registry-count" role="status">
            {matchingEntries.length === 0
              ? "Ningún pozo coincide con la búsqueda."
              : `Mostrando ${visibleEntries.length} de ${matchingEntries.length} ${matchingEntries.length === 1 ? "pozo" : "pozos"}${registryQuery.trim() ? ` (de ${entries.length} en total)` : ""}.`}
          </small>
          {visibleEntries.map((entry) => (
            <div className="registry-row" key={entry.id}>
              <div>
                <strong>{entry.name}</strong>
                {(entry.titularName || entry.titularRut) && <span>Titular: {[entry.titularName, entry.titularRut].filter(Boolean).join(" · ")}</span>}
                <span>{entry.codigoObra ?? "Sin código de obra"} · {entry.casCode}</span>
              </div>
              <span>
                {entry.authorizedFlowRate !== null && entry.authorizedFlowRate !== undefined
                  ? `${entry.authorizedFlowRate} L/s`
                  : entry.provider ?? "Sin proveedor"}
              </span>
              {(canManageWells || canDeleteWells) && (
                <div className="registry-row-actions">
                  {canManageWells && (
                    <button
                      type="button"
                      className="icon-only-button"
                      title="Editar pozo"
                      aria-label={`Editar pozo ${entry.name}`}
                      disabled={status === "loading"}
                      onClick={() => {
                        setEditingWellId(entry.id);
                        onChange(entryToForm(entry));
                      }}
                    >
                      <Pencil size={16} aria-hidden="true" />
                    </button>
                  )}
                  {canDeleteWells && (
                    <button
                      type="button"
                      className="icon-only-button"
                      title="Eliminar pozo"
                      aria-label={`Eliminar pozo ${entry.name}`}
                      disabled={status === "loading"}
                      onClick={() => void handleWellDelete(entry)}
                    >
                      <Trash2 size={16} aria-hidden="true" />
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
          {matchingEntries.length > visibleEntries.length && (
            <button type="button" className="registry-more" onClick={() => setRegistryLimit((limit) => limit + REGISTRY_PAGE_SIZE)}>
              Mostrar {Math.min(REGISTRY_PAGE_SIZE, matchingEntries.length - visibleEntries.length)} más
            </button>
          )}
        </div>
      )}
    </>
  );
}

function OptionalGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="registry-optional-category">
      <summary>{title}</summary>
      <div className="registry-category-fields">{children}</div>
    </details>
  );
}

function WaterRightsEditor({
  form,
  onChange,
}: {
  form: WellRegistryFormState;
  onChange: (next: Partial<WellRegistryFormState>) => void;
}) {
  return (
    <div className="registry-repeatable-fields">
      {form.waterRights.map((right, index) => (
        <div className="water-right-card" key={index}>
          <div className="water-right-card-heading">
            <strong>Derecho {index + 1}</strong>
            <button
              type="button"
              className="icon-only-button"
              title={`Quitar derecho ${index + 1}`}
              aria-label={`Quitar derecho ${index + 1}`}
              disabled={form.waterRights.length === 1}
              onClick={() =>
                onChange({
                  waterRights: form.waterRights.filter((_, itemIndex) => itemIndex !== index),
                })
              }
            >
              <Trash2 size={16} aria-hidden="true" />
            </button>
          </div>
          <div className="water-right-fields">
            {(["fojas", "numero", "anio", "cbr"] as const).map((field) => (
              <label key={field}>
                <span>{waterRightLabel[field]}</span>
                <input
                  type={field === "anio" ? "number" : "text"}
                  step={field === "anio" ? "1" : undefined}
                  value={right[field]}
                  onChange={(event) => {
                    const waterRights = [...form.waterRights];
                    waterRights[index] = { ...right, [field]: event.target.value };
                    onChange({ waterRights });
                  }}
                />
              </label>
            ))}
            <label>
              <span>Caudal autorizado (L/s) *</span>
              <input
                type="number"
                min="0"
                step="0.01"
                required
                value={right.authorizedFlowRate}
                onChange={(event) => {
                  const waterRights = [...form.waterRights];
                  waterRights[index] = { ...right, authorizedFlowRate: event.target.value };
                  onChange({ waterRights });
                }}
              />
            </label>
            <label>
              <span>Volumen anual autorizado (m³/año) *</span>
              <input
                type="number"
                min="0"
                step="0.01"
                required
                value={right.authorizedVolume}
                onChange={(event) => {
                  const waterRights = [...form.waterRights];
                  waterRights[index] = { ...right, authorizedVolume: event.target.value };
                  onChange({ waterRights });
                }}
              />
            </label>
            <label>
              <span>Nombre del titular *</span>
              <input
                type="text"
                required
                value={right.holderName}
                onChange={(event) => {
                  const waterRights = [...form.waterRights];
                  waterRights[index] = { ...right, holderName: event.target.value };
                  onChange({ waterRights });
                }}
              />
            </label>
            <label>
              <span>RUT del titular *</span>
              <input
                type="text"
                required
                value={right.holderRut}
                onChange={(event) => {
                  const waterRights = [...form.waterRights];
                  waterRights[index] = { ...right, holderRut: event.target.value };
                  onChange({ waterRights });
                }}
              />
            </label>
          </div>
        </div>
      ))}
    </div>
  );
}

function OwnerContactsEditor({
  form,
  onChange,
}: {
  form: WellRegistryFormState;
  onChange: (next: Partial<WellRegistryFormState>) => void;
}) {
  return (
    <div className="registry-repeatable-fields">
      <div className="registry-repeatable-actions">
        <button
          type="button"
          className="icon-text-button"
          onClick={() =>
            onChange({ ownerContacts: [...form.ownerContacts, emptyOwnerContact()] })
          }
        >
          <Plus size={16} aria-hidden="true" />
          Agregar contacto
        </button>
      </div>
      {form.ownerContacts.map((contact, index) => (
        <div className="water-right-row" key={index}>
          {(["representative", "rut", "phone", "email"] as const).map((field) => (
            <label key={field}>
              <span>
                {field === "representative"
                  ? "Representante"
                  : field === "phone"
                    ? "Teléfono"
                    : field === "email"
                      ? "E-mail"
                      : "RUT"}
              </span>
              <input
                type={field === "email" ? "email" : field === "phone" ? "tel" : "text"}
                value={contact[field]}
                placeholder={
                  field === "representative"
                    ? "Nombre contacto"
                    : field === "rut"
                      ? "12345678-9"
                      : field === "phone"
                        ? "+56 9 1234 5678"
                        : "titular@cas.cl"
                }
                onChange={(event) => {
                  const ownerContacts = [...form.ownerContacts];
                  ownerContacts[index] = { ...contact, [field]: event.target.value };
                  onChange({ ownerContacts });
                }}
              />
            </label>
          ))}
          <button
            type="button"
            className="icon-only-button"
            title="Quitar contacto"
            aria-label="Quitar contacto"
            disabled={form.ownerContacts.length === 1}
            onClick={() =>
              onChange({
                ownerContacts: form.ownerContacts.filter(
                  (_, itemIndex) => itemIndex !== index,
                ),
              })
            }
          >
            <Trash2 size={16} aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
}
