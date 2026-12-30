import { lowConductivityWarning, measurementNumberOutOfRange, normalizeMeasurementNumber } from "./measurementNumbers";
import type { IngestWellMeasurementPayload, WellRegistryEntry } from "../../services/wellsApi";
import { chileTimeZone, dateInChile, toZonedDateTimeIso } from "../../utils/date";
import { createWorkbook, downloadWorkbook, readWorkbook, writeWorkbook, type CellValue, type Workbook, type Worksheet } from "../../utils/workbook";
import type { DataValidation } from "exceljs";

const MAX_ROWS = 1000;
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_EXPANDED_BYTES = 32 * 1024 * 1024;
/** Conductivity is stored in µS/cm. Templates before CIRCA-231 asked for mS/cm and are converted on upload. */
const MAX_CONDUCTIVITY_US_CM = 100_000;
/** A water sample this far from its visit is probably a typo (often the year): ask to confirm. */
const MAX_SAMPLE_DISTANCE_DAYS = 60;
type Well = Pick<WellRegistryEntry, "id" | "name" | "codigoObra">;
type Field = "date" | "year" | "month" | "day" | "hour" | "staticLevel" | "dynamicLevel" | "flowRate" | "totalizer" | "userRut"
  | "qualityDate" | "ph" | "conductivity" | "isOperating" | "observations" | "pressure" | "waterTableDepth" | "waterLevelCondition";
export const validationNotesHeader = "Notas de validación CAS";
export type MeasurementValidationReport = { workbook: Workbook; issues: WorkbookIssue[]; total: number; filename: string; selectedWell: Well };
export type WorkbookIssue = { category: string; row?: number; column?: string; message: string };
export class MeasurementWorkbookError extends Error {
  constructor(readonly issues: WorkbookIssue[]) {
    const shown = issues.slice(0, 50);
    const groups = new Map<string, WorkbookIssue[]>();
    for (const issue of shown) groups.set(issue.category, [...(groups.get(issue.category) ?? []), issue]);
    super(`Encontramos ${issues.length} ${issues.length === 1 ? "error" : "errores"}. No se cargó ninguna medición.${issues.length > 50 ? " Mostramos los primeros 50." : ""}\n\n` +
      [...groups].map(([category, errors]) => `${category}\n${errors.map((issue) => `${issue.row ? `Fila ${issue.row}${issue.column ? `, «${issue.column}»` : ""}: ` : ""}${issue.message}`).join("\n")}`).join("\n\n"));
    this.name = "MeasurementWorkbookError";
  }
}

export const normalizeHeader = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "")
  .toLowerCase().replace(/\*/g, "").replace(/\s+/g, " ").replace(/\s*\(\s*/g, " (").replace(/\s*\)/g, ")").trim();
type Column = {
  id: Field; title: string; required: boolean; description: string; format: string; example: CellValue;
  aliases?: string[]; width?: number; numFmt?: string; validation?: DataValidation;
};
const between = (minimum: number, maximum: number | null, error: string, type: "whole" | "decimal" = "decimal"): DataValidation => ({
  type, operator: maximum === null ? "greaterThanOrEqual" : "between", formulae: maximum === null ? [minimum] : [minimum, maximum],
  allowBlank: true, showErrorMessage: true, errorTitle: "Revisa el valor", error,
});
/** Template order follows the well sheets field staff already keep (one row per visit). */
const columns: Column[] = [
  { id: "year", title: "Año", required: true, description: "Año de la visita. Escríbelo en cada fila, sin combinar celdas.", format: "Número de 4 dígitos.", example: 2026, width: 7, numFmt: "0", validation: between(1900, 2100, "Escribe el año con 4 dígitos.", "whole") },
  { id: "month", title: "Mes", required: true, description: "Mes de la visita.", format: "Número entre 1 y 12.", example: 1, width: 6, numFmt: "0", validation: between(1, 12, "Escribe un mes entre 1 y 12.", "whole") },
  { id: "day", title: "Día", required: true, description: "Día de la visita.", format: "Número entre 1 y 31.", example: 15, width: 6, numFmt: "0", validation: between(1, 31, "Escribe un día entre 1 y 31.", "whole") },
  { id: "hour", title: "Hora", required: false, description: "Hora de la medición, en hora de Chile. Si la dejas vacía, se registra a las 12:00.", format: "hh:mm", example: null, width: 8, numFmt: "hh:mm" },
  { id: "staticLevel", title: "NE (m)", required: false, description: "Nivel estático: profundidad del agua con la bomba detenida. Si llenas NE y ND, CAS guarda dos mediciones de nivel de la misma visita.", format: "Número mayor o igual a cero.", example: 12.4, aliases: ["ne", "nivel estatico", "nivel estatico (m)"], width: 9, numFmt: "0.00", validation: between(0, null, "El nivel no puede ser negativo. Si no se midió, deja la celda vacía.") },
  { id: "dynamicLevel", title: "ND (m)", required: false, description: "Nivel dinámico: profundidad del agua con la bomba funcionando.", format: "Número mayor o igual a cero.", example: 15.75, aliases: ["nd", "nivel dinamico", "nivel dinamico (m)"], width: 9, numFmt: "0.00", validation: between(0, null, "El nivel no puede ser negativo. Si no se midió, deja la celda vacía.") },
  { id: "flowRate", title: "Q (l/s)", required: false, description: "Caudal extraído, en litros por segundo. 0 significa pozo detenido; vacío, que no se midió.", format: "Número mayor o igual a cero; coma o punto decimal.", example: 3.5, aliases: ["q", "caudal", "caudal (l/s)", "flowrate"], width: 9, numFmt: "0.###############", validation: between(0, null, "El caudal no puede ser negativo.") },
  { id: "totalizer", title: "Lectura Volumen (m3)", required: false, description: "Lectura acumulada del medidor (totalizador). Si no se leyó, déjala vacía: un 0 también se interpreta como «no se leyó».", format: "Número entero mayor que cero.", example: 1250, aliases: ["lectura volumen", "totalizador", "totalizer"], width: 14, numFmt: "0", validation: between(0, 999999999999999, "Escribe la lectura del medidor como número entero.", "whole") },
  { id: "userRut", title: "Rut de quien mide", required: true, description: "Identificación de la persona que midió.", format: "Con o sin puntos y guion.", example: "12.345.678-5", aliases: ["userrut"], width: 14 },
  { id: "qualityDate", title: "Fecha-Hora calidad de agua", required: false, description: "Momento en que se tomó la muestra de pH y conductividad, si es distinto de la visita. CAS lo guarda junto a esos valores.", format: "dd-mm-aaaa hh:mm", example: null, aliases: ["fecha hora calidad de agua", "fecha y hora calidad de agua"], width: 18, numFmt: "dd-mm-yyyy hh:mm" },
  { id: "ph", title: "pH", required: false, description: "Acidez del agua.", format: "Número entre 0 y 14.", example: 7.2, width: 7, numFmt: "0.###############", validation: between(0, 14, "El pH debe estar entre 0 y 14.") },
  { id: "conductivity", title: "Conductividad (µS/cm)", required: false, description: "Conductividad eléctrica del agua, en µS/cm.", format: "Número entre 0 y 100.000, sin separador de miles. Si tu equipo mide en mS/cm, multiplica por 1.000.", example: 1250, aliases: ["conductividad", "conductivity", "conductividad (\u03bcs/cm)", "conductividad (us/cm)", "conductividad (ms/cm)"], width: 13, numFmt: "0.###############", validation: between(0, MAX_CONDUCTIVITY_US_CM, "La conductividad va en µS/cm, entre 0 y 100.000. Si tu valor está en mS/cm, multiplícalo por 1.000.") },
  { id: "isOperating", title: "En operación", required: false, description: "Indica si el pozo estaba bombeando.", format: "Sí o No.", example: "Sí", aliases: ["isoperating"], width: 11, validation: { type: "list", allowBlank: true, formulae: ['"Sí,No"'], showErrorMessage: true, errorTitle: "Revisa el valor", error: "Elige Sí o No." } },
  { id: "observations", title: "Observaciones", required: false, description: "Información adicional de terreno.", format: "Texto de hasta 1.000 caracteres.", example: "Medición de ejemplo: modifica esta fila o agrega tus mediciones debajo.", width: 55 },
  { id: "pressure", title: "Presión (bar)", required: false, description: "Lectura de presión.", format: "Número mayor o igual a cero.", example: 2.15, aliases: ["presion", "pressure"], width: 10, numFmt: "0.###############", validation: between(0, null, "La presión no puede ser negativa.") },
];
/** Columns of the first CAS template (date and level in single columns), still accepted on upload. */
const legacyColumns: Column[] = [
  { id: "date", title: "Fecha y hora", required: true, description: "", format: "", example: null },
  { id: "waterTableDepth", title: "Nivel (m)", required: false, description: "", format: "", example: null, aliases: ["nivel", "watertabledepth", "nivel freático"] },
  { id: "waterLevelCondition", title: "Tipo", required: false, description: "", format: "", example: null, aliases: ["waterlevelcondition"] },
];
const legacyTitles: Partial<Record<Field, string>> = { flowRate: "Caudal (L/s)", totalizer: "Totalizador", userRut: "RUT de quien mide", conductivity: "Conductividad", pressure: "Presión" };
const allColumns = [...columns, ...legacyColumns];
const columnAliases = new Map(allColumns.flatMap((column) =>
  [column.title, legacyTitles[column.id] ?? column.title, ...(column.aliases ?? [])].map((alias) => [normalizeHeader(alias), column.id] as const)));
const templateFields = columns.map((column) => column.id);
const legacyTemplateFields: Field[] = ["date", "userRut", "flowRate", "waterTableDepth", "waterLevelCondition", "totalizer", "pressure", "ph", "conductivity", "isOperating", "observations"];
const datePartFields: Field[] = ["year", "month", "day"];
/** A visit must record at least one of these (the API rejects empty measurements). */
const measuredFields: Field[] = ["staticLevel", "dynamicLevel", "waterTableDepth", "flowRate", "totalizer", "pressure", "ph", "conductivity", "isOperating"];
const blankTokens = new Set(["-", "--", "na", "n/a", "s/d", "sd", "sin dato", "sin datos"]);
const canonical = (value: CellValue | undefined): unknown => value instanceof Date ? value.toISOString() : value ?? null;
const rowFingerprint = (fields: readonly Field[], values: Partial<Record<Field, CellValue>>) => JSON.stringify(Object.fromEntries(
  fields.map((id) => [id, canonical(values[id])]),
));

const instructionsIntro = "Completa Mediciones. No cambies los nombres de las columnas ni agregues o borres columnas.";
const wellInstructions = (well: Well) => `Todas las mediciones se cargarán en el pozo ${well.name}.`;
const excelTime = (hours: number, minutes: number) => new Date(Date.UTC(1899, 11, 30, hours, minutes));

export const createMeasurementTemplate = async (selectedWell: Well, now = new Date()) => {
  const workbook = await createWorkbook();
  const sheet = workbook.addWorksheet("Mediciones");
  const yesterday = new Date(`${dateInChile(now)}T10:30:00Z`);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  const visit: Partial<Record<Field, CellValue>> = { year: yesterday.getUTCFullYear(), month: yesterday.getUTCMonth() + 1, day: yesterday.getUTCDate(), hour: excelTime(10, 30) };
  const example = Object.fromEntries(columns.map((field) => [field.id, visit[field.id] ?? field.example]));
  workbook.creator = "CAS";
  workbook.description = JSON.stringify({ template: "cas-mediciones", version: 2, example: rowFingerprint(templateFields, example) });
  sheet.columns = columns.map((field) => ({ key: field.id, header: field.title + (field.required ? " *" : ""), width: field.width ?? 14 }));
  sheet.addRow(example);
  sheet.getRow(1).height = 32;
  sheet.getRow(1).eachCell((cell, index) => {
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: columns[index - 1].required ? "FF0B6470" : "FFE2E8F0" } };
    cell.font = { bold: true, color: { argb: columns[index - 1].required ? "FFFFFFFF" : "FF243746" } };
    cell.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  });
  sheet.getRow(2).font = { italic: true, color: { argb: "FF64748B" } };
  sheet.getRow(2).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F5F9" } };
  const last = MAX_ROWS + 2;
  const validations = (sheet as unknown as { dataValidations: { add: (range: string, validation: DataValidation) => void } }).dataValidations;
  columns.forEach((field, index) => {
    const letter = sheet.getColumn(index + 1).letter;
    if (field.numFmt) sheet.getColumn(field.id).numFmt = field.numFmt;
    if (field.validation) validations.add(`${letter}2:${letter}${last}`, field.validation);
  });
  // Yellow: a 0 reading (CAS reads it as "not read"). Red: lower than the previous positive reading (meter change?).
  const totalizer = sheet.getColumn("totalizer").letter;
  sheet.addConditionalFormatting({ ref: `${totalizer}3:${totalizer}${last}`, rules: [{ type: "expression", priority: 1,
    formulae: [`AND(N($${totalizer}3)>0,COUNTIF($${totalizer}$2:$${totalizer}2,">0")>0,$${totalizer}3<LOOKUP(2,1/($${totalizer}$2:$${totalizer}2>0),$${totalizer}$2:$${totalizer}2))`],
    style: { fill: { type: "pattern", pattern: "solid", bgColor: { argb: "FFFFC7CE" } }, font: { color: { argb: "FF9C0006" } } } }] });
  sheet.addConditionalFormatting({ ref: `${totalizer}2:${totalizer}${last}`, rules: [{ type: "cellIs", operator: "equal", formulae: ["0"], priority: 2,
    style: { fill: { type: "pattern", pattern: "solid", bgColor: { argb: "FFFFEB9C" } } } }] });
  sheet.views = [{ state: "frozen", ySplit: 1, xSplit: 3 }];
  const instructions = workbook.addWorksheet("Instrucciones");
  instructions.columns = [{ width: 26 }, { width: 18 }, { width: 48 }, { width: 57 }, { width: 58 }];
  instructions.addRow([instructionsIntro]);
  instructions.mergeCells("A1:E1");
  instructions.addRow(["Una fila por visita. La fila gris es un ejemplo: si no la modificas, se ignora. Agrega tus mediciones debajo o reemplaza el ejemplo."]);
  instructions.mergeCells("A2:E2");
  instructions.addRow([wellInstructions(selectedWell)]);
  instructions.mergeCells("A3:E3");
  instructions.addRow(["Máximo: 1.000 mediciones y 5 MiB. Si hay errores, no se guarda ninguna medición."]);
  instructions.mergeCells("A4:E4");
  instructions.addRow([]);
  instructions.addRow(["Campo", "¿Obligatorio?", "Qué significa", "Formato o valores permitidos", "Ejemplo"]);
  instructions.getRow(6).font = { bold: true };
  for (const field of columns) instructions.addRow([field.title, field.required ? "Sí" : "No", field.description, field.format,
    field.id === "hour" ? "10:30" : field.id === "qualityDate" ? "" : example[field.id]]);
  instructions.addRow([]);
  for (const note of [
    "Celdas vacías, «-» o «NA» se interpretan como «sin dato».",
    "También puedes cargar la planilla propia del pozo: CAS busca la hoja cuya primera fila tenga estos encabezados e ignora las demás hojas y columnas, como Volumen parcial o Volumen acumulado.",
  ]) instructions.mergeCells(`A${instructions.addRow([note]).number}:E${instructions.rowCount}`);
  instructions.eachRow((row) => { row.alignment = { vertical: "top", wrapText: true }; });
  return workbook;
};
export const downloadMeasurementTemplate = async (selectedWell: Well) =>
  downloadWorkbook(await createMeasurementTemplate(selectedWell), "Planilla_mediciones.xlsx");

const scalar = (value: CellValue): string | number | boolean | Date | null => {
  if (value === null || value === undefined || typeof value !== "object" || value instanceof Date) return value ?? null;
  if ("richText" in value) return value.richText.map((part) => part.text).join("");
  // Read saved results only; never execute spreadsheet formulas or follow links.
  if ("formula" in value || "sharedFormula" in value) {
    if (value.result !== undefined) return scalar(value.result);
    throw new Error("La fórmula no tiene un resultado guardado. Abre la planilla en Excel, calcula y guarda los cambios, o pega el resultado como valor.");
  }
  if ("text" in value) return value.text;
  throw new Error("Esta celda contiene un error. Revisa el valor en Excel antes de cargarla.");
};
const preview = (value: string) => value.length > 160 ? `${value.slice(0, 160)}…` : value;
const textValue = (value: unknown) => value === null || value === undefined ? "" : String(value).trim();
export const normalizeMeasurementRut = (value: string): string | null => {
  const compact = value.replace(/[.\s-]/g, "").toUpperCase();
  return /^\d{7,8}[0-9K]$/.test(compact) ? `${compact.slice(0, -1)}-${compact.slice(-1)}` : null;
};
export const parseMeasurementDate = (value: unknown): { date: string; time: string; instant: number } | null => {
  let wall: string;
  if (value instanceof Date && Number.isFinite(value.getTime())) wall = value.toISOString().slice(0, 19);
  else if (typeof value === "number" && Number.isFinite(value) && value >= 1 && value < 2958466) {
    // Unformatted Excel serials use the standard 1900 date system (including its leap-year offset).
    if (Math.floor(value) === 60) return null;
    wall = new Date(Math.round((value - (value < 60 ? 25568 : 25569)) * 86400000)).toISOString().slice(0, 19);
  } else {
    const raw = textValue(value);
    const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(raw);
    const chile = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(raw);
    if (!iso && !chile) return null;
    const parts = iso ? [iso[1], iso[2], iso[3], iso[4], iso[5], iso[6] ?? "0"]
      : [chile![3], chile![2], chile![1], chile![4], chile![5], chile![6] ?? "0"];
    wall = `${parts[0]}-${parts[1].padStart(2, "0")}-${parts[2].padStart(2, "0")}T${parts[3].padStart(2, "0")}:${parts[4]}:${parts[5].padStart(2, "0")}`;
  }
  const parsed = new Date(wall + "Z");
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 19) !== wall) return null;
  const date = wall.slice(0, 10), time = wall.slice(11);
  const instant = Date.parse(toZonedDateTimeIso(date, time) ?? "");
  if (!Number.isFinite(instant)) return null;
  const rendered = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: chileTimeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(new Date(instant)).filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));
  if (`${rendered.year}-${rendered.month}-${rendered.day}T${rendered.hour}:${rendered.minute}:${rendered.second}` !== wall) return null;
  return { date, time, instant };
};

/** Read a time-of-day cell: Excel time, day fraction or hh:mm text. A blank hour means noon. */
export const parseMeasurementHour = (value: unknown): string | null => {
  const clock = (hours: number, minutes: number, seconds = 0) => hours < 24 && minutes < 60 && seconds < 60
    ? [hours, minutes, seconds].map((part) => String(part).padStart(2, "0")).join(":") : null;
  if (value === null || value === undefined || (typeof value === "string" && !value.trim())) return "12:00:00";
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.toISOString().slice(11, 19) : null;
  if (typeof value === "number") {
    if (!Number.isFinite(value) || value < 0 || value >= 1) return null;
    const seconds = Math.round(value * 86400);
    return clock(Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60);
  }
  const match = /^(\d{1,2})[:.](\d{2})(?::(\d{2}))?$/.exec(textValue(value));
  return match ? clock(Number(match[1]), Number(match[2]), Number(match[3] ?? 0)) : null;
};

const legacyWellHeaders = new Set(["pozo", "codigoobra", "codigo de obra"]);
const wellIdentifiers = (well: Well) => [well.name, well.codigoObra ?? ""].map(normalizeHeader).filter(Boolean);
const readHeaders = (sheet: Worksheet) => {
  const fields = new Map<Field, number>();
  const titles = new Map<Field, string>();
  const repeated = new Set<Field>();
  const legacyWellColumns: number[] = [];
  sheet.getRow(1).eachCell((cell, index) => {
    const header = normalizeHeader(cell.text);
    if (legacyWellHeaders.has(header)) legacyWellColumns.push(index);
    const field = columnAliases.get(header);
    if (field && fields.has(field)) repeated.add(field);
    else if (field) {
      fields.set(field, index);
      titles.set(field, cell.text.replace(/\s*\*\s*$/, "").trim());
    }
  });
  return { fields, titles, repeated, legacyWellColumns };
};
const looksLikeMeasurements = ({ fields }: ReturnType<typeof readHeaders>) =>
  (fields.has("date") || datePartFields.every((field) => fields.has(field))) && fields.has("userRut");
/** The CAS sheet is called Mediciones; a well's own workbook is recognised by its headers. */
export const findMeasurementSheet = (workbook: Workbook): Worksheet | undefined =>
  workbook.worksheets.find((sheet) => normalizeHeader(sheet.name) === "mediciones")
  ?? workbook.worksheets.find((sheet) => looksLikeMeasurements(readHeaders(sheet)));

export const parseMeasurementWorkbook = (workbook: Workbook, wells: readonly Well[], selectedWellId: string, now = new Date()) => {
  const selectedWell = wells.find((well) => well.id === selectedWellId);
  if (!selectedWell) throw new MeasurementWorkbookError([{ category: "Pozo", message: "Selecciona un pozo para cargar las mediciones." }]);
  const issues: WorkbookIssue[] = [];
  const warnings: WorkbookIssue[] = [];
  const sheet = findMeasurementSheet(workbook);
  if (!sheet) throw new MeasurementWorkbookError([{ category: "Planilla", message: "No encontramos la hoja de mediciones. Descarga la planilla de CAS o usa una hoja cuya primera fila tenga al menos los encabezados Año, Mes, Día y Rut de quien mide." }]);
  const { fields, titles, repeated, legacyWellColumns } = readHeaders(sheet);
  const byParts = datePartFields.some((field) => fields.has(field));
  // Name missing columns as the template the sheet follows does.
  const title = (field: Field) => titles.get(field) ?? (byParts ? undefined : legacyTitles[field]) ?? allColumns.find((column) => column.id === field)!.title;
  for (const field of repeated) issues.push({ category: "Planilla", row: 1, column: title(field), message: "Esta columna aparece más de una vez. Deja solo una." });
  if (byParts && fields.has("date")) issues.push({ category: "Planilla", row: 1, message: "Usa la columna Fecha y hora o las columnas Año, Mes y Día, no ambas." });
  const conductivityHeader = normalizeHeader(title("conductivity"));
  const conductivityInMilliSiemens = conductivityHeader.includes("(ms/cm)");
  const conductivityHasUnit = conductivityHeader.includes("s/cm");
  const required: Field[] = [...(byParts ? datePartFields : ["date" as const]), "userRut"];
  const missing = required.filter((field) => !fields.has(field));
  if (missing.length) issues.push({ category: "Planilla", message: `No reconocimos la planilla. Faltan las columnas: ${missing.map(title).join(", ")}. Descarga la planilla nuevamente y no cambies los nombres de las columnas.` });
  if (issues.length) throw new MeasurementWorkbookError(issues);
  let example: string | undefined;
  let exampleFields: readonly Field[] = templateFields;
  let exampleWell: unknown = null;
  try {
    const metadata = JSON.parse(workbook.description);
    if (metadata.template === "cas-mediciones" && [1, 2].includes(metadata.version)) {
      // A change to a legacy example's Pozo cell also makes it a real measurement.
      const fingerprint = JSON.parse(metadata.example);
      exampleWell = fingerprint.well ?? null;
      delete fingerprint.well;
      example = JSON.stringify(fingerprint);
      if (metadata.version === 1) exampleFields = legacyTemplateFields;
    }
  } catch { /* Sheets without a valid marker have no identifiable example. */ }
  const otherWellIdentifiers = new Set(wells.filter((well) => well.id !== selectedWellId).flatMap(wellIdentifiers));
  const allowedLegacyTargets = new Set(wellIdentifiers(selectedWell).filter((identifier) => !otherWellIdentifiers.has(identifier)));
  const payloads: IngestWellMeasurementPayload[] = [];
  const rowNumbers: number[] = [];
  const duplicateRows = new Map<string, number[]>();
  const dateColumn = byParts ? "day" : "date";
  const isBlank = (value: unknown) => value === null || value === undefined
    || (typeof value === "string" && (!value.trim() || blankTokens.has(normalizeHeader(value))));
  let dataRows = 0;
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const raw = Object.fromEntries([...fields].map(([id, index]) => [id, row.getCell(index).value])) as Partial<Record<Field, CellValue>>;
    // Well sheets keep a row per month with only Año, Mes and maybe a 0 reading: those are not visits.
    if (Object.entries(raw).every(([id, value]) => isBlank(value) || (byParts && (id === "year" || id === "month"
      || (id === "totalizer" && (typeof value === "number" || typeof value === "string") && normalizeMeasurementNumber(value) === "0"))))) return;
    if (example && rowFingerprint(exampleFields, raw) === example) {
      const legacyTargets = legacyWellColumns.map((index) => canonical(row.getCell(index).value)).filter((value) => value !== null);
      const sameWell = exampleWell === null
        ? legacyTargets.length === 0
        : legacyTargets.length === 1 && legacyTargets[0] === exampleWell;
      if (sameWell) return;
    }
    dataRows++;
    if (dataRows > MAX_ROWS) return;
    for (const column of legacyWellColumns) {
      const cell = row.getCell(column);
      let legacyTarget: string | null = null;
      try {
        legacyTarget = normalizeHeader(textValue(scalar(cell.value)));
      } catch { /* Unreadable values cannot verify the selected destination. */ }
      if (legacyTarget === null || (legacyTarget && !allowedLegacyTargets.has(legacyTarget))) {
        issues.push({
          category: "Pozo",
          row: rowNumber,
          column: sheet.getRow(1).getCell(column).text,
          message: "El pozo indicado en esta planilla antigua no coincide de forma inequívoca con el pozo seleccionado. Descarga una planilla nueva y copia solo las mediciones del pozo que elijas en la pantalla.",
        });
      }
    }
    const values: Partial<Record<Field, ReturnType<typeof scalar>>> = {};
    const issue = (category: string, field: Field, message: string) => issues.push({ category, row: rowNumber, column: title(field), message });
    for (const [id, value] of Object.entries(raw) as [Field, CellValue][]) {
      try {
        const parsed = scalar(value);
        values[id] = id !== "observations" && isBlank(parsed) ? null : parsed;
      } catch (error) { issue("Valores", id, (error as Error).message); }
    }
    // In well sheets a 0 reading means the meter was not read.
    if (byParts && normalizeMeasurementNumber(textValue(values.totalizer)) === "0") values.totalizer = null;
    for (const field of required) if (!textValue(values[field])) issue("Campos obligatorios", field, "Falta completar este campo, que es obligatorio.");
    if (!measuredFields.some((field) => textValue(values[field]))) {
      issues.push({ category: "Campos obligatorios", row: rowNumber, message: "La fila no tiene datos medidos. Completa al menos nivel, caudal, lectura, presión, pH, conductividad o En operación." });
    }
    let date: ReturnType<typeof parseMeasurementDate> = null;
    if (byParts) {
      const part = (field: Field, minimum: number, maximum: number) => {
        const text = textValue(values[field]);
        const number = Number(normalizeMeasurementNumber(text) ?? NaN);
        if (text && !(Number.isInteger(number) && number >= minimum && number <= maximum)) {
          issue("Fechas", field, `‘${preview(text)}’ no es válido. Escribe un número entero entre ${minimum} y ${maximum}.`);
          return null;
        }
        return text ? number : null;
      };
      const year = part("year", 1900, 2100), month = part("month", 1, 12), day = part("day", 1, 31);
      const time = parseMeasurementHour(values.hour);
      if (!time) issue("Fechas", "hour", `‘${preview(textValue(values.hour))}’ no es una hora válida. Usa hh:mm, por ejemplo 10:30, o deja la celda vacía para registrar las 12:00.`);
      if (year && month && day && time) {
        date = parseMeasurementDate(`${year}-${month}-${day} ${time}`);
        if (!date) issue("Fechas", "day", `La fecha ${day}-${month}-${year} a las ${time.slice(0, 5)} no existe en Chile. Revisa el día o el cambio de horario.`);
      }
    } else {
      date = parseMeasurementDate(typeof values.date === "number" && workbook.properties.date1904 ? values.date + 1462 : values.date);
      if (!date && textValue(values.date)) issue("Fechas", "date", `‘${preview(textValue(values.date))}’ no es una fecha válida. Usa dd-mm-aaaa hh:mm, en hora de Chile.`);
    }
    if (date && date.instant > now.getTime()) issue("Fechas", dateColumn, "La fecha es posterior a ahora. Revisa que sea correcta.");
    const rut = normalizeMeasurementRut(textValue(values.userRut));
    if (!rut && textValue(values.userRut)) issue("Identificación", "userRut", "Revisa el RUT de quien mide. Usa, por ejemplo, 12.345.678-5.");
    const numeric = (id: Field, maximum: number, inclusive = false, integer = false): string | null => {
      const rawValue = textValue(values[id]);
      if (!rawValue) return null;
      const normalized = normalizeMeasurementNumber(rawValue);
      if (normalized === null) { issue("Valores numéricos", id, `‘${preview(rawValue)}’ no es un número. Escribe solo números, por ejemplo 12,5.`); return null; }
      if ((normalized.split(".")[1]?.length ?? 0) > 16383) issue("Límites de almacenamiento", id, "El número supera el máximo de 16.383 decimales. Reduce la cantidad de decimales antes de cargarlo.");
      if (measurementNumberOutOfRange(normalized, maximum, inclusive)) issue("Rangos", id, `El valor debe ser mayor o igual a cero y ${inclusive ? "menor o igual a" : "menor que"} ${maximum}.`);
      if (integer && normalized.includes(".")) issue("Rangos", id, "Escribe un número entero, sin decimales.");
      return normalized;
    };
    const typeText = normalizeHeader(textValue(values.waterLevelCondition));
    const condition = ["estatico", "static"].includes(typeText) ? "static" : ["dinamico", "dynamic"].includes(typeText) ? "dynamic" : null;
    if (typeText && !condition) issue("Tipo de nivel", "waterLevelCondition", "Debe ser Estático o Dinámico.");
    const staticLevel = numeric("staticLevel", 1e8), dynamicLevel = numeric("dynamicLevel", 1e8), waterTableDepth = numeric("waterTableDepth", 1e8);
    if ((staticLevel !== null || dynamicLevel !== null) && (waterTableDepth !== null || condition)) {
      issue("Nivel", fields.has("staticLevel") ? "staticLevel" : "dynamicLevel", "Usa NE y ND, o Nivel con Tipo, no ambos en la misma fila.");
    }
    const enteredConductivity = numeric("conductivity", 1e10);
    const conductivity = enteredConductivity !== null && conductivityInMilliSiemens
      ? normalizeMeasurementNumber(`${enteredConductivity}e3`) : enteredConductivity;
    if (conductivity !== null && (byParts || conductivityHasUnit) && measurementNumberOutOfRange(conductivity, MAX_CONDUCTIVITY_US_CM, true)) {
      issue("Rangos", "conductivity", conductivityInMilliSiemens
        ? "La columna está en mS/cm y el valor supera 100. Si lo mediste en µS/cm, divídelo por 1.000 o descarga la planilla nueva."
        : "La conductividad va en µS/cm y el valor supera 100.000. Revisa que esté bien escrito.");
    }
    const lowConductivity = conductivity === null ? null : lowConductivityWarning(conductivity);
    if (lowConductivity) warnings.push({ category: "Rangos", row: rowNumber, column: title("conductivity"), message: lowConductivity });
    const operation = normalizeHeader(textValue(values.isOperating));
    const isOperating = ["si", "true"].includes(operation) ? true : ["no", "false"].includes(operation) ? false : null;
    if (operation && isOperating === null) issue("Operación", "isOperating", "Escribe Sí o No.");
    const observations = textValue(values.observations) || null;
    let qualitySampledAt: string | null = null;
    if (textValue(values.qualityDate)) {
      const sample = parseMeasurementDate(typeof values.qualityDate === "number" && workbook.properties.date1904 ? values.qualityDate + 1462 : values.qualityDate);
      if (!sample) issue("Fechas", "qualityDate", `‘${preview(textValue(values.qualityDate))}’ no es una fecha válida. Usa dd-mm-aaaa hh:mm, en hora de Chile.`);
      else if (sample.instant > now.getTime()) issue("Fechas", "qualityDate", "La fecha es posterior a ahora. Revisa que sea correcta.");
      else {
        qualitySampledAt = `${sample.date}T${sample.time}`;
        const days = date ? Math.round(Math.abs(sample.instant - date.instant) / 86400000) : 0;
        if (days > MAX_SAMPLE_DISTANCE_DAYS) {
          const shown = (iso: string) => iso.split("-").reverse().join("-");
          warnings.push({ category: "Fechas", row: rowNumber, column: title("qualityDate"),
            message: `La muestra de calidad (${shown(sample.date)}) está a ${days} días de la visita (${shown(date!.date)}). Revisa la fecha, especialmente el año.` });
        }
      }
    }
    if (observations && observations.length > 1000) issue("Observaciones", "observations", "Acorta el texto a un máximo de 1.000 caracteres.");
    const payload: IngestWellMeasurementPayload = {
      wellId: selectedWellId, userRut: rut ?? "", measurementDate: date?.date ?? "", measurementTime: date?.time ?? "",
      flowRate: numeric("flowRate", 1e8), totalizer: numeric("totalizer", 999999999999999, true, true),
      waterTableDepth, pressure: numeric("pressure", 1e8), ph: numeric("ph", 14, true), conductivity,
      waterLevelCondition: condition, isOperating, observations,
      ...(qualitySampledAt ? { qualitySampledAt } : {}),
      ...(staticLevel !== null || dynamicLevel !== null ? { staticWaterTableDepth: staticLevel, dynamicWaterTableDepth: dynamicLevel } : {}),
    };
    if (date) {
      const key = `${date.date}|${date.time}`;
      duplicateRows.set(key, [...(duplicateRows.get(key) ?? []), rowNumber]);
    }
    payloads.push(payload); rowNumbers.push(rowNumber);
  });
  for (const rows of duplicateRows.values()) if (rows.length > 1) for (const row of rows) issues.push({ category: "Mediciones repetidas", row, column: title(dateColumn), message: `La misma medición aparece en las filas ${rows.join(", ")}. Deja solo una.` });
  if (dataRows > MAX_ROWS) issues.push({ category: "Tamaño", message: `El archivo contiene ${dataRows} mediciones. El máximo es 1.000; divide los datos en varios archivos.` });
  if (!dataRows) issues.push({ category: "Planilla vacía", message: `No encontramos mediciones en el archivo. Ingresa tus datos en la hoja ‘${sheet.name}’, desde la segunda fila. El ejemplo sin modificar se ignora.` });
  if (issues.length) throw new MeasurementWorkbookError(issues);
  return { payloads, rowNumbers, warnings };
};

export const readMeasurementFile = async (file: File) => {
  if (!/\.xlsx$/i.test(file.name)) throw new Error("El archivo debe ser de Excel (.xlsx). Descarga la planilla y completa tus datos ahí. Si tienes un CSV, ábrelo en Excel y guárdalo como .xlsx.");
  if (file.size > MAX_BYTES) throw new Error("El archivo supera el límite de 5 MiB. Divide las mediciones en archivos más pequeños.");
  const bytes = await file.arrayBuffer();
  const view = new DataView(bytes);
  if (view.byteLength >= 8 && view.getUint32(0, false) === 0xD0CF11E0) throw new Error("El archivo tiene contraseña o usa un formato antiguo. Quita la contraseña y guárdalo como Excel (.xlsx).");
  if (view.byteLength < 22 || view.getUint32(0, true) !== 0x04034b50) throw new Error("No pudimos abrir el archivo: está vacío o dañado. Ábrelo en Excel y guarda una copia nueva como .xlsx.");
  // Bound expanded ZIP size before handing the workbook to the parser.
  let expanded = 0;
  for (let offset = 0; offset + 46 <= view.byteLength; offset++) if (view.getUint32(offset, true) === 0x02014b50) {
    expanded += view.getUint32(offset + 24, true);
    if (expanded > MAX_EXPANDED_BYTES) throw new Error("La planilla contiene demasiados datos o imágenes. Copia solo las mediciones a una planilla nueva (máximo 1.000 filas y 5 MiB).");
    offset += 45 + view.getUint16(offset + 28, true) + view.getUint16(offset + 30, true) + view.getUint16(offset + 32, true);
  }
  try { return await readWorkbook(bytes); }
  catch { throw new Error("El archivo está dañado o no pudimos leerlo. Ábrelo en Excel y guarda una copia nueva sin contraseña."); }
};


/** Clone the uploaded workbook so its cells, sheets, formats and example marker survive correction. */
export const createMeasurementValidationWorkbook = async ({ workbook, issues, total, selectedWell }: MeasurementValidationReport) => {
  if (!issues.length) throw new Error("No hay errores de validación para descargar.");
  const copy = await readWorkbook(new Uint8Array(await writeWorkbook(workbook)).buffer);
  const sheet = findMeasurementSheet(copy);
  if (!sheet) throw new Error("No encontramos la hoja de mediciones para marcar las correcciones.");
  // Update instructions from CAS templates while preserving custom sheets and measurement cells.
  const instructions = copy.getWorksheet("Instrucciones");
  if (instructions?.getCell("A1").text === instructionsIntro) {
    instructions.getCell("A3").value = wellInstructions(selectedWell);
    if (instructions.getCell("A7").text === "Pozo" &&
        instructions.getCell("D7").text === "Nombre o código de un pozo donde tienes permiso.") {
      instructions.getRow(7).eachCell((cell, index) => { if (index <= 5) cell.value = null; });
    }
  }
  const existing: number[] = [];
  sheet.getRow(1).eachCell((cell, index) => {
    if (normalizeHeader(cell.text) === normalizeHeader(validationNotesHeader)) existing.push(index);
  });
  const notesColumn = existing[0] ?? sheet.columnCount + 1;
  // Reuse our reserved column and remove stale annotations, including duplicated annotation headers.
  for (const index of existing) sheet.eachRow((row) => {
    const cell = row.getCell(index);
    cell.value = null;
    cell.note = "";
  });
  const header = sheet.getRow(1).getCell(notesColumn);
  header.value = validationNotesHeader;
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF9F1239" } };
  sheet.getColumn(notesColumn).width = 75;
  sheet.getColumn(notesColumn).alignment = { vertical: "top", wrapText: true };
  const general: string[] = [];
  const notesByRow = new Map<number, string[]>();
  for (const issue of issues) {
    const message = `${issue.category}${issue.column ? ` — ${issue.column}` : ""}: ${issue.message}`;
    if (issue.row && issue.row > 1 && issue.row <= sheet.rowCount) {
      notesByRow.set(issue.row, [...(notesByRow.get(issue.row) ?? []), message]);
    } else general.push(message);
  }
  for (const [row, notes] of notesByRow) sheet.getRow(row).getCell(notesColumn).value = notes.join("\n");
  const reportMarker = "_CAS_VALIDATION_REPORT_V1";
  const reportTitle = "Revisión de validación CAS";
  const markerAddress = (name: string) => `'${name.replace(/'/g, "''")}'!$A$1`;
  let summary = copy.worksheets.find((item) => item.getCell("A1").value === reportTitle &&
    copy.definedNames.getNames(markerAddress(item.name)).includes(reportMarker));
  const partial = total > issues.length;
  const summaryMessage = partial ? `La revisión encontró ${total} errores; esta planilla contiene ${issues.length} ${issues.length === 1 ? "detalle disponible" : "detalles disponibles"}. Vuelve a cargarla tras corregirlos para revisar los restantes.`
    : `Esta planilla contiene los ${issues.length} errores de validación encontrados.`;
  if (general.length || partial) {
    if (!summary) {
      let name = reportTitle, suffix = 2;
      while (copy.getWorksheet(name)) name = `${reportTitle} ${suffix++}`;
      summary = copy.addWorksheet(name);
      copy.definedNames.add(markerAddress(name), reportMarker);
    }
    summary.eachRow((row) => { row.values = []; });
    summary.columns = [{ width: 25 }, { width: 100 }];
    const summaryRows = [
      [reportTitle],
      ["Resultado", "No se cargó ninguna medición."],
      ["Errores disponibles", summaryMessage],
      ["Cómo corregir", `Revisa las indicaciones de esta hoja y la columna Notas de validación CAS de la hoja ${sheet.name}. Corrige los datos y vuelve a cargar la planilla.`],
      ...general.map((message) => ["Revisión de la planilla", message]),
    ];
    summaryRows.forEach((values, index) => { summary!.getRow(index + 1).values = values; });
    summary.getRow(1).font = { bold: true, size: 14 };
    summary.eachRow((row) => { row.alignment = { wrapText: true, vertical: "top" }; row.height = Math.min(409, Math.max(32, Math.ceil(row.getCell(2).text.length / 90) * 16)); });
  } else if (summary) {
    copy.definedNames.remove(markerAddress(summary.name), reportMarker);
    copy.removeWorksheet(summary.id);
    summary = undefined;
  }
  header.note = [
    wellInstructions(selectedWell),
    "Corrige las celdas indicadas y vuelve a cargar esta planilla. Esta columna no se importa ni reemplaza las Observaciones de la medición.",
    summaryMessage,
    ...(summary ? [`Revisa también la hoja ‘${summary.name}’.`] : []),
  ].join("\n\n");
  return copy;
};

export const downloadMeasurementValidationWorkbook = async (report: MeasurementValidationReport) => {
  const stem = report.filename.replace(/\.xlsx$/i, "").replace(/(?:_con_validaciones)+$/i, "");
  await downloadWorkbook(await createMeasurementValidationWorkbook(report), `${stem}_con_validaciones.xlsx`);
};
