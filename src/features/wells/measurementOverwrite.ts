import type { IngestWellMeasurementPayload, MeasurementBatchPreview } from "../../services/wellsApi";
import type { WorkbookIssue } from "./measurementWorkbook";

/** One stored value a re-upload would replace, located by its workbook row. */
export type MeasurementOverwriteChange = { row: number; level: string; field: string; previous: string; next: string };
export type PendingMeasurementOverwrite = {
  wellId: string;
  wellName: string;
  payloads: IngestWellMeasurementPayload[];
  rowNumbers: number[];
  newCount: number;
  unchangedCount: number;
  changedCount: number;
  changes: MeasurementOverwriteChange[];
  /** Values that are valid but unusual; saving needs confirmation. */
  warnings: WorkbookIssue[];
};

const fieldLabels: Record<string, string> = {
  userRut: "RUT de quien mide", flowRate: "Caudal", waterTableDepth: "Nivel", totalizer: "Lectura Volumen",
  pressure: "Presión (bar)", ph: "pH", conductivity: "Conductividad (µS/cm)", isOperating: "En operación", observations: "Observaciones",
  qualitySampledAt: "Fecha-Hora calidad de agua",
};
const levelLabels: Record<string, string> = { dynamic: "ND", static: "NE", unknown: "Nivel desconocido" };
const display = (value: string | boolean | null) =>
  value === null ? "vacío" : typeof value === "boolean" ? (value ? "Sí" : "No")
    : /^\d+\.\d+$/.test(value) ? value.replace(".", ",")
    : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value) ? `${value.slice(8, 10)}-${value.slice(5, 7)}-${value.slice(0, 4)} ${value.slice(11, 16)}`
    : value;

/** Map the API preview (1-based payload rows) onto workbook rows and readable labels. */
export const summarizeMeasurementPreview = (preview: MeasurementBatchPreview, rowNumbers: number[]) => ({
  newCount: preview.newCount,
  unchangedCount: preview.unchangedCount,
  changedCount: preview.changedCount,
  changes: preview.items.filter((item) => item.status === "changed").flatMap((item) => item.changes.map((change) => ({
    row: rowNumbers[item.row - 1] ?? item.row,
    level: item.waterLevelCondition ? levelLabels[item.waterLevelCondition] ?? item.waterLevelCondition : "",
    field: fieldLabels[change.field] ?? change.field,
    previous: display(change.previous),
    next: display(change.new),
  }))),
});

export const measurementUploadSummary = (
  wellName: string,
  result: { insertedCount: number; skippedCount: number; updatedCount?: number },
) => [
  `Se cargaron ${result.insertedCount} mediciones en el pozo ${wellName}.`,
  result.updatedCount === 1 ? "Se actualizó 1 medición ya guardada."
    : result.updatedCount ? `Se actualizaron ${result.updatedCount} mediciones ya guardadas.` : "",
  result.skippedCount ? `${result.skippedCount} ya estaban guardadas sin cambios y no se duplicaron.` : "",
].filter(Boolean).join(" ");
