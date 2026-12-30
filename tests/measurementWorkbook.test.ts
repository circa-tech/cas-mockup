import assert from "node:assert/strict";
import test from "node:test";
import { createMeasurementTemplate, parseMeasurementWorkbook, parseMeasurementDate, readMeasurementFile, MeasurementWorkbookError, createMeasurementValidationWorkbook, validationNotesHeader } from "../src/features/wells/measurementWorkbook";
import { writeWorkbook, readWorkbook, createWorkbook, excelDateFormat } from "../src/utils/workbook";
import { toApiMeasurement } from "../src/services/wellMeasurementApiPayload";
import { measurementUploadSummary, summarizeMeasurementPreview } from "../src/features/wells/measurementOverwrite";
import { filterRegistryEntries } from "../src/features/wells/wellRegistrySearch";
import { normalizeMeasurementNumber } from "../src/features/wells/measurementNumbers";
import { workbookUploadErrorMessage, workbookUploadIssues } from "../src/features/wells/measurementErrors";
import { ApiRequestError } from "../src/services/apiError";

const now = new Date("2026-11-07T12:00:00Z");
const wells = [{ id: "a", name: "Pozo Norte", codigoObra: "OB-1" }, { id: "b", name: "Pozo Sur", codigoObra: "OB-2" }];
const data = { date: new Date("2026-11-01T10:30:00Z"), userRut: "12345678-5", flowRate: "3,123456789123456789", totalizer: "999999999999999", waterTableDepth: 0, waterLevelCondition: "ESTÁTICO", pressure: null, ph: 7, conductivity: "9999999999,9", isOperating: "sí", observations: "Dato de terreno" };
/** The first CAS template (v1: «Fecha y hora» and «Nivel» + «Tipo»), which users may still upload. */
const legacyFields = [
  ["date", "Fecha y hora *"], ["userRut", "RUT de quien mide *"], ["flowRate", "Caudal (L/s) *"], ["waterTableDepth", "Nivel (m)"],
  ["waterLevelCondition", "Tipo"], ["totalizer", "Totalizador *"], ["pressure", "Presión"], ["ph", "pH"], ["conductivity", "Conductividad"],
  ["isOperating", "En operación"], ["observations", "Observaciones"],
] as const;
const legacyTemplate = async () => {
  const workbook = await createWorkbook();
  const sheet = workbook.addWorksheet("Mediciones");
  const example = { date: new Date("2026-11-06T10:30:00Z"), userRut: "12.345.678-5", flowRate: 3.5, waterTableDepth: 12.75, waterLevelCondition: "Dinámico", totalizer: 1250, pressure: 2.15, ph: 7.2, conductivity: 850.25, isOperating: "Sí", observations: "Medición de ejemplo: modifica esta fila o agrega tus mediciones debajo." };
  workbook.creator = "CAS";
  workbook.description = JSON.stringify({ template: "cas-mediciones", version: 1, example: JSON.stringify(Object.fromEntries(legacyFields.map(([id]) => [id, example[id] instanceof Date ? example[id].toISOString() : example[id]]))) });
  sheet.columns = legacyFields.map(([key, header]) => ({ key, header, width: 25 }));
  sheet.addRow(example);
  sheet.getColumn("date").numFmt = excelDateFormat;
  const instructions = workbook.addWorksheet("Instrucciones");
  instructions.addRow(["Completa Mediciones. No cambies los nombres de las columnas ni agregues o borres columnas."]);
  instructions.addRow(["La fila gris es un ejemplo: si no la modificas, se ignora."]);
  instructions.addRow(["Todas las mediciones se cargarán en el pozo Pozo Norte."]);
  instructions.addRow(["Máximo: 1.000 mediciones y 5 MiB. Si hay errores, no se guarda ninguna medición."]);
  instructions.addRow([]);
  instructions.addRow(["Campo", "¿Obligatorio?", "Qué significa", "Formato o valores permitidos", "Ejemplo"]);
  for (const [, header] of legacyFields) instructions.addRow([header.replace(" *", "")]);
  return workbook;
};
const prepare = async () => {
  const workbook = await legacyTemplate();
  const sheet = workbook.getWorksheet("Mediciones")!;
  sheet.getRow(3).values = data;
  return { workbook, sheet };
};
const filename = (bytes: Uint8Array, name = "mediciones.xlsx") => new File([new Uint8Array(bytes).buffer], name);

test("legacy v1 files keep working: unchanged example skipped, single level column with its type", async () => {
  const { workbook } = await prepare();
  const reopened = await readWorkbook(new Uint8Array(await writeWorkbook(workbook)).buffer);
  const result = parseMeasurementWorkbook(reopened, wells, "a", now);
  assert.equal(result.payloads.length, 1);
  assert.equal(result.rowNumbers[0], 3);
  assert.equal(result.payloads[0].flowRate, "3.123456789123456789");
  assert.equal(result.payloads[0].conductivity, "9999999999.9");
  assert.equal(result.payloads[0].waterTableDepth, "0");
  assert.equal(result.payloads[0].waterLevelCondition, "static");
  assert.equal(result.payloads[0].userRut, "12345678-5");
  assert.equal("staticWaterTableDepth" in result.payloads[0], false);
});

test("selected well owns every row and template omits Pozo; changing example makes it real", async () => {
  const { workbook, sheet } = await prepare();
  assert.equal(sheet.getCell("A1").text, "Fecha y hora *");
  sheet.getRow(2).getCell("observations").value = "Mi dato real";
  sheet.getCell("L1").value = "Pozo *";
  const result = parseMeasurementWorkbook(workbook, wells, "b", now);
  assert.equal(result.payloads.length, 2);
  assert.ok(result.payloads.every((row) => row.wellId === "b"));
  assert.equal(result.payloads[0].observations, "Mi dato real");
});

test("legacy examples are skipped and conflicting destinations are rejected before correction", async () => {
  const { workbook, sheet } = await prepare();
  const metadata = JSON.parse(workbook.description);
  metadata.example = JSON.stringify({ well: "Pozo Norte", ...JSON.parse(metadata.example) });
  workbook.description = JSON.stringify(metadata);
  sheet.getCell("L1").value = "Pozo *";
  sheet.getCell("L2").value = "Pozo Norte";
  sheet.getCell("L3").value = "OB-1";
  const instructions = workbook.getWorksheet("Instrucciones")!;
  instructions.getCell("A3").value = "Indica el nombre o código del pozo en cada fila.";
  instructions.insertRow(7, ["Pozo", "Sí", "Pozo donde se tomó la medición.", "Nombre o código de un pozo donde tienes permiso.", "Pozo Norte"]);

  const parsed = parseMeasurementWorkbook(workbook, wells, "a", now);
  assert.deepEqual(parsed.rowNumbers, [3]);
  assert.equal(parsed.payloads[0].wellId, "a");
  sheet.getCell("L2").value = "Pozo Sur";
  assert.throws(() => parseMeasurementWorkbook(workbook, wells, "a", now), /Fila 2, «Pozo \*»/);
  sheet.getCell("L2").value = "Pozo Norte";
  const issues = [{ category: "Rangos", row: 3, column: "pH", message: "Revisa el pH." }];
  const annotated = await createMeasurementValidationWorkbook({ workbook, issues, total: 1, filename: "legacy.xlsx", selectedWell: wells[1] });
  const updatedInstructions = annotated.getWorksheet("Instrucciones")!;
  assert.equal(updatedInstructions.getCell("A3").text, "Todas las mediciones se cargarán en el pozo Pozo Sur.");
  assert.equal(updatedInstructions.getCell("A7").text, "");
  assert.equal(updatedInstructions.getCell("A8").text, "Fecha y hora");
  assert.equal(annotated.getWorksheet("Mediciones")!.getCell("L3").text, "OB-1");
  assert.match(instructions.getCell("A3").text, /en cada fila/);
  assert.throws(() => parseMeasurementWorkbook(workbook, wells, "b", now), /Fila 3, «Pozo \*»:.*Descarga una planilla nueva/);
  sheet.getCell("L3").value = "Pozo Norte";
  assert.throws(() => parseMeasurementWorkbook(workbook, [...wells, { ...wells[0], id: "c" }], "a", now), /no coincide de forma inequívoca/);
});

test("headers tolerate order, accents, asterisks and whitespace; legacy titular is ignored", async () => {
  const workbook = await createMeasurementTemplate(wells[0], now);
  workbook.removeWorksheet("Mediciones");
  const sheet = workbook.addWorksheet(" MEDICIONES ");
  sheet.addRow([" totalizador* ", "CAUDAL (L/s) *", "RUT DE QUIEN MIDE*", " FECHA Y HORA *", "POZO*", "RUT del titular"]);
  sheet.addRow([123, "1,2345", "12.345.678-5", "1/11/2026 10:30", " pozo norte ", "invalid ignored"]);
  const result = parseMeasurementWorkbook(workbook, wells, "a", now);
  assert.equal(result.payloads[0].flowRate, "1.2345");
  assert.equal(result.payloads[0].measurementDate, "2026-11-01");
  assert.equal("companyRut" in result.payloads[0], false);
  assert.equal(result.payloads[0].wellId, "a");
  assert.throws(() => parseMeasurementWorkbook(workbook, wells, "", now), /Selecciona un pozo/);
});

test("all error categories and duplicates are returned together without partial payloads", async () => {
  const { workbook, sheet } = await prepare();
  sheet.addRow({ ...data, flowRate: "abc", ph: 15, waterLevelCondition: "Otra", isOperating: "quizás", observations: "x".repeat(1001) });
  sheet.addRow({ ...data, date: "31/02/2026 10:30", userRut: "invalid", totalizer: "1.2" });
  assert.throws(() => parseMeasurementWorkbook(workbook, wells, "a", now), (error: unknown) => {
    assert.ok(error instanceof MeasurementWorkbookError);
    for (const category of ["Valores numéricos", "Rangos", "Tipo de nivel", "Operación", "Observaciones", "Fechas", "Identificación", "Mediciones repetidas"]) assert.ok(error.issues.some((issue) => issue.category === category), category);
    assert.match(error.message, /No se cargó ninguna medición/);
    return true;
  });
});

test("errors are capped in display only", async () => {
  const { workbook, sheet } = await prepare();
  for (let i = 0; i < 60; i++) sheet.addRow({ ...data, date: `1/11/2026 10:${String(i).padStart(2, "0")}`, flowRate: "bad" });
  assert.throws(() => parseMeasurementWorkbook(workbook, wells, "a", now), (error: unknown) => {
    assert.ok(error instanceof MeasurementWorkbookError);
    assert.ok(error.issues.length > 50);
    assert.match(error.message, /primeros 50/);
    assert.equal((error.message.match(/Fila /g) ?? []).length, 50);
    return true;
  });
});

test("empty, excessive, password-protected, damaged and wrong-extension files have specific guidance", async () => {
  const empty = await createMeasurementTemplate(wells[0], now);
  assert.throws(() => parseMeasurementWorkbook(empty, wells, "a", now), /ejemplo sin modificar se ignora/);
  await assert.rejects(readMeasurementFile(filename(new Uint8Array(), "a.csv")), /debe ser de Excel/);
  await assert.rejects(readMeasurementFile(filename(new Uint8Array(5 * 1024 * 1024 + 1))), /5 MiB/);
  await assert.rejects(readMeasurementFile(filename(new Uint8Array([0xD0, 0xCF, 0x11, 0xE0, 0, 0, 0, 0]))), /contraseña/);
  await assert.rejects(readMeasurementFile(filename(new Uint8Array([1, 2, 3]))), /dañado/);
  const { workbook, sheet } = await prepare();
  for (let i = 0; i < 1000; i++) sheet.addRow({ ...data, date: new Date(Date.UTC(2026, 9, 1, 0, i)) });
  assert.throws(() => parseMeasurementWorkbook(workbook, wells, "a", now), /máximo es 1.000/);
});

test("date parsing rejects impossible dates and Chile's skipped DST hour; future rows fail", async () => {
  assert.equal(parseMeasurementDate("31/02/2026 10:00"), null);
  assert.equal(parseMeasurementDate("2026-09-06 00:30"), null);
  assert.equal(parseMeasurementDate("2026-07-01 10:30")?.instant, Date.parse("2026-07-01T14:30:00Z"));
  assert.equal(parseMeasurementDate("2026-11-01 10:30")?.instant, Date.parse("2026-11-01T13:30:00Z"));
  const { workbook, sheet } = await prepare();
  sheet.addRow({ ...data, date: "07/11/2026 23:00" });
  assert.throws(() => parseMeasurementWorkbook(workbook, wells, "a", now), /posterior a ahora/);
});

test("decimal normalization preserves text precision and equivalent integer forms", () => {
  assert.equal(normalizeMeasurementNumber("99999999,99999999999"), "99999999.99999999999");
  assert.equal(normalizeMeasurementNumber(1e-7), "0.0000001");
  assert.equal(normalizeMeasurementNumber("00123.000"), "123");
  assert.equal(normalizeMeasurementNumber("Infinity"), null);
});

test("server validation errors map indexes back to actual workbook rows without technical details", () => {
  const error = new ApiRequestError("internal", 422, "technical", [{ loc: ["body", "measurements", 1, "groundwaterMeasurement", "flowRate"], msg: "decimal_type" }]);
  const message = workbookUploadErrorMessage(error, [3, 8]);
  assert.match(message, /Fila 8, «Caudal \(L\/s\)»/);
  assert.doesNotMatch(message, /decimal_type|technical|API/);
});

test("business validation preserves server error totals and maps 1-based rows", () => {
  const error = new ApiRequestError("internal", 403, "technical", { errors: [{ row: 1, field: "wellId", code: "permission" }], totalErrors: 60 });
  const message = workbookUploadErrorMessage(error, [5]);
  assert.match(message, /Fila 5, «Pozo»/);
  assert.match(message, /ya no tienes permiso/i);
  assert.match(message, /60 errores/);
});


test("storage precision limits reject excessive fractional digits before submission", async () => {
  const { workbook, sheet } = await prepare();
  sheet.getRow(3).getCell("flowRate").value = "0." + "1".repeat(16384);
  assert.throws(() => parseMeasurementWorkbook(workbook, wells, "a", now), /16.383 decimales/);
  sheet.getRow(3).getCell("flowRate").value = "99999999." + "9".repeat(20);
  assert.equal(parseMeasurementWorkbook(workbook, wells, "a", now).payloads[0].flowRate, "99999999." + "9".repeat(20));
});


test("saved formula results behave as values while missing results request a correction", async () => {
  const { workbook, sheet } = await prepare();
  sheet.getRow(3).getCell("flowRate").value = { formula: "1+2", result: 3 };
  assert.equal(parseMeasurementWorkbook(workbook, wells, "a", now).payloads[0].flowRate, "3");
  sheet.getRow(3).getCell("flowRate").value = { formula: "1+2" };
  assert.throws(() => parseMeasurementWorkbook(workbook, wells, "a", now), /resultado guardado/);
});


test("validation download preserves original cells and all errors beyond the screen cap, then reimports corrected rows", async () => {
  const { workbook, sheet } = await prepare();
  workbook.addWorksheet("Datos de terreno").getCell("A1").value = "Conservar";
  sheet.getCell("M3").value = { formula: "1+2", result: 3 };
  sheet.getCell("M1").value = "Otra información";
  const invalidRows = Array.from({ length: 60 }, (_, index) => 10 + index * 2);
  invalidRows.forEach((row, index) => { sheet.getRow(row).values = { ...data, date: new Date(Date.UTC(2026, 10, 2, 10, index)), flowRate: "bad" }; });
  let issues: MeasurementWorkbookError["issues"] = [];
  try { parseMeasurementWorkbook(workbook, wells, "a", now); }
  catch (error) { assert.ok(error instanceof MeasurementWorkbookError); issues = error.issues; assert.equal((error.message.match(/Fila /g) ?? []).length, 50); }
  assert.equal(issues.length, 60);
  const annotated = await createMeasurementValidationWorkbook({ workbook, issues, total: issues.length, filename: "original.xlsx", selectedWell: wells[0] });
  const reopened = await readMeasurementFile(filename(await writeWorkbook(annotated)));
  const review = reopened.getWorksheet("Mediciones")!;
  const notesColumn = (review.getRow(1).values as unknown[]).indexOf(validationNotesHeader);
  assert.equal(notesColumn, 14);
  assert.equal(sheet.getCell("N1").value, null, "the original workbook is not mutated");
  assert.deepEqual(review.getCell("M3").value, { formula: "1+2", result: 3 });
  assert.equal(reopened.description, workbook.description);
  assert.equal(reopened.getWorksheet("Datos de terreno")!.getCell("A1").value, "Conservar");
  assert.equal(review.getCell("K3").value, "Dato de terreno");
  assert.deepEqual(review.getCell("A3").value, data.date);
  assert.equal(review.getCell("N3").value, null);
  for (const row of invalidRows) {
    assert.match(review.getRow(row).getCell(notesColumn).text, /Valores numéricos.*Caudal/);
    review.getRow(row).getCell(3).value = "3,123456789123456789";
  }
  const corrected = parseMeasurementWorkbook(reopened, wells, "a", now);
  assert.equal(corrected.payloads.length, 61);
  assert.equal(corrected.payloads.at(-1)!.observations, "Dato de terreno");
  assert.equal(corrected.payloads.at(-1)!.flowRate, "3.123456789123456789");
  assert.deepEqual(corrected.rowNumbers.slice(1), invalidRows);
  // A second rejection reuses the column and removes previous annotations on corrected rows.
  const second = await createMeasurementValidationWorkbook({ workbook: reopened, issues: [{ category: "Rangos", row: 10, column: "pH", message: "Revisa el pH." }], total: 1, filename: "original_con_validaciones.xlsx", selectedWell: wells[0] });
  const secondSheet = second.getWorksheet("Mediciones")!;
  assert.equal((secondSheet.getRow(1).values as unknown[]).filter((value) => value === validationNotesHeader).length, 1);
  assert.match(secondSheet.getCell("N10").text, /Revisa el pH/);
  assert.equal(secondSheet.getCell("N12").value, null);
});

test("validation downloads map server rows and disclose incomplete reports without manufacturing system errors", async () => {
  const { workbook, sheet } = await prepare();
  sheet.getRow(8).values = { ...data, date: new Date("2026-11-02T10:30:00Z") };
  const error = new ApiRequestError("invalid", 422, "internal", { errors: [{ row: 2, field: "ph", code: "invalid" }], totalErrors: 60 });
  const details = workbookUploadIssues(error, [3, 8]);
  const annotated = await createMeasurementValidationWorkbook({ workbook, ...details, filename: "original.xlsx", selectedWell: wells[0] });
  const reopened = await readMeasurementFile(filename(await writeWorkbook(annotated)));
  const review = reopened.getWorksheet("Mediciones")!;
  assert.equal(review.getCell("L3").value, null);
  assert.match(review.getCell("L8").text, /pH/);
  assert.match(JSON.stringify(review.getCell("L1").note), /60 errores.*1 detalle disponible/);
  assert.match(reopened.getWorksheet("Revisión de validación CAS")!.getCell("B3").text, /60 errores.*1 detalle disponible/);
  assert.equal(review.getCell("K8").value, "Dato de terreno");
  assert.deepEqual(workbookUploadIssues(new TypeError("network"), [3]), { issues: [], total: 0 });
  assert.deepEqual(workbookUploadIssues(new ApiRequestError("failed", 500, "internal", [{ row: 1, field: "ph" }]), [3]), { issues: [], total: 0 });
  await assert.rejects(createMeasurementValidationWorkbook({ workbook, issues: [], total: 0, filename: "original.xlsx", selectedWell: wells[0] }), /No hay errores/);
});

test("sheet-level validation is visible in a summary without adding measurement rows", async () => {
  const { workbook, sheet } = await prepare();
  sheet.getCell("B1").value = "RUT mal nombrado";
  let issues: MeasurementWorkbookError["issues"] = [];
  try { parseMeasurementWorkbook(workbook, wells, "a", now); }
  catch (error) { assert.ok(error instanceof MeasurementWorkbookError); issues = error.issues; }
  const annotated = await createMeasurementValidationWorkbook({ workbook, issues, total: issues.length, filename: "original.xlsx", selectedWell: wells[0] });
  const review = annotated.getWorksheet("Mediciones")!;
  assert.match(JSON.stringify(review.getCell("L1").note), /Revisión de validación CAS/);
  assert.match(annotated.getWorksheet("Revisión de validación CAS")!.getCell("B5").text, /Faltan las columnas: RUT de quien mide/);
  review.getCell("B1").value = "RUT de quien mide";
  const corrected = parseMeasurementWorkbook(annotated, wells, "a", now);
  assert.deepEqual(corrected.rowNumbers, [3]);
});


test("validation summaries reuse only their versioned sheet and remove obsolete partial warnings", async () => {
  const { workbook } = await prepare();
  workbook.addWorksheet("Revisión de validación CAS").getCell("A1").value = "Mi información original";
  const issues = [{ category: "Carga", row: 3, column: "pH", message: "Revisa el pH." }];
  const first = await createMeasurementValidationWorkbook({ workbook, issues, total: 60, filename: "a.xlsx", selectedWell: wells[0] });
  const reopened = await readMeasurementFile(filename(await writeWorkbook(first)));
  assert.equal(reopened.getWorksheet("Revisión de validación CAS")!.getCell("A1").text, "Mi información original");
  assert.match(reopened.getWorksheet("Revisión de validación CAS 2")!.getCell("B3").text, /60 errores/);
  const second = await createMeasurementValidationWorkbook({ workbook: reopened, issues, total: 70, filename: "a.xlsx", selectedWell: wells[0] });
  assert.equal(second.worksheets.filter((item) => item.name.startsWith("Revisión de validación CAS")).length, 2);
  assert.match(second.getWorksheet("Revisión de validación CAS 2")!.getCell("B3").text, /70 errores/);
  const complete = await createMeasurementValidationWorkbook({ workbook: second, issues, total: 1, filename: "a.xlsx", selectedWell: wells[0] });
  assert.equal(complete.getWorksheet("Revisión de validación CAS 2"), undefined);
  assert.equal(complete.getWorksheet("Revisión de validación CAS")!.getCell("A1").text, "Mi información original");
});


test("very long invalid values remain intact while correction notes fit in an Excel cell", async () => {
  const { workbook, sheet } = await prepare();
  const original = "x".repeat(32760);
  sheet.getRow(3).getCell("flowRate").value = original;
  sheet.getRow(3).getCell("pressure").value = original;
  let issues: MeasurementWorkbookError["issues"] = [];
  try { parseMeasurementWorkbook(workbook, wells, "a", now); }
  catch (error) { assert.ok(error instanceof MeasurementWorkbookError); issues = error.issues; }
  assert.equal(issues.length, 2);
  const annotated = await createMeasurementValidationWorkbook({ workbook, issues, total: 2, filename: "a.xlsx", selectedWell: wells[0] });
  const reopened = await readMeasurementFile(filename(await writeWorkbook(annotated)));
  const review = reopened.getWorksheet("Mediciones")!;
  assert.equal(review.getCell("C3").text, original);
  assert.equal(review.getCell("G3").text, original);
  assert.ok(review.getCell("L3").text.length < 32767);
  assert.match(review.getCell("L3").text, /Caudal/);
  assert.match(review.getCell("L3").text, /Presión/);
});

test("v2 template follows the well sheet: date parts, NE and ND, unchanged example ignored", async () => {
  const workbook = await createMeasurementTemplate(wells[0], now);
  const sheet = workbook.getWorksheet("Mediciones")!;
  assert.deepEqual((sheet.getRow(1).values as unknown[]).slice(1), ["Año *", "Mes *", "Día *", "Hora", "NE (m)", "ND (m)", "Q (l/s)", "Lectura Volumen (m3)", "Rut de quien mide *", "Fecha-Hora calidad de agua", "pH", "Conductividad (µS/cm)", "En operación", "Observaciones", "Presión (bar)"]);
  assert.match(workbook.getWorksheet("Instrucciones")!.getCell("A3").text, /pozo Pozo Norte/);
  const reopened = await readWorkbook(new Uint8Array(await writeWorkbook(workbook)).buffer);
  assert.throws(() => parseMeasurementWorkbook(reopened, wells, "a", now), /ejemplo sin modificar se ignora/);
  reopened.getWorksheet("Mediciones")!.getCell("N2").value = "Visita real";
  const [payload] = parseMeasurementWorkbook(reopened, wells, "a", now).payloads;
  assert.equal(payload.measurementDate, "2026-11-06");
  assert.equal(payload.measurementTime, "10:30:00");
  assert.equal(payload.staticWaterTableDepth, "12.4");
  assert.equal(payload.dynamicWaterTableDepth, "15.75");
  assert.equal(payload.waterTableDepth, null);
  assert.equal(payload.waterLevelCondition, null);
  assert.equal(payload.totalizer, "1250");
  assert.equal(payload.conductivity, "1250");
});

/** A well's own workbook as field staff keep it (sheet «Hoja2» among others). */
const wellWorkbook = async (rows: unknown[][]) => {
  const workbook = await createWorkbook();
  workbook.addWorksheet("Antecedentes").getCell("A1").value = "Pozo Santa Rosa";
  const level = workbook.addWorksheet("Variacion de nivel");
  level.addRow(["Año", "Fecha", "Nivel Estático(m)", "Nivel Dinámico (m)"]);
  const sheet = workbook.addWorksheet("Hoja2");
  sheet.addRow(["Año", "Mes", "Dia", "Hora", "NE(m)", "ND(m)", "Q (l/s)", "Lectura Volumen", "Volumen parcial (m3)", "Volumen acumulado (m3)", "Rut de quien mide", "Fecha-Hora calidad de agua", "pH", "Conductividad", "En Operación", "Observaciones"]);
  for (const row of rows) sheet.addRow(row);
  return { workbook, sheet };
};
const visit = (overrides: Record<number, unknown> = {}) => {
  const row: unknown[] = [2025, 9, 15, new Date(Date.UTC(1899, 11, 30, 10, 30)), 3.2, 3.97, 47.21, 3644518, { formula: "H3-H2" }, { formula: "I3" }, "11.111.111-1", new Date("2025-09-15T14:55:00Z"), 7.02, 1290, "Si", null];
  for (const [index, value] of Object.entries(overrides)) row[Number(index)] = value;
  return row;
};

test("a well's own workbook is found by its headers; month-only rows, merged years and volume columns are ignored", async () => {
  const { workbook, sheet } = await wellWorkbook([[2025, 8, null, null, null, null, null, 0], visit(), [null, 10], visit({ 1: 11, 2: 3, 3: null, 4: "-", 5: 4.1, 11: new Date("2025-11-04T09:00:00Z"), 13: "NA" })]);
  sheet.mergeCells("A2:A5");
  const reopened = await readWorkbook(new Uint8Array(await writeWorkbook(workbook)).buffer);
  const { payloads, rowNumbers } = parseMeasurementWorkbook(reopened, wells, "a", now);
  assert.deepEqual(rowNumbers, [3, 5]);
  assert.deepEqual(payloads.map((row) => [row.measurementDate, row.measurementTime]), [["2025-09-15", "10:30:00"], ["2025-11-03", "12:00:00"]]);
  assert.deepEqual([payloads[0].staticWaterTableDepth, payloads[0].dynamicWaterTableDepth], ["3.2", "3.97"]);
  assert.deepEqual([payloads[1].staticWaterTableDepth, payloads[1].dynamicWaterTableDepth], [null, "4.1"]);
  assert.equal(payloads[0].isOperating, true);
  assert.equal(payloads[0].observations, null);
  assert.equal(payloads[0].qualitySampledAt, "2025-09-15T14:55:00");
  assert.equal(payloads[1].conductivity, null);
  assert.equal(payloads[1].qualitySampledAt, "2025-11-04T09:00:00");
  assert.equal(payloads[1].observations, null, "the sample time is a field, not a note");
  assert.equal(toApiMeasurement(payloads[1]).groundwaterMeasurement.qualitySampledAt, "2025-11-04T09:00:00");
  assert.equal(payloads[0].userRut, "11111111-1");
});

test("conductivity is stored in µS/cm: older mS/cm sheets are converted, other headers are kept as typed", async () => {
  const read = async (header: string, value: unknown) => {
    const { workbook, sheet } = await wellWorkbook([visit({ 13: value })]);
    sheet.getCell("N1").value = header;
    return parseMeasurementWorkbook(workbook, wells, "a", now).payloads[0].conductivity;
  };
  assert.equal(await read("Conductividad (µS/cm)", 1877), "1877");
  assert.equal(await read("Conductividad (\u03bcS/cm)", 1877), "1877");
  assert.equal(await read("Conductividad (uS/cm)", 1877), "1877");
  assert.equal(await read("Conductividad", 1877), "1877");
  assert.equal(await read("Conductividad (mS/cm)", 1.877), "1877");
  assert.equal(await read("Conductividad (mS/cm)", "1,8775"), "1877.5");
  assert.equal(await read("Conductividad (mS/cm)", 100), "100000");
  await assert.rejects(read("Conductividad (mS/cm)", 1877), /columna está en mS\/cm/);
  await assert.rejects(read("Conductividad (µS/cm)", 100001), /supera 100\.000/);
});

test("an unusually low conductivity is a warning, after converting mS/cm", async () => {
  const { workbook, sheet } = await wellWorkbook([visit({ 13: 1.29 }), visit({ 2: 16, 13: 50 }), visit({ 2: 17, 13: null })]);
  const { payloads, warnings } = parseMeasurementWorkbook(workbook, wells, "a", now);
  assert.equal(payloads[0].conductivity, "1.29", "the value is uploaded as typed once confirmed");
  assert.deepEqual(warnings.map((warning) => [warning.row, warning.column]), [[2, "Conductividad"]]);
  assert.match(warnings[0].message, /1,29 µS\/cm, muy baja/);
  sheet.getCell("N1").value = "Conductividad (mS/cm)";
  sheet.getCell("N3").value = 0.05;
  assert.deepEqual(parseMeasurementWorkbook(workbook, wells, "a", now).warnings, []);
});

test("well workbooks: out-of-range conductivity, invalid dates and rows without data are rejected", async () => {
  const { workbook } = await wellWorkbook([
    visit({ 2: 19, 4: null, 5: null, 6: null, 7: 0, 12: null, 13: null, 14: null }),
    visit({ 2: 16, 13: 129000 }),
    visit({ 1: 2, 2: 30 }),
    visit({ 2: 17, 3: "25:00" }),
    visit({ 2: 18, 4: null, 5: null }),
  ]);
  assert.throws(() => parseMeasurementWorkbook(workbook, wells, "a", now), (error: unknown) => {
    assert.ok(error instanceof MeasurementWorkbookError);
    const text = error.issues.map((issue) => `${issue.row}|${issue.column}|${issue.message}`);
    assert.ok(text.some((line) => /^2\|undefined\|.*no tiene datos medidos/.test(line)), text.join("\n"));
    assert.ok(text.some((line) => /^3\|Conductividad\|.*µS\/cm/.test(line)), text.join("\n"));
    assert.ok(text.some((line) => /^4\|Dia\|.*no existe/.test(line)), text.join("\n"));
    assert.ok(text.some((line) => /^5\|Hora\|.*no es una hora válida/.test(line)), text.join("\n"));
    assert.equal(error.issues.length, 4, "a visit with no level is still valid");
    return true;
  });
});

test("NE/ND and Nivel/Tipo cannot be mixed, and a sheet uses one date layout", async () => {
  const { workbook, sheet } = await wellWorkbook([visit()]);
  sheet.getCell("Q1").value = "Nivel (m)";
  sheet.getCell("Q2").value = 5;
  assert.throws(() => parseMeasurementWorkbook(workbook, wells, "a", now), /NE y ND, o Nivel con Tipo/);
  sheet.getCell("Q1").value = "Fecha y hora";
  assert.throws(() => parseMeasurementWorkbook(workbook, wells, "a", now), /Fecha y hora o las columnas Año, Mes y Día/);
  const unrelated = await createWorkbook();
  unrelated.addWorksheet("Datos").addRow(["Año", "Caudal autorizado"]);
  assert.throws(() => parseMeasurementWorkbook(unrelated, wells, "a", now), /No encontramos la hoja de mediciones/);
});

test("both levels travel to the API as separate fields; legacy payloads keep their shape", () => {
  const base = { wellId: "a", userRut: "11.111.111-1", measurementDate: "2025-09-15", measurementTime: "10:30:00", flowRate: "47.21", totalizer: "3644518", waterTableDepth: null, waterLevelCondition: null, pressure: null, ph: null, conductivity: null, isOperating: true, observations: null };
  const split = toApiMeasurement({ ...base, staticWaterTableDepth: "3,2", dynamicWaterTableDepth: null }).groundwaterMeasurement;
  assert.equal(split.staticWaterTableDepth, "3.2");
  assert.equal(split.dynamicWaterTableDepth, null);
  assert.equal(split.waterTableDepth, null);
  assert.equal("staticWaterTableDepth" in toApiMeasurement(base).groundwaterMeasurement, false);
});

test("well workbooks: flow and meter reading are optional; a 0 reading is sent as «not read»", async () => {
  const { workbook } = await wellWorkbook([visit({ 6: null, 7: 0 }), visit({ 2: 16, 6: "-", 7: null })]);
  const { payloads } = parseMeasurementWorkbook(workbook, wells, "a", now);
  assert.deepEqual(payloads.map((row) => [row.flowRate, row.totalizer]), [[null, null], [null, null]]);
  assert.equal(toApiMeasurement(payloads[0]).groundwaterMeasurement.flowRate, null);
  assert.equal(toApiMeasurement(payloads[0]).groundwaterMeasurement.totalizer, null);
  assert.equal(toApiMeasurement({ ...payloads[0], flowRate: "", totalizer: " " }).groundwaterMeasurement.totalizer, null);
});

test("overwrite review maps API rows to workbook rows with readable labels and values", () => {
  const summary = summarizeMeasurementPreview({
    newCount: 1, unchangedCount: 2, changedCount: 1,
    items: [
      { row: 1, waterLevelCondition: "dynamic", status: "unchanged", changes: [] },
      { row: 2, waterLevelCondition: "dynamic", status: "changed", changes: [
        { field: "flowRate", previous: null, new: "99.9" },
        { field: "isOperating", previous: true, new: false },
        { field: "observations", previous: "v1.2", new: "Corregido." },
        { field: "qualitySampledAt", previous: null, new: "2025-09-16T14:55" },
      ] },
    ],
  }, [5, 9]);
  assert.equal(summary.changedCount, 1);
  assert.deepEqual(summary.changes.map((c) => `${c.row} ${c.level} ${c.field}: ${c.previous} → ${c.next}`), [
    "9 ND Caudal: vacío → 99,9",
    "9 ND En operación: Sí → No",
    "9 ND Observaciones: v1.2 → Corregido.",
    "9 ND Fecha-Hora calidad de agua: vacío → 16-09-2025 14:55",
  ]);
  assert.equal(measurementUploadSummary("Pozo", { insertedCount: 2, skippedCount: 0 }), "Se cargaron 2 mediciones en el pozo Pozo.");
  assert.equal(measurementUploadSummary("Pozo", { insertedCount: 0, skippedCount: 3, updatedCount: 1 }),
    "Se cargaron 0 mediciones en el pozo Pozo. Se actualizó 1 medición ya guardada. 3 ya estaban guardadas sin cambios y no se duplicaron.");
});

test("a water sample more than 60 days from its visit is a warning, not an error", async () => {
  const { workbook } = await wellWorkbook([
    visit({ 11: new Date("2024-09-16T14:55:00Z") }),
    visit({ 2: 16, 11: new Date("2025-11-16T09:00:00Z") }),
    visit({ 2: 17, 11: new Date("2025-11-15T09:00:00Z") }),
  ]);
  const { payloads, warnings } = parseMeasurementWorkbook(workbook, wells, "a", now);
  assert.equal(payloads.length, 3, "every row is still uploaded");
  assert.equal(payloads[0].qualitySampledAt, "2024-09-16T14:55:00");
  assert.deepEqual(warnings.map((warning) => [warning.row, warning.column]), [[2, "Fecha-Hora calidad de agua"], [3, "Fecha-Hora calidad de agua"]]);
  assert.match(warnings[0].message, /La muestra de calidad \(16-09-2024\) está a 364 días de la visita \(15-09-2025\)\. Revisa la fecha, especialmente el año\./);
  assert.match(warnings[1].message, /a 61 días/);
});

test("registry search ignores accents and case and matches every word across name, code, CAS and holder", () => {
  const entries = [
    { id: "1", name: "Santa Rosa 2", codigoObra: "OB-9999-111", casCode: "CAS2", casName: "Copiapó Norte", titularName: "Agrícola Ñandú", titularRut: "76.111.111-1" },
    { id: "2", name: "Santa Rosa 2", codigoObra: null, casCode: "CAS2", casName: "Copiapó Norte", titularName: null, titularRut: null },
    { id: "3", name: "Pozo Él Árbol", codigoObra: "OB-1", casCode: "CAS1", casName: "Tierra Amarilla", titularName: null, titularRut: null },
  ];
  assert.deepEqual(filterRegistryEntries(entries, "").map((e) => e.id), ["1", "2", "3"]);
  assert.deepEqual(filterRegistryEntries(entries, "  SANTA   rosa ").map((e) => e.id), ["1", "2"]);
  assert.deepEqual(filterRegistryEntries(entries, "santa sin codigo").map((e) => e.id), ["2"]);
  assert.deepEqual(filterRegistryEntries(entries, "9999-111").map((e) => e.id), ["1"]);
  assert.deepEqual(filterRegistryEntries(entries, "nandu").map((e) => e.id), ["1"]);
  assert.deepEqual(filterRegistryEntries(entries, "el arbol amarilla").map((e) => e.id), ["3"]);
  assert.deepEqual(filterRegistryEntries(entries, "copiapo cas2").map((e) => e.id), ["1", "2"]);
  assert.deepEqual(filterRegistryEntries(entries, "inexistente"), []);
});
