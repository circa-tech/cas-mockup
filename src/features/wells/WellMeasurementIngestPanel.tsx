import {
  CircleAlert,
  ClipboardPlus,
  Download,
  Upload
} from "lucide-react";
import { FormEvent, useEffect, useState } from "react";
import { Panel } from "../../components/Panel";
import { useConfirmationDialog } from "../../components/useConfirmationDialog";
import {
  downloadMeasurementTemplate,
  downloadMeasurementValidationWorkbook,
  type MeasurementValidationReport,
} from "../../features/wells/measurementWorkbook";
import {
  type WellRegistryEntry
} from "../../services/wellsApi";
import type { RemoteLoadStatus } from "../../types/remote";


import type { WellMeasurementFormState } from "./wellsView.types";
import { lowConductivityWarning } from "./measurementNumbers";
import type { PendingMeasurementOverwrite } from "./measurementOverwrite";
import { MeasurementRecorderPicker, useMeasurementRecorderDirectory } from "./MeasurementRecorderPicker";

/** Loading state of the wells where the user can record measurements. */
export type MeasurementWellsStatus = "loading" | "error" | "ready";

const suggestedWaterLevelCondition = (isOperating: string) => {
  if (isOperating === "true") return "dynamic";
  if (isOperating === "false") return "static";
  return "unknown";
};

export function WellMeasurementIngestPanel({
  authIdToken,
  authUid,
  excelMessage,
  excelStatus,
  entries,
  entriesStatus,
  onRetryEntries,
  form,
  initialUploadWellId = "",
  individualStatus,
  message,
  onChange,
  onExcelUpload,
  onValidationClear,
  validationReport,
  overwrite,
  onOverwriteConfirm,
  onSubmit,
}: {
  authIdToken: string | null;
  authUid: string | null;
  excelMessage: string | null;
  excelStatus: RemoteLoadStatus;
  entries: WellRegistryEntry[];
  entriesStatus: MeasurementWellsStatus;
  onRetryEntries: () => void;
  form: WellMeasurementFormState;
  initialUploadWellId?: string;
  individualStatus: RemoteLoadStatus;
  message: string | null;
  onChange: (next: Partial<WellMeasurementFormState>) => void;
  onValidationClear: () => void;
  validationReport: MeasurementValidationReport | null;
  overwrite: PendingMeasurementOverwrite | null;
  onOverwriteConfirm: () => Promise<boolean>;
  onExcelUpload: (file: File, uploadWellId: string) => Promise<boolean>;
  onSubmit: (event: FormEvent<HTMLFormElement>, userRut: string) => void;
}) {
  const { confirm, confirmationDialog } = useConfirmationDialog();
  const hasRegistryEntries = entries.length > 0;
  const directory = useMeasurementRecorderDirectory(authIdToken, authUid, hasRegistryEntries);
  const isMeasurementOperationLoading =
    individualStatus === "loading" || excelStatus === "loading";
  const [selectedExcelFile, setSelectedExcelFile] = useState<File | null>(null);
  const [uploadWellId, setUploadWellId] = useState(initialUploadWellId);
  const [templateError, setTemplateError] = useState<string | null>(null);
  const [downloadingValidation, setDownloadingValidation] = useState(false);
  const [validationDownloadError, setValidationDownloadError] = useState<string | null>(null);
  const selectedUploadWell = entries.find((entry) => entry.id === uploadWellId);
  useEffect(() => {
    if (uploadWellId && !selectedUploadWell) {
      setUploadWellId("");
      setSelectedExcelFile(null);
      setTemplateError(null);
      onValidationClear();
    }
  }, [uploadWellId, selectedUploadWell, onValidationClear]);
  useEffect(() => { setValidationDownloadError(null); }, [validationReport]);
  const activeOverwrite = overwrite?.wellId === selectedUploadWell?.id ? overwrite : null;
  const activeValidationReport = validationReport?.selectedWell.id === selectedUploadWell?.id ? validationReport : null;

  return (
    <div className="measurement-upload-grid">
      {confirmationDialog}
      <Panel
        title="Medición individual"
      >
        <form className="manual-entry-form measurement-entry-form" onSubmit={async (event) => {
          event.preventDefault();
          if (!directory.selectedRecorder || isMeasurementOperationLoading) return;
          const warning = lowConductivityWarning(form.conductivity);
          if (warning && !(await confirm({ title: "Revisa la conductividad", description: warning, confirmLabel: "Guardar de todos modos" }))) return;
          onSubmit(event, directory.selectedRecorder.rut);
        }}>
          <div className="well-admin-intro">
            <span className="well-admin-intro-icon" aria-hidden="true"><ClipboardPlus size={22} /></span>
            <div>
              <h4>Agregar medición</h4>
              <p>Registra los valores medidos en un pozo donde tienes permiso de carga.</p>
            </div>
          </div>
          {!hasRegistryEntries && (
            <div className="measurement-empty-notice" role="status">
              <CircleAlert aria-hidden="true" size={18} strokeWidth={2} />
              <span>
                {entriesStatus === "loading"
                  ? "Cargando los pozos donde puedes agregar mediciones…"
                  : entriesStatus === "error"
                    ? "No pudimos cargar tus pozos. Revisa tu conexión e intenta nuevamente."
                    : "No tienes pozos asignados para cargar mediciones. Pide acceso a un administrador general."}
              </span>
              {entriesStatus === "error" && (
                <button type="button" className="well-action" onClick={onRetryEntries}>Reintentar</button>
              )}
            </div>
          )}

          <label>
            <span>Pozo *</span>
            <select
              value={form.wellId}
              onChange={(event) => onChange({ wellId: event.target.value })}
              required
              disabled={!hasRegistryEntries}
            >
              <option value="">Selecciona un pozo</option>
              {entries.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name} · {entry.codigoObra ?? `${entry.casCode} (${entry.lat.toFixed(4)}, ${entry.lng.toFixed(4)})`}
                </option>
              ))}
            </select>
            <small className="field-help">Solo aparecen pozos donde tienes permiso de carga.</small>
          </label>

          <MeasurementRecorderPicker directory={directory} disabled={isMeasurementOperationLoading} />

          <div className="manual-two-col measurement-datetime-row">
            <label>
              <span>Fecha de medición *</span>
              <input
                type="date"
                value={form.measurementDate}
                onChange={(event) => onChange({ measurementDate: event.target.value })}
                required
              />
            </label>
            <label>
              <span>Hora de medición *</span>
              <input
                type="time"
                value={form.measurementTime}
                onChange={(event) => onChange({ measurementTime: event.target.value })}
                required
              />
              <small className="field-help">Hora de Chile continental.</small>
            </label>
          </div>

          <div className="manual-two-col">
            <label>
              <span>Caudal</span>
              <input
                type="number"
                min="0"
                step="any"
                value={form.flowRate}
                placeholder="1.00"
                onChange={(event) => onChange({ flowRate: event.target.value })}
              />
            </label>
            <label>
              <span>Nivel freatico</span>
              <input
                type="number"
                min="0"
                step="any"
                value={form.waterTableDepth}
                placeholder="9.85"
                onChange={(event) => onChange({ waterTableDepth: event.target.value })}
              />
            </label>
          </div>

          <div className="manual-two-col">
            <label>
              <span>Presión (bar)</span>
              <input
                type="number"
                min="0"
                step="any"
                value={form.pressure}
                onChange={(event) => onChange({ pressure: event.target.value })}
              />
            </label>
            <label>
              <span>pH</span>
              <input
                type="number"
                min="0"
                max="14"
                step="any"
                value={form.ph}
                onChange={(event) => onChange({ ph: event.target.value })}
              />
            </label>
          </div>

          <div className="manual-two-col">
            <label>
              <span>Conductividad (µS/cm)</span>
              <input
                type="number"
                min="0"
                step="any"
                value={form.conductivity}
                onChange={(event) => onChange({ conductivity: event.target.value })}
              />
            </label>
            <label>
              <span>Totalizador</span>
              <input
                type="number"
                min="0"
                step="1"
                value={form.totalizer}
                placeholder="1010"
                onChange={(event) => onChange({ totalizer: event.target.value })}
              />
            </label>
          </div>

          <div className="manual-two-col">
            <label>
              <span>Estado operacional</span>
              <select
                value={form.isOperating}
                onChange={(event) => {
                  const isOperating = event.target.value;
                  onChange({
                    isOperating,
                    ...(form.waterLevelCondition === ""
                      ? { waterLevelCondition: suggestedWaterLevelCondition(isOperating) }
                      : {}),
                  });
                }}
              >
                <option value="">Sin informar</option>
                <option value="true">Encendido</option>
                <option value="false">Apagado</option>
              </select>
            </label>
            <label>
              <span>Tipo de nivel</span>
              <select
                value={form.waterLevelCondition}
                onChange={(event) => onChange({ waterLevelCondition: event.target.value })}
              >
                <option value="">Sin informar</option>
                <option value="static">Estático</option>
                <option value="dynamic">Dinámico</option>
                <option value="unknown">Desconocido</option>
              </select>
            </label>
          </div>

          <label>
            <span>Observaciones (opcional)</span>
            <textarea
              maxLength={1000}
              value={form.observations}
              onChange={(event) => onChange({ observations: event.target.value })}
            />
            <small className="field-help">
              Por ejemplo: bomba en mantención, sensor con falla. Máximo 1.000 caracteres.
            </small>
          </label>

          {message && (
            <p
              className={`form-feedback ${individualStatus === "ready" ? "is-success" : "is-error"}`}
              role={individualStatus === "error" ? "alert" : "status"}
              aria-live={individualStatus === "error" ? "assertive" : "polite"}
            >
              {message}
            </p>
          )}
          <button
            type="submit"
            disabled={isMeasurementOperationLoading || !hasRegistryEntries || !directory.selectedRecorder}
          >
            {individualStatus === "loading"
              ? "Guardando..."
              : "Guardar medicion individual"}
          </button>
        </form>
      </Panel>

      <Panel title="Carga Excel" subtitle="Carga una o varias mediciones">
        <div className="csv-upload-box">
          <label>
            <span>Pozo para la carga</span>
            <select
              aria-label="Pozo para la carga"
              className="well-chart-select"
              value={selectedUploadWell?.id ?? ""}
              onChange={(event) => {
                setUploadWellId(event.target.value);
                setSelectedExcelFile(null);
                setTemplateError(null);
                onValidationClear();
              }}
              disabled={!hasRegistryEntries || isMeasurementOperationLoading}
              required
            >
              <option value="">Selecciona un pozo</option>
              {entries.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name} · {entry.codigoObra ?? `${entry.casCode} (${entry.lat.toFixed(4)}, ${entry.lng.toFixed(4)})`}
                </option>
              ))}
            </select>
            <small className="field-help">{selectedUploadWell
              ? `Las mediciones se cargarán en el pozo ${selectedUploadWell.name}`
              : "Selecciona un pozo para descargar la planilla o cargar mediciones."}</small>
          </label>
          <button
            type="button"
            className="csv-template-action"
            disabled={!selectedUploadWell || isMeasurementOperationLoading}
            onClick={async () => {
              if (!selectedUploadWell) return;
              setTemplateError(null);
              try { await downloadMeasurementTemplate(selectedUploadWell); }
              catch { setTemplateError("No pudimos preparar la planilla. Intenta nuevamente."); }
            }}
          >
            <Download size={16} />
            Descargar planilla
          </button>
          <input
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            aria-label="Planilla Excel de mediciones"
            type="file"
            disabled={isMeasurementOperationLoading || !selectedUploadWell}
            onChange={(event) => {
              const file = event.target.files?.[0];
              setSelectedExcelFile(file ?? null);
              onValidationClear();
              event.currentTarget.value = "";
            }}
          />
          {selectedExcelFile && (
            <span className="csv-selected-file">{selectedExcelFile.name}</span>
          )}
          <button
            type="button"
            className="csv-upload-action"
            disabled={isMeasurementOperationLoading || !selectedUploadWell || !selectedExcelFile}
            onClick={async () => {
              if (!selectedUploadWell || !selectedExcelFile) {
                return;
              }
              const uploaded = await onExcelUpload(selectedExcelFile, selectedUploadWell.id);
              if (uploaded) {
                setSelectedExcelFile(null);
              }
            }}
          >
            <Upload size={16} />
            {excelStatus === "loading" ? "Cargando..." : "Cargar mediciones"}
          </button>
          <small>Máximo 1.000 mediciones y 5 MiB. Se guardan todas juntas solo si no hay errores. También puedes cargar la planilla propia del pozo si su primera fila tiene los encabezados Año, Mes, Día y Rut de quien mide, más las mediciones (NE, ND, Q, Lectura Volumen, etc.).</small>
          {templateError && <p role="alert">{templateError}</p>}
          {activeOverwrite && (
            <section className="measurement-overwrite" aria-label="Revisión antes de guardar">
              {activeOverwrite.warnings.length > 0 && (
                <>
                  <strong>Revisa {activeOverwrite.warnings.length === 1 ? "este dato" : `estos ${activeOverwrite.warnings.length} datos`} antes de guardar.</strong>
                  <ul aria-label="Avisos">
                    {activeOverwrite.warnings.slice(0, 50).map((warning, index) => (
                      <li key={`${warning.row}-${index}`}>Fila {warning.row}{warning.column ? `, «${warning.column}»` : ""}: {warning.message}</li>
                    ))}
                  </ul>
                </>
              )}
              {activeOverwrite.changedCount > 0 && <strong>Esta planilla cambia {activeOverwrite.changedCount === 1 ? "1 medición ya guardada" : `${activeOverwrite.changedCount} mediciones ya guardadas`}.</strong>}
              <small>
                {activeOverwrite.newCount} nuevas · {activeOverwrite.unchangedCount} sin cambios · {activeOverwrite.changedCount} con cambios.
                Las celdas vacías conservan el valor guardado. CAS registra los valores reemplazados.
              </small>
              {activeOverwrite.changes.length > 0 && <ul aria-label="Cambios">
                {activeOverwrite.changes.slice(0, 50).map((change, index) => (
                  <li key={`${change.row}-${change.level}-${change.field}-${index}`}>
                    Fila {change.row}{change.level ? ` (${change.level})` : ""}, {change.field}: {change.previous} → {change.next}
                  </li>
                ))}
              </ul>}
              {activeOverwrite.changes.length > 50 && <small>Y {activeOverwrite.changes.length - 50} cambios más.</small>}
              <div className="measurement-overwrite-actions">
                <button type="button" className="csv-upload-action" disabled={isMeasurementOperationLoading}
                  onClick={async () => { if (await onOverwriteConfirm()) setSelectedExcelFile(null); }}>
                  <Upload size={16} />
                  {excelStatus === "loading" ? "Guardando..." : activeOverwrite.changedCount > 0 ? "Confirmar y guardar cambios" : "Guardar de todos modos"}
                </button>
                <button type="button" className="csv-template-action" disabled={isMeasurementOperationLoading} onClick={onValidationClear}>
                  Cancelar
                </button>
              </div>
            </section>
          )}
          {activeValidationReport && excelStatus === "error" && (
            <>
              <button type="button" className="csv-template-action" disabled={downloadingValidation || isMeasurementOperationLoading}
                onClick={async () => {
                  setDownloadingValidation(true);
                  setValidationDownloadError(null);
                  try { await downloadMeasurementValidationWorkbook(activeValidationReport); }
                  catch { setValidationDownloadError("No pudimos preparar el Excel con las correcciones. Intenta nuevamente."); }
                  finally { setDownloadingValidation(false); }
                }}>
                <Download size={16} />
                {downloadingValidation ? "Preparando Excel..." : "Descargar Excel con observaciones"}
              </button>
              <small>Corrige las celdas indicadas en «Notas de validación CAS» y vuelve a cargar el archivo. Tus observaciones originales se conservan. Si aparece la hoja «Revisión de validación CAS», revisa también sus indicaciones.
                {activeValidationReport.total > activeValidationReport.issues.length ? ` El archivo incluye ${activeValidationReport.issues.length} de ${activeValidationReport.total} errores; los restantes se revisarán al volver a cargarlo.` : ""}
              </small>
            </>
          )}
          {validationDownloadError && <p role="alert">{validationDownloadError}</p>}
          {excelMessage && (
            <p
              style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
              className={`form-feedback ${excelStatus === "ready" ? "is-success" : "is-error"}`}
              role={excelStatus === "error" ? "alert" : "status"}
              aria-live={excelStatus === "error" ? "assertive" : "polite"}
            >
              {excelMessage}
            </p>
          )}
        </div>
      </Panel>
    </div>
  );
}
