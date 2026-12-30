import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";

const noCopy = "Sin conexión. Para usar la plataforma sin internet, guarda una copia antes de salir.";
const savedBanner = /^Mostrando datos guardados el /;

const uid = "offline-alice";
const alice = { id: uid, email: "alice@example.test", name: "Alice Offline", role: "cas_user" };
const bob = { id: "offline-bob", email: "bob@example.test", name: "Bob Offline", role: "cas_user" };
const threadId = "b22f6858-e52a-4b33-91c7-8f0caf878682";
const secondThreadId = "cdf4cfed-8a0a-473b-a5e3-f109f311e510";
const token = ({ id = uid, role = "cas_user" } = {}) => {
  const now = Math.floor(Date.now() / 1000);
  return [
    { alg: "none", typ: "JWT" },
    { sub: id, user_id: id, iat: now, exp: now + 3600, auth_time: now, role, permissions: ["et:download"], firebase: { sign_in_provider: "password" } },
  ].map((part) => Buffer.from(JSON.stringify(part)).toString("base64url")).join(".") + ".signature";
};
const geometry = { type: "Polygon", coordinates: [[[-70.6, -27.4], [-70.4, -27.4], [-70.4, -27.2], [-70.6, -27.2], [-70.6, -27.4]]] };
const map = (id: number, properties: Record<string, unknown>) => ({ type: "FeatureCollection", features: [{ type: "Feature", id, properties, geometry }] });
const etSeries = [{ fecha: "2026-10-01", etr: 1.2, etmax: 2.4 }, { fecha: "2026-10-09", etr: 1.4, etmax: 2.6 }];
const thread = { id: threadId, title: "Datos de terreno", author_name: "Alice", created_at: "2026-10-09T10:00:00Z", last_activity_at: "2026-10-09T10:00:00Z", reply_count: 0, can_edit: true, can_delete: true };

const publicPath = /^(weather-stations\/snapshot|modis-snow\/.+|et-lat\/(history|std-ae|serie-et|et-cult|mapa-sectores))$/;

async function mockServices(
  context: BrowserContext,
  isOffline: () => boolean,
  failFirstSummary = false,
  missingWeather = false,
  account = () => alice,
) {
  const attempted = new Set<string>();
  await context.route("https://**/*", async (route) => {
    if (isOffline()) return route.abort("internetdisconnected");
    const url = route.request().url();
    const { id, email, name, role } = account();
    if (url.includes("identitytoolkit.googleapis.com")) {
      if (url.includes("accounts:lookup")) {
        return route.fulfill({ json: { users: [{ localId: id, email, displayName: name, emailVerified: true, providerUserInfo: [{ providerId: "password", email, federatedId: email }] }] } });
      }
      return route.fulfill({ json: { localId: id, email, displayName: name, idToken: token({ id, role }), refreshToken: "test-refresh", expiresIn: "3600", registered: true } });
    }
    if (url.includes("securetoken.googleapis.com")) {
      return route.fulfill({ json: { access_token: token({ id, role }), id_token: token({ id, role }), refresh_token: "test-refresh", expires_in: "3600", user_id: id, token_type: "Bearer", project_id: "offline-test" } });
    }
    // No test makes requests to real third-party map/video/font services.
    return route.abort();
  });
  await context.route("**/api/v1/**", async (route) => {
    if (isOffline()) return route.abort("internetdisconnected");
    const path = new URL(route.request().url()).pathname.replace("/api/v1/", "");
    expect(route.request().method()).toBe("GET");
    // Visitors only reach the public routes, and never send a credential.
    const authorization = route.request().headers().authorization;
    if (authorization === undefined) expect(path).toMatch(publicPath);
    else expect(authorization).toMatch(/^Bearer .+\.signature$/);
    if ((failFirstSummary && ["weather-stations/snapshot", "et-lat/serie-et"].includes(path) && !attempted.has(path)) || (missingWeather && path === "weather-stations/snapshot")) {
      attempted.add(path);
      return route.abort("failed");
    }
    const pageNumber = Number(new URL(route.request().url()).searchParams.get("page") ?? 1);
    let data: unknown;
    if (path === "weather-stations/snapshot") data = { generatedAt: "2026-10-09", stations: [{ id: "station-1", name: "Estación guardada", lat: -27.3, lng: -70.5, lastUpdate: "2026-10-09T12:00:00Z", temperatureValue: 23, measurements: [{ measurementName: "Air Temperature", portNumber: 1, recordedAt: "2026-10-09T12:00:00Z", sensorName: "ATMOS 41", unit: "°C", value: 23 }] }] };
    else if (path === "wells/groundwater-measurements") data = [{ wellId: "well-1", name: "Pozo guardado", lat: -27.3, lng: -70.5, groundwaterMeasurement: { measurementDate: "2026-10-09", measurementTime: "12:00:00", waterTableDepth: 22, flowRate: 3, source: "manual" } }];
    else if (path === "wells/admin/me") data = { canViewWells: true, canAddMeasurements: true, canManageCas: false, canCreateWells: true };
    else if (path.startsWith("wells/registry")) data = [];
    else if (path === "wells/writable" || path === "wells/measurement-recorders") data = [];
    else if (path === "et-lat/std-ae") data = { fecha: "2026-10-09", etr: 1.4, etmax: 2.6 };
    else if (["et-lat/serie-et", "et-lat/et-poly"].includes(path)) data = etSeries;
    else if (path === "et-lat/et-cult") data = [{ cultivo: "Parronales", etr: 1.4, etmax: 2.6 }];
    else if (path === "et-lat/mapa-sectores") data = map(19, { sector_id: 19, nombre: "Sector guardado" });
    else if (path === "et-lat/mapa-cult") data = map(855, { uso_id: 855, cultivo: "Parronales", fecha: "2026-10-09", etr: 14, etmax: 26 });
    else if (path === "et-lat/mapa-cuadrantes") data = map(273, { id: 273 });
    else if (path === "et-lat/kc-poly") data = [{ fecha: "2026-10-09", kc: .6 }];
    else if (path === "et-lat/lai-poly") data = [{ fecha: "2026-10-09", lai: 2.1 }];
    else if (path === "et-lat/data-cuad") data = { anos: [2026], meses: [10], dias: [9] };

    else if (["et-lat/history", "modis-snow/history"].includes(path)) {
      const params = new URL(route.request().url()).searchParams;
      const snow = path.startsWith("modis-snow");
      const monthly = !snow && params.get("start_date") === "2021-01-01" &&
        (params.get("end_date") ?? "") > "2022-01-01";
      const values = snow ? { coverage: 42 } : { etr: 1.2, etmax: 2.4 };
      data = { series_id: snow ? `snow_${params.get("area")}` : "et_all", start_date: params.get("start_date"), end_date: params.get("end_date"),
        available_from: "2021-01-01", available_to: "2026-10-09", generated_at: "2026-10-09T12:00:00Z", version: "history-test-v1", resolution: monthly ? "monthly" : "native",
        points: (snow ? ["2024-04-01", "2024-05-09", "2025-04-01", "2025-05-09", "2026-05-09"] : monthly
          ? ["2021-01-01", "2021-02-01", "2021-03-01"] : ["2026-10-01", "2026-10-09"]).map((fecha) => ({ fecha, values, minimum: values, maximum: values, count: snow ? { coverage: 20 } : { etr: 20, etmax: 20 } })) };
    }
    else if (path === "modis-snow/coverage-series") data = Object.fromEntries(["ae", "jorquera", "pulido", "manflas"].map((basin) => [basin, [{ fecha: "2026-10-09", esteano: 12, anopar: 10 }]]));
    else if (path === "modis-snow/basins-geojson") data = map(1, { name: "ae" });
    else if (path === "modis-snow/latest-image") {
      return route.fulfill({ contentType: "image/png", headers: { "X-Image-Date": "2026-10-09", "X-Image-CRS": "EPSG:4326", "X-Image-Bounds": '{"south":-28,"north":-27,"west":-71,"east":-69}' }, body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWoUAAAAASUVORK5CYII=", "base64") });
    } else if (path === "forum/threads") data = { items: pageNumber === 1 ? [thread] : [{ ...thread, id: secondThreadId, title: "Otro tema guardado" }], page: pageNumber, page_size: 20, total: 21 };
    else if (path === `forum/threads/${secondThreadId}`) data = { ...thread, id: secondThreadId, title: "Otro tema guardado" };
    else if (path === `forum/threads/${secondThreadId}/posts`) data = { items: [], page: 1, page_size: 20, total: 0 };
    else if (path === `forum/threads/${threadId}`) data = thread;
    else if (path === `forum/threads/${threadId}/posts`) data = { items: [{ id: `post-${pageNumber}`, thread_id: threadId, author_name: "Alice", body: pageNumber === 1 ? "Medición guardada del terreno" : "Respuesta guardada de la segunda página", is_initial: pageNumber === 1, created_at: "2026-10-09T12:00:00Z", updated_at: null, deleted_at: null, quote: null, likes: 0, dislikes: 0, my_reaction: null, can_edit: false, can_delete: false }], page: pageNumber, page_size: 20, total: 21 };
    else throw new Error(`Unexpected request: ${path}`);
    return route.fulfill({ json: data });
  });
}

async function openCopyMenu(page: Page) {
  await page.locator(".auth-user-menu summary").click();
  await page.getByRole("button", { name: "Datos sin conexión" }).click();
}

async function saveCopy(page: Page) {
  await openCopyMenu(page);
  await page.getByRole("button", { name: "Guardar copia ahora" }).click();
  await expect(page.getByText("Datos principales disponibles sin conexión", { exact: true })).toBeVisible({ timeout: 30_000 });
  await page.locator(".auth-user-menu summary").click();
}

async function signIn(page: Page, prepareCopy = true, account = alice) {
  await page.goto("./");
  await page.getByRole("button", { name: "Iniciar sesión", exact: true }).click();
  await page.getByLabel("Correo electrónico").fill(account.email);
  await page.getByLabel("Contraseña", { exact: true }).fill("offline-test-password");
  await page.getByRole("button", { name: "Ingresar", exact: true }).click();
  await expect(page.locator(".auth-user-menu summary")).toContainText(account.name);
  if (prepareCopy) await saveCopy(page);
}

/** Returns to the well selection, if needed, and opens a well's record. */
async function openWell(page: Page, name: string) {
  const toRecord = page.getByRole("link", { name: "Volver a la ficha", exact: true });
  if (await toRecord.count()) {
    await toRecord.click();
    await expect(toRecord).toHaveCount(0);
  }
  const toSelection = page.getByRole("link", { name: "Todos los pozos", exact: true });
  if (await toSelection.count()) await toSelection.click();
  await page.locator("button.well-list-row")
    .filter({ has: page.locator("strong", { hasText: new RegExp(`^${name}$`) }) })
    .click();
  await expect(page.getByRole("heading", { level: 2, name, exact: true })).toBeVisible();
}

test("a general admin adds measurements to a well without an assignment", async ({ page, context }) => {
  const admin = { ...alice, role: "general_admin" };
  await mockServices(context, () => false, false, false, () => admin);
  await context.route("**/api/v1/wells/admin/me", (route) => route.fulfill({ json: { canViewWells: true, canAddMeasurements: true, canCreateWells: true, canManageWells: true, canManageCas: true } }));
  await context.route("**/api/v1/wells/registry", (route) => route.fulfill({ json: [
    { id: "well-new", name: "1-E", lat: -27.5, lng: -70.2, codigoObra: "OB-0302-538", casCode: "CAS", active: true, waterRights: [], ownerContacts: [] },
  ] }));
  await context.route("**/api/v1/wells/groundwater-measurements/history?**", (route) => route.fulfill({ status: 404, json: { detail: "Well history not found" } }));
  let writable: "error" | "none" | "all" = "error";
  await context.route("**/api/v1/wells/registry/writable", (route) => writable === "error"
    ? route.fulfill({ status: 500, json: { detail: "error" } })
    : route.fulfill({ json: writable === "all" ? ["well-new"] : [] }));
  await signIn(page, false, admin);
  await page.getByRole("button", { name: "Pozos", exact: true }).click();

  const add = page.getByRole("button", { name: "Agregar medición", exact: true });
  const unassigned = page.getByText(/No tienes pozos asignados/);
  await add.click();
  // A failed or pending request is never reported as "no assigned wells".
  await expect(page.getByText(/No pudimos cargar tus pozos/)).toBeVisible({ timeout: 15_000 });
  await expect(unassigned).toHaveCount(0);
  writable = "none";
  await page.getByRole("button", { name: "Reintentar", exact: true }).click();
  await expect(unassigned).toBeVisible();

  // Opening the screen again asks for current permissions instead of using the cached ones.
  await page.getByRole("link", { name: "Todos los pozos", exact: true }).click();
  writable = "all";
  await add.click();
  await expect(page.getByLabel("Pozo para la carga").locator("option", { hasText: "1-E" })).toHaveCount(1);
  await expect(unassigned).toHaveCount(0);

  await page.getByRole("link", { name: "Todos los pozos", exact: true }).click();
  await openWell(page, "1-E");
  await add.click();
  await expect(page.getByLabel("Pozo para la carga")).toHaveValue("well-new");
  await expect(page.locator(".measurement-entry-form select").first()).toHaveValue("well-new");
});

test("well selection searches, filters, and links each record by URL", async ({ page, context }) => {
  await mockServices(context, () => false);
  await context.route("**/api/v1/wells/admin/me", (route) => route.fulfill({ json: { canViewWells: true, canAddMeasurements: true, canCreateWells: true, canManageWells: true, canManageCas: false } }));
  const names = ["Los Loros", "Toledo", "El Bodegón"];
  await context.route("**/api/v1/wells/groundwater-measurements", (route) => route.fulfill({ json:
    names.map((name, index) => ({ wellId: `well-${index + 1}`, name, lat: -27.3 - index / 10, lng: -70.5,
      groundwaterMeasurement: { measurementDate: "2026-10-09", measurementTime: "12:00:00", waterTableDepth: 22, source: "manual" } })),
  }));
  const registry = names.map((name, index) => ({ id: `well-${index + 1}`, name, codigoObra: `OB-${index + 1}`, casId: index === 2 ? "cas-2" : "cas-1", casCode: "CAS", casName: index === 2 ? "Comunidad de Aguas Subterráneas Sector 4 Mal Paso-Copiapó" : "Comunidad de Aguas Subterráneas Sector 2 Embalse Lautaro - La Puerta",
    lat: -27.3 - index / 10, lng: -70.5, active: true, titularName: index === 0 ? "Agrícola Ejemplo" : null, shacSubsector: index === 2 ? null : `Subsector ${index + 3}`, pumpDepth: index === 0 ? 68 : null }));
  await context.route("**/api/v1/wells/registry/mine", (route) => route.fulfill({ json: registry }));
  await context.route("**/api/v1/wells/registry/writable", (route) => route.fulfill({ json: ["well-1"] }));
  await context.route("**/api/v1/wells/cas/mine", (route) => route.fulfill({ json: [{ id: "cas-1", code: "CAS", name: "CAS", active: true }] }));
  await context.route("**/api/v1/wells/groundwater-measurements/history?**", (route) => route.fulfill({ json: { well_id: "well-1", resolution: "native", points: [
    { measurement_id: "t", measurement_date: "2026-10-09", measured_at: "2026-10-09T12:00:00-03:00", source: "manual", values: { totalizer: 1284560 } },
  ] } }));
  await signIn(page, false);
  await page.getByRole("button", { name: "Pozos", exact: true }).click();

  const rows = page.locator("button.well-list-row");
  const count = page.locator(".well-result-count");
  const markers = page.locator(".well-selection-map .leaflet-marker-icon");
  await expect(rows).toHaveCount(3);
  await expect(count).toHaveText("3 de 3 pozos");
  await expect(markers).toHaveCount(3);
  await expect(page.locator(".well-list-group h4")).toHaveText(["Subsector 3 · 1 pozo", "Subsector 4 · 1 pozo", "Sin subsector · 1 pozo"]);
  await expect(page.locator(".stat-grid")).toHaveCount(0);
  await page.screenshot({ path: "test-results/well-selection.png", fullPage: true, animations: "disabled" });
  await page.getByPlaceholder("Buscar por nombre, titular o código de obra").fill("agricola");
  await expect(rows).toHaveCount(1);
  await expect(markers).toHaveCount(1);
  await page.getByPlaceholder("Buscar por nombre, titular o código de obra").fill("");
  await page.getByRole("button", { name: "Subsector 4", exact: true }).click();
  await page.getByRole("button", { name: "Sin subsector", exact: true }).click();
  await expect(count).toHaveText("2 de 3 pozos");
  await expect(markers).toHaveCount(2);
  await page.getByRole("button", { name: "Limpiar", exact: true }).click();
  await expect(count).toHaveText("3 de 3 pozos");
  const casFilter = page.getByRole("group", { name: "Filtrar por CAS" });
  await casFilter.getByRole("button", { name: "CAS Sector 2 Embalse Lautaro - La Puerta", exact: true }).click();
  await expect(count).toHaveText("2 de 3 pozos");
  await expect(rows).toHaveCount(2);
  await expect(markers).toHaveCount(2);
  await page.getByRole("button", { name: "Subsector 4", exact: true }).click();
  await expect(count).toHaveText("1 de 3 pozos");
  await page.screenshot({ path: "test-results/well-cas-filter.png", fullPage: true, animations: "disabled" });
  // Only the subsectors of the chosen CAS are offered, and unavailable ones are deselected.
  const subsectorChips = page.getByRole("group", { name: "Filtrar por subsector" }).locator(".well-chip");
  await expect(subsectorChips).toHaveText(["Subsector 3", "Subsector 4"]);
  await casFilter.getByRole("button", { name: "CAS Sector 4 Mal Paso-Copiapó", exact: true }).click();
  await expect(subsectorChips).toHaveText(["Subsector 3", "Subsector 4", "Sin subsector"]);
  await casFilter.getByRole("button", { name: "CAS Sector 2 Embalse Lautaro - La Puerta", exact: true }).click();
  await expect(subsectorChips).toHaveText(["Sin subsector"]);
  await expect(count).toHaveText("1 de 3 pozos");
  await casFilter.getByRole("button", { name: "Limpiar", exact: true }).click();
  await expect(page.getByRole("button", { name: "Subsector 4", exact: true })).toHaveAttribute("aria-pressed", "false");
  await expect(count).toHaveText("3 de 3 pozos");

  await openWell(page, "Los Loros");
  expect(new URL(page.url()).hash).toBe("#pozo=well-1");
  await expect(page.getByText("Agrícola Ejemplo · Subsector 3 · último dato", { exact: false })).toBeVisible();
  await expect(page.getByLabel("Pozo seleccionado")).toHaveCount(0);
  await expect(page.getByText("Calidad de agua")).toHaveCount(0);
  await expect(page.locator(".detail-kpi").nth(3)).toContainText("1.284.560 m³");
  await page.screenshot({ path: "test-results/well-record.png", fullPage: true, animations: "disabled" });
  await page.getByRole("button", { name: "Ver todos los datos del pozo", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Datos del pozo · Los Loros" });
  await expect(dialog).toContainText(/\d+ datos sin completar/);
  await expect(dialog.locator("dd.is-missing").first()).toHaveText("Sin dato");
  await expect(dialog.locator("h3")).toHaveText(["Identificación", "Construcción", "Ubicación", "Derechos de agua", "Instrumentos", "Contacto", "Observaciones"]);
  await page.screenshot({ path: "test-results/well-data-dialog.png" });
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  await page.getByRole("button", { name: "Agregar medición", exact: true }).click();
  expect(new URL(page.url()).hash).toBe("#pozos=medicion&pozo=well-1");
  await expect(page.getByLabel("Pozo *")).toHaveValue("well-1");
  await expect(page.getByLabel("Pozo para la carga", { exact: true })).toHaveValue("well-1");
  await page.goBack();
  await expect(page.getByRole("heading", { level: 2, name: "Los Loros" })).toBeVisible();
  await page.getByRole("button", { name: "Editar pozo", exact: true }).click();
  await expect(page.getByRole("button", { name: "Guardar cambios", exact: true })).toBeVisible();
  await expect(page.getByLabel(/^Nombre \*/)).toHaveValue("Los Loros");
  await page.getByRole("link", { name: "Volver a la ficha", exact: true }).click();
  await page.goBack();
  await expect(rows).toHaveCount(3);

  await openWell(page, "Toledo");
  await expect(page.getByRole("button", { name: "Agregar medición", exact: true })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { level: 2, name: "Toledo" })).toBeVisible();
  await page.goto("./#pozo=no-existe");
  await expect(rows).toHaveCount(3);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "test-results/well-selection-mobile.png", fullPage: true, animations: "disabled" });
});

test("a user with a single well enters its record directly", async ({ page, context }) => {
  await mockServices(context, () => false);
  await context.route("**/api/v1/wells/groundwater-measurements/history?**", (route) => route.fulfill({ json: { well_id: "well-1", resolution: "native", points: [] } }));
  await signIn(page, false);
  await page.getByRole("button", { name: "Pozos", exact: true }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Pozo guardado" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Todos los pozos" })).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "test-results/well-record-mobile.png", fullPage: true });
});

test("without a login nothing about wells is offered and a well link asks to sign in", async ({ page, context }) => {
  await mockServices(context, () => false);
  await context.route("**/api/v1/wells/groundwater-measurements/history?**", (route) => route.fulfill({ json: { available_from: null, available_to: null, resolution: "native", points: [] } }));
  await page.goto("./");
  await expect(page.locator(".overview-card")).toHaveCount(3);
  await expect(page.getByRole("button", { name: "Pozos", exact: true })).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText(/pozo/i);

  await page.goto("./#pozo=well-1");
  await page.reload();
  await expect(page.getByLabel("Correo electrónico")).toBeVisible();
  await page.getByLabel("Correo electrónico").fill(alice.email);
  await page.getByLabel("Contraseña", { exact: true }).fill("offline-test-password");
  await page.getByRole("button", { name: "Ingresar", exact: true }).click();
  await expect(page.getByRole("heading", { level: 2, name: "Pozo guardado", exact: true })).toBeVisible();
  await expect(page).toHaveURL(/#pozo=well-1$/);

  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(page.locator(".overview-card")).toHaveCount(3);
  await expect(page.getByRole("button", { name: "Pozos", exact: true })).toHaveCount(0);
});

test("a visitor sees the published data and is asked to sign in for parcels and downloads", async ({ page, context }) => {
  await mockServices(context, () => false);
  await page.goto("./");
  const cards = page.locator(".overview-card");
  await expect(cards).toHaveCount(3);
  await expect(cards.nth(0)).toContainText("1,4 mm/día");
  await expect(cards.nth(1)).toContainText("% del área de la cuenca con nieve");
  await expect(cards.nth(2)).toContainText("23,0 °C");

  await page.getByRole("button", { name: "Meteo", exact: true }).click();
  await expect(page.getByRole("heading", { level: 3, name: "Estación guardada" })).toBeVisible();

  await page.getByRole("button", { name: "Nieve", exact: true }).click();
  await expect(page.locator(".snow-season-brush")).toHaveCount(4);

  await page.getByRole("button", { name: "Evapotranspiración", exact: true }).click();
  await expect(page.getByText("9 oct 2026", { exact: true })).toBeVisible();
  await expect(page.locator(".history-chart-et")).toHaveCount(2);
  for (const tab of ["Por parcela", "Descargar imágenes"]) {
    await page.getByRole("tab", { name: tab }).click();
    await expect(page.getByLabel("Correo electrónico")).toBeVisible();
    await page.getByRole("button", { name: "Seguir sin iniciar sesión" }).click();
    await page.getByRole("button", { name: "Evapotranspiración", exact: true }).click();
  }
});

test("a visitor sees an error instead of sample data when the service fails", async ({ page, context }) => {
  await mockServices(context, () => false);
  await context.route("**/api/v1/**", (route) => route.fulfill({ status: 503, json: { detail: "unavailable" } }));
  await page.goto("./");
  await expect(page.locator(".overview-card").nth(0)).toContainText("Sin datos de evapotranspiración", { timeout: 15_000 });
  await page.getByRole("button", { name: "Meteo", exact: true }).click();
  await expect(page.getByText("No pudimos cargar las estaciones.")).toBeVisible();
});

test("leaving the login opened by a well link returns to the summary", async ({ page, context }) => {
  await mockServices(context, () => false);
  await page.goto("./#pozo=well-1");
  await expect(page.getByLabel("Correo electrónico")).toBeVisible();
  await page.getByRole("button", { name: "Seguir sin iniciar sesión" }).click();
  await expect(page.locator(".overview-card")).toHaveCount(3);
  await expect(page).not.toHaveURL(/pozo/);
});

test("a user without wells does not see the wells view, not even from a link", async ({ page, context }) => {
  await mockServices(context, () => false);
  await context.route("**/api/v1/wells/groundwater-measurements", (route) => route.fulfill({ json: [] }));
  await context.route("**/api/v1/wells/admin/me", (route) => route.fulfill({ json: { canViewWells: false } }));
  const capabilities = page.waitForResponse("**/api/v1/wells/admin/me");
  await signIn(page, false);
  await capabilities;
  await expect(page.locator(".overview-card")).toHaveCount(3);
  await expect(page.locator(".overview-card").last()).toContainText("23,0 °C");
  await expect(page.getByRole("button", { name: "Pozos", exact: true })).toHaveCount(0);
  await page.evaluate(() => { window.location.hash = "#pozo=well-1"; });
  await expect(page).not.toHaveURL(/pozo/);
  await expect(page.locator(".overview-card")).toHaveCount(3);
});

test("well chart keeps its secondary selection and labels both axes", async ({ page, context }) => {
  await mockServices(context, () => false);
  await context.route("**/api/v1/wells/groundwater-measurements", (route) => route.fulfill({ json:
    [1, 2].map((id) => ({ wellId: `well-${id}`, name: `Pozo ${id}`, lat: -27.3, lng: -70.5,
      groundwaterMeasurement: { measurementDate: "2026-10-09", measurementTime: "12:00:00",
        waterTableDepth: 22, flowRate: id === 1 ? 3 : null, source: "api" } })),
  }));
  await context.route("**/api/v1/wells/groundwater-measurements/history?**", (route) => {
    const wellId = new URL(route.request().url()).searchParams.get("wellId");
    return route.fulfill({ json: { well_id: wellId, resolution: "native", points:
      [8, 9].map((day) => ({ measurement_id: String(day), measurement_date: `2026-10-0${day}`,
        measured_at: `2026-10-0${day}T12:00:00-03:00`, source: "api", water_level_condition: "dynamic",
        values: { water_table_depth: 22 + day, flow_rate: wellId === "well-1" ? day : null, ph: 7 } })),
    } });
  });
  await signIn(page, false);
  await page.getByRole("button", { name: "Pozos", exact: true }).click();
  await openWell(page, "Pozo 1");
  const secondary = page.locator("fieldset").filter({ has: page.locator("legend", { hasText: "Variable del eje secundario" }) }).locator("select");
  await expect(secondary).toHaveValue("");
  await secondary.selectOption("flowRate");
  await page.locator("select").filter({ has: page.locator('option[value="all"]') }).selectOption("all");
  await expect(page.locator(".recharts-wrapper").getByText("Caudal (L/s)")).toBeVisible();
  await expect(page.locator(".recharts-wrapper").getByText("Nivel freático (m)")).toBeVisible();
  await secondary.selectOption("ph");
  await openWell(page, "Pozo 2");
  await expect(secondary).toHaveValue("ph");
  await expect(page.locator(".recharts-wrapper").getByText("pH", { exact: true })).toBeVisible();
  await secondary.selectOption("flowRate");
  await expect(page.getByText("Sin datos de caudal en el período", { exact: true })).toBeVisible();
  await secondary.selectOption("");
  await expect(page.locator(".recharts-wrapper").getByText("Caudal (L/s)")).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await openWell(page, "Pozo 1");
  await secondary.selectOption("flowRate");
  await expect(page.locator(".recharts-wrapper").getByText("Caudal (L/s)")).toBeVisible();
  await page.screenshot({ path: "test-results/well-chart-mobile.png", fullPage: true });
});

test("well chart plots any variable alone or paired, keeping level conditions", async ({ page, context }) => {
  await mockServices(context, () => false);
  await context.route("**/api/v1/wells/groundwater-measurements/history?**", (route) => route.fulfill({ json: {
    well_id: "well-1", resolution: "native", points: [8, 9].map((day) => ({ measurement_id: String(day),
      measurement_date: `2026-10-0${day}`, measured_at: `2026-10-0${day}T12:00:00-03:00`, source: "api",
      water_level_condition: day === 8 ? "static" : "dynamic",
      values: { water_table_depth: 22 + day, flow_rate: day, ph: 7 + day / 10 } })),
  } }));
  await signIn(page, false);
  await page.getByRole("button", { name: "Pozos", exact: true }).click();
  await page.locator("select").filter({ has: page.locator('option[value="all"]') }).selectOption("all");
  const field = (legend: string) => page.locator("fieldset").filter({ has: page.locator("legend", { hasText: legend }) });
  const primary = field("Variable del eje principal").locator("select");
  const secondary = field("Variable del eje secundario").locator("select");
  const chart = page.locator(".recharts-wrapper");
  await expect(primary).toHaveValue("waterTableDepth");
  await expect(secondary).toHaveValue("");
  await expect(page.getByText("Series de tiempo · Pozo guardado")).toBeVisible();
  await expect(field("Condiciones del nivel freático")).toBeVisible();
  // The depth axis starts at 0 at the top.
  await expect(chart.getByText("0.0", { exact: true })).toBeVisible();

  await primary.selectOption("ph");
  await expect(chart.getByText("pH", { exact: true })).toBeVisible();
  await expect(chart.getByText("Nivel freático (m)")).toHaveCount(0);
  await expect(field("Condiciones del nivel freático")).toHaveCount(0);
  await expect(page.getByText("Profundidad en metros bajo el suelo", { exact: false })).toHaveCount(0);
  await expect(secondary.locator('option[value="ph"]')).toHaveCount(0);

  await secondary.selectOption("waterTableDepth");
  await expect(chart.getByText("Nivel freático (m)")).toBeVisible();
  await expect(field("Condiciones del nivel freático")).toBeVisible();
  await expect(page.locator(".recharts-legend-wrapper")).toContainText("Medición API · Nivel estático");
  await expect(page.locator(".recharts-legend-wrapper")).toContainText("Medición API · Nivel dinámico");
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "Descargar", exact: true }).click();
  const download = await pending;
  expect(download.suggestedFilename()).toMatch(/^Pozo_Pozo_guardado_pH-Nivel_/);
  const ExcelJS = (await import("exceljs")).default;
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile((await download.path())!);
  expect(workbook.worksheets[0].getRow(1).values).toEqual([undefined, "Fecha", "pH", "Nivel", "Tipo"]);
  expect(workbook.worksheets[0].getCell("D2").value).toBe("Estático");

  await primary.selectOption("waterTableDepth");
  await expect(secondary).toHaveValue("");
});

test("prepared data and lazy tab assets survive an offline reload with an expired token", async ({ page, context }) => {
  let offline = false;
  await mockServices(context, () => offline);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await signIn(page);
  // Expire Firebase's persisted token before restarting. No credentials are
  // inserted into the application's offline database.
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("firebaseLocalStorageDb");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("firebaseLocalStorage", "readwrite");
      const store = tx.objectStore("firebaseLocalStorage");
      const request = store.openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        if (cursor.value.value?.stsTokenManager) {
          const record = cursor.value;
          record.value.stsTokenManager.expirationTime = 0;
          cursor.update(record);
        }
        cursor.continue();
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  });
  offline = true;
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText(savedBanner)).toBeVisible();
  await expect(page.locator(".overview-card").first().locator(".recharts-line-curve")).toHaveCount(2);
  await expect(page.locator(".overview-card").last()).toContainText("23,0 °C");
  await page.getByRole("button", { name: "Meteo", exact: true }).click();
  await expect(page.getByText("Estación guardada").first()).toBeVisible();
  await page.getByRole("button", { name: "Pozos", exact: true }).click();
  await expect(page.getByText("Pozo guardado").first()).toBeVisible();
  await expect(page.locator(".leaflet-regional-basemap-pane canvas")).toBeVisible();
  await expect.poll(() => page.locator(".leaflet-regional-basemap-pane canvas").evaluate((canvas: HTMLCanvasElement) => {
    const pixels = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data;
    let painted = 0;
    for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 0) painted++;
    return painted;
  })).toBeGreaterThan(1000);
  await expect(page.getByText("Copiapó", { exact: true }).first()).toBeVisible();
  await page.screenshot({ path: "test-results/offline-wells.png", fullPage: true, animations: "disabled" });
  await expect(page.getByRole("button", { name: "Agregar medición" })).toHaveCount(0);
  await page.getByRole("button", { name: "Evapotranspiración", exact: true }).click();
  await expect(page.getByText("1,4 mm/día", { exact: true })).toBeVisible();
  await expect(page.getByText("Mapa regional · Calles, ríos y localidades · Satélite requiere internet")).toBeVisible();
  await page.getByRole("tab", { name: "Por parcela", exact: true }).click();
  await expect(page.getByText("1.4 mm/día", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Descargar imágenes", exact: true }).click();
  await expect(page.locator('button[type="submit"]')).toBeDisabled();
  await page.getByRole("button", { name: "Nieve", exact: true }).click();
  await expect(page.locator("img.leaflet-image-layer")).toBeVisible();
  await expect.poll(() => page.locator("img.leaflet-image-layer").evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  await page.getByRole("button", { name: "Foro", exact: true }).click();
  await expect(page.getByRole("button", { name: "Nuevo tema" })).toBeDisabled();
  await page.getByRole("button", { name: "Datos de terreno" }).click();
  await expect(page.getByText("Medición guardada del terreno", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Siguiente", exact: true }).first().click();
  await expect(page.getByText("Respuesta guardada de la segunda página", { exact: true })).toBeVisible();
  await page.screenshot({ path: "test-results/offline-forum.png", fullPage: true, animations: "disabled" });
  await page.getByRole("button", { name: "Volver a los temas" }).click();
  await page.getByRole("button", { name: "Siguiente", exact: true }).first().click();
  await page.getByRole("button", { name: "Otro tema guardado" }).click();
  await expect(page.getByRole("heading", { name: "Otro tema guardado" })).toBeVisible();
  await page.getByRole("button", { name: "Ayuda", exact: true }).click();
  await expect(page.getByText("Video no disponible sin conexión", { exact: true })).toHaveCount(3);
  await expect(page.locator("iframe")).toHaveCount(0);
  await page.screenshot({ path: "test-results/offline-videos.png", fullPage: true, animations: "disabled" });
  await page.getByRole("button", { name: "Foro", exact: true }).click();
  expect(errors).toEqual([]);
  offline = false;
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.getByRole("button", { name: "Publicar respuesta" })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(page.getByRole("button", { name: "Iniciar sesión", exact: true })).toBeVisible();
  const savedCount = () => page.evaluate(async () => {
    const names = await indexedDB.databases();
    const name = names.find((item) => item.name?.startsWith("cas-offline-v1:"))!.name!;
    return new Promise<number>((resolve) => {
      const request = indexedDB.open(name);
      request.onsuccess = () => {
        const count = request.result.transaction("responses").objectStore("responses").count();
        count.onsuccess = () => { resolve(count.result); request.result.close(); };
      };
    });
  });
  await expect.poll(savedCount).toBe(0);
});

test("a previously opened app without a saved login explains that offline access is unavailable", async ({ page, context }) => {
  let offline = false;
  await mockServices(context, () => offline);
  await page.goto("./");
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  // Network emulation in some Chrome releases does not update navigator.onLine
  // after a service-worker navigation. Also exercise the OS offline signal.
  await page.addInitScript(() => Object.defineProperty(navigator, "onLine", { get: () => false }));
  offline = true;
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText(noCopy, { exact: true })).toBeVisible();
  await expect(page.getByRole("navigation")).toHaveCount(0);
});

test("offline logout propagates to another tab and removes saved data", async ({ page, context }) => {
  let offline = false;
  await mockServices(context, () => offline);
  await signIn(page);
  const second = await context.newPage();
  await second.goto("./");
  await expect(second.locator(".auth-user-menu summary")).toBeVisible();
  offline = true;
  await context.setOffline(true);
  for (const tab of [page, second]) {
    await tab.evaluate(() => window.dispatchEvent(new Event("offline")));
  }
  await page.getByRole("button", { name: "Cerrar sesión" }).click();
  await expect(page.getByText(noCopy, { exact: true })).toBeVisible();
  await expect(second.getByText(noCopy, { exact: true })).toBeVisible({ timeout: 15_000 });
});


test("initial summary failures recover without creating an offline copy", async ({ page, context }) => {
  let offline = false;
  await mockServices(context, () => offline, true);
  const requests = new Set<string>();
  page.on("request", (request) => requests.add(new URL(request.url()).pathname));
  await signIn(page, false);
  await expect(page.locator(".overview-card").first().locator(".recharts-line-curve")).toHaveCount(2);
  await expect(page.locator(".overview-card").last()).toContainText("23,0 °C");
  await expect(page.getByLabel("Disponibilidad sin conexión")).toHaveCount(0);
  expect(requests.has("/api/v1/et-lat/mapa-cult")).toBe(false);
  expect(await page.evaluate(async () => (await indexedDB.databases()).some((db) => db.name?.startsWith("cas-offline-v1:")))).toBe(false);
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  offline = true;
  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await expect(page.getByText(noCopy, { exact: true })).toBeVisible();
});

test("missing climate data is reported as a partial copy", async ({ page, context }) => {
  await mockServices(context, () => false, false, true);
  await signIn(page, false);
  await openCopyMenu(page);
  await page.getByRole("button", { name: "Guardar copia ahora" }).click();
  await expect(page.getByLabel("Disponibilidad sin conexión")).toContainText("Falta guardar: Clima", { timeout: 30_000 });
  await expect(page.getByText("Datos principales disponibles sin conexión", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Disponibilidad sin conexión")).toContainText("Copia parcial");
});

test("a single unavailable ET history gives 85/86 while the other administrator ET series remain readable", async ({ page, context }) => {
  let offline = false;
  const administrator = { ...alice, role: "general_admin" };
  await mockServices(context, () => offline, false, false, () => administrator);
  const sectors = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 15, 16, 19, 20, 21];
  await context.route("**/api/v1/et-lat/mapa-sectores", (route) => route.fulfill({
    json: { type: "FeatureCollection", features: sectors.flatMap((id) => map(id, { sector_id: id, nombre: `Sector ${id}` }).features) },
  }));
  const failures: string[] = [];
  await context.route("**/api/v1/et-lat/history?**", (route) => {
    const url = new URL(route.request().url());
    if (url.searchParams.get("sector_id") !== "21") return route.fallback();
    failures.push(url.href);
    return route.fulfill({ status: 503 });
  });
  await signIn(page, false, administrator);
  await openCopyMenu(page);
  await page.getByRole("button", { name: "Guardar copia ahora" }).click();
  const partialCopy = "Copia parcial (85/86). Falta guardar: Evapotranspiración.";
  await expect(page.getByText(partialCopy, { exact: true })).toBeVisible();
  expect(failures.length).toBe(2);
  expect(new Set(failures).size).toBe(1);
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  offline = true;
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText(partialCopy, { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Evapotranspiración", exact: true }).click();
  await page.getByRole("tab", { name: "Por parcela", exact: true }).click();
  await expect(page.locator(".etr-usage-chart-grid .recharts-wrapper")).toHaveCount(2);
});

test("online data stays fresh and a failed replacement preserves the saved copy", async ({ page, context }) => {
  let disconnected = false;
  let temperature = 23;
  let failWeather = false;
  const requests = new Set<string>();
  await mockServices(context, () => disconnected);
  await context.route("**/api/v1/weather-stations/snapshot", (route) => {
    if (disconnected) return route.abort("internetdisconnected");
    if (failWeather) return route.fulfill({ status: 503 });
    return route.fulfill({ json: { generatedAt: "2026-10-09", stations: [{
      id: "station-1", name: "Estación guardada", lat: -27.3, lng: -70.5, lastUpdate: "2026-10-09T12:00:00Z",
      temperatureValue: temperature, measurements: [{ measurementName: "Air Temperature", portNumber: 1, recordedAt: "2026-10-09T12:00:00Z", value: temperature }],
    }] } });
  });
  page.on("request", (request) => requests.add(new URL(request.url()).pathname));
  await signIn(page);
  expect(requests.has("/api/v1/et-lat/kc-poly")).toBe(false);
  expect(requests.has("/api/v1/et-lat/lai-poly")).toBe(false);
  const climate = page.locator(".overview-card").last();
  await expect(climate).toContainText("23,0 °C");
  temperature = 29;
  await page.reload();
  await expect(climate).toContainText("29,0 °C");
  await expect(page.getByLabel("Disponibilidad sin conexión")).toHaveCount(0);

  // Simulate a recoverable failure during an explicit replacement only.
  await openCopyMenu(page);
  const copyTime = page.locator("#offline-copy-controls time");
  await expect(copyTime).toBeVisible();
  const originalDate = await copyTime.getAttribute("datetime");
  failWeather = true;
  await page.getByRole("button", { name: "Guardar copia ahora" }).click();
  await expect(page.getByText(/Se conservaron los datos disponibles de la copia anterior/)).toBeVisible();
  await expect(copyTime).toHaveAttribute("datetime", originalDate!);
  await page.locator(".auth-user-menu summary").click();
  failWeather = false;
  disconnected = true;
  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await expect(page.getByText(savedBanner)).toBeVisible();
  await expect(climate).toContainText("23,0 °C");
  disconnected = false;
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.getByText(savedBanner)).toHaveCount(0);
  await expect(climate).toContainText("29,0 °C");
});

test("deleting during the first download prevents a late response from recreating the copy", async ({ page, context }) => {
  await mockServices(context, () => false);
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  await context.route("**/api/v1/et-lat/mapa-cult", async (route) => {
    await held;
    await route.fallback();
  });
  await signIn(page, false);
  await openCopyMenu(page);
  const started = page.waitForRequest("**/api/v1/et-lat/mapa-cult");
  await page.getByRole("button", { name: "Guardar copia ahora" }).click();
  try {
    await started;
    await page.getByRole("button", { name: "Eliminar copia" }).click();
  } finally {
    release();
  }
  await expect(page.getByRole("button", { name: "Guardar copia ahora" })).toBeEnabled();
  await expect(page.getByText("En este dispositivo no hay una copia guardada.")).toBeVisible();
  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await expect(page.getByText(noCopy, { exact: true })).toBeVisible();
});

test("signing into another account in a second tab cancels the previous user's first copy", async ({ page, context }) => {
  let account = alice;
  let offline = false;
  await mockServices(context, () => offline, false, false, () => account);
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  await context.route("**/api/v1/et-lat/mapa-cult", async (route) => {
    await held;
    await route.fallback();
  });
  await signIn(page, false);
  const second = await context.newPage();
  await second.goto(page.url());
  await expect(second.locator(".auth-user-menu summary")).toContainText(alice.name);
  await openCopyMenu(page);
  const started = page.waitForRequest("**/api/v1/et-lat/mapa-cult");
  await page.getByRole("button", { name: "Guardar copia ahora" }).click();
  try {
    await started;
    await second.getByRole("button", { name: "Cerrar sesión" }).click();
    await expect(page.getByRole("button", { name: "Iniciar sesión", exact: true })).toBeVisible();
    account = bob;
    await signIn(second, false, bob);
    await expect(page.locator(".auth-user-menu summary")).toContainText(bob.name);
  } finally {
    release();
  }
  offline = true;
  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await expect(page.getByText(noCopy, { exact: true })).toBeVisible();
  await expect(page.getByText(savedBanner)).toHaveCount(0);
});

test("a second app origin cannot see a copy saved on the first", async ({ page, context }) => {
  let offline = false;
  await mockServices(context, () => offline);
  await signIn(page);
  const first = new URL(page.url());
  const second = new URL(first);
  second.hostname = "localhost";
  const other = await context.newPage();
  await other.goto(second.href);
  await expect(other.getByRole("button", { name: "Iniciar sesión", exact: true })).toBeVisible();
  await expect.poll(() => other.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  expect(await other.evaluate(async () => (await indexedDB.databases()).some((db) => db.name?.startsWith("cas-offline-v1:")))).toBe(false);
  offline = true;
  await context.setOffline(true);
  await other.addInitScript(() => Object.defineProperty(navigator, "onLine", { get: () => false }));
  await other.reload();
  await expect(other.getByText(noCopy, { exact: true })).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await expect(page.getByText(savedBanner)).toBeVisible();
});

test("an old database survives the schema update and offline browser restart", async ({ page, context }) => {
  let disconnected = false;
  await mockServices(context, () => disconnected);
  const response = page.waitForResponse("**/api/v1/weather-stations/snapshot");
  await signIn(page, false);
  const payload = await (await response).json();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await page.evaluate(async ({ uid, payload }) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(`cas-offline-v1:offline-test:${location.origin}`, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore("sessions", { keyPath: "uid" });
        request.result.createObjectStore("responses", { keyPath: "key" });
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(["sessions", "responses"], "readwrite");
      const role = "cas_user";
      const permissions = ["et:download"];
      const scope = JSON.stringify([uid, role, permissions]);
      const url = new URL("/api/v1/weather-stations/snapshot", location.origin).href;
      const savedAt = Date.now() - 24 * 60 * 60 * 1000;
      tx.objectStore("sessions").put({ uid, userName: "Alice Offline", role, permissions, verifiedAt: savedAt });
      tx.objectStore("responses").put({ key: JSON.stringify([scope, url]), scope, url, savedAt,
        headers: [["content-type", "application/json"]], body: new Blob([JSON.stringify(payload)]) });
      tx.oncomplete = () => resolve();
      tx.onabort = tx.onerror = () => reject(tx.error);
    });
    db.close();
  }, { uid, payload });
  disconnected = true;
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText(savedBanner)).toBeVisible();
  await expect(page.getByLabel("Disponibilidad sin conexión")).toContainText("Copia parcial");
  await expect(page.locator(".overview-card").last()).toContainText("23,0 °C");
});

test("summary loading states do not display demo dates or stale-data warnings", async ({ page, context }) => {
  await mockServices(context, () => false);
  let release!: () => void;
  const pendingData = new Promise<void>((resolve) => { release = resolve; });
  await context.route("**/api/v1/**", async (route) => {
    await pendingData;
    await route.fallback();
  });
  await signIn(page, false);
  const cards = page.locator(".overview-card");
  try {
    // The wells card waits until the API confirms the user has wells.
    await expect(cards).toHaveCount(3);
    await expect(cards.locator(".status-pill.is-neutral")).toHaveText(Array(3).fill("Cargando…"));
    await expect(cards.locator("small")).toHaveText(Array(3).fill("Consultando fecha de actualización…"));
    await expect(page.getByLabel("Disponibilidad sin conexión")).toHaveCount(0);
    await page.screenshot({ path: "test-results/summary-loading.png", fullPage: true, animations: "disabled" });
  } finally {
    release();
  }
  await expect(cards.locator("small")).toHaveText(Array(4).fill(/Última actualización:.*2026/));
  await expect(cards.last()).toContainText("23,0 °C promedio de 1 estación");
  await expect(cards.last()).toContainText("2 estaciones monitoreadas");
});

test("empty sector datasets are explained after preparation, online and offline", async ({ page, context }) => {
  let offline = false;
  await mockServices(context, () => offline);
  await context.route("**/api/v1/et-lat/mapa-sectores", (route) => route.fulfill({
    json: {
      type: "FeatureCollection",
      features: [
        ...map(19, { sector_id: 19, nombre: "Sector guardado" }).features,
        ...map(2, { sector_id: 2, nombre: "Sector sin mediciones" }).features,
      ],
    },
  }));
  await context.route(/\/api\/v1\/et-lat\/(serie-et|et-cult)\?sector_id=2$/, (route) => route.fulfill({ json: [] }));
  await context.route("**/api/v1/et-lat/history?**", (route) => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get("sector_id") !== "2") return route.fallback();
    return route.fulfill({ json: { series_id: "et_sector_2", start_date: params.get("start_date"), end_date: params.get("end_date"),
      available_from: null, available_to: null, generated_at: "2026-10-09", version: "empty", resolution: "native", points: [] } });
  });
  await signIn(page);
  offline = true;
  await context.setOffline(true);
  await page.getByRole("button", { name: "Evapotranspiración", exact: true }).click();
  await page.locator(".etr-map path.leaflet-interactive").nth(1).dispatchEvent("click");
  const emptyCharts = page.getByText("No hay mediciones para esta selección", { exact: true });
  await expect(emptyCharts).toHaveCount(1);
  await expect(page.getByText("Sin mediciones en este período", { exact: true })).toBeVisible();
  await expect(page.locator(".data-state.is-error")).toHaveCount(0);
  await page.screenshot({ path: "test-results/empty-sector-offline.png", fullPage: true, animations: "disabled" });
  offline = false;
  await context.setOffline(false);
  await expect(page.getByText(savedBanner)).toHaveCount(0);
  await expect(emptyCharts).toHaveCount(1);
  await expect(page.getByText("Sin mediciones en este período", { exact: true })).toBeVisible();
});


test("ET and snow history support presets, custom periods, zoom and saved ranges", async ({ page, context }) => {
  let offline = false;
  await mockServices(context, () => offline);
  const errors: string[] = [];
  const requests: URL[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => {
    if (request.url().includes("/history?")) requests.push(new URL(request.url()));
  });
  await signIn(page);
  await page.getByRole("button", { name: "Evapotranspiración", exact: true }).click();
  const chart = page.locator(".historical-series").first();
  await expect(chart.locator('[data-resolution="native"]')).toBeVisible();
  await chart.getByRole("button", { name: "Todo", exact: true }).click();
  await expect(chart.locator('[data-resolution="monthly"]')).toBeVisible();
  expect(requests.at(-1)?.searchParams.get("start_date")).toBe("2021-01-01");
  await page.screenshot({ path: "test-results/history-et-all.png", fullPage: true, animations: "disabled" });
  const traveller = chart.locator(".recharts-brush-traveller").first();
  await traveller.scrollIntoViewIfNeeded();
  const box = await traveller.boundingBox();
  const lastBox = await chart.locator(".recharts-brush-traveller").last().boundingBox();
  if (!box || !lastBox) throw new Error("Missing zoom control");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move((box.x + lastBox.x) / 2 + box.width, box.y + box.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect.poll(() => requests.some((request) =>
    request.searchParams.get("start_date") === "2021-02-01" &&
    request.searchParams.get("end_date") === "2021-03-31")).toBe(true);
  await expect(chart.locator('[data-resolution="native"]')).toBeVisible();
  await chart.getByLabel("Desde", { exact: true }).fill("2022-01-01");
  await chart.getByLabel("Hasta", { exact: true }).fill("2022-12-31");
  await chart.getByRole("button", { name: "Aplicar período" }).click();
  await expect.poll(() => requests.at(-1)?.searchParams.get("end_date")).toBe("2022-12-31");
  await expect(chart.locator('[data-resolution="native"]')).toBeVisible();
  await page.getByRole("button", { name: "Nieve", exact: true }).click();
  const seasons = page.getByRole("group", { name: "Comparación de temporadas de nieve" });
  await expect(seasons.getByRole("combobox", { name: "Temporada", exact: true }).locator("option[value='2024']")).toHaveCount(1);
  await seasons.getByRole("combobox", { name: "Temporada", exact: true }).selectOption("2024");
  await expect(seasons.getByRole("combobox", { name: "Temporada", exact: true })).toHaveValue("2024");
  await page.screenshot({ path: "test-results/history-snow.png", fullPage: true, animations: "disabled" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "test-results/history-mobile.png", fullPage: true, animations: "disabled" });
  const chartWidths = await page.locator(".snow-charts .recharts-wrapper").evaluateAll((elements) => elements.map((element) => ({ width: element.clientWidth, scroll: element.scrollWidth })));
  expect(chartWidths).toHaveLength(4);
  expect(chartWidths.every(({ width, scroll }) => scroll <= width + 1)).toBe(true);
  offline = true;
  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await expect(seasons.getByRole("combobox", { name: "Temporada", exact: true })).toHaveValue("2024");
  await page.getByRole("button", { name: "Evapotranspiración", exact: true }).click();
  await expect(chart.locator('[data-resolution="native"]')).toBeVisible();
  await chart.getByRole("button", { name: "2 años", exact: true }).click();
  await expect(page.getByText("Período no guardado", { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test("saved history presets survive a next-day offline reload and refresh on reconnect", async ({ page, context }) => {
  const savedDay = new Date();
  const nextDay = new Date(savedDay.getTime() + 24 * 60 * 60 * 1000);
  const savedEnd = savedDay.toISOString().slice(0, 10);
  const nextEnd = nextDay.toISOString().slice(0, 10);
  let offline = false;
  await mockServices(context, () => offline);
  await page.clock.setFixedTime(savedDay);
  await signIn(page);
  await page.getByRole("button", { name: "Evapotranspiración", exact: true }).click();
  const chart = page.locator(".historical-series").first();
  await chart.getByRole("button", { name: "Todo", exact: true }).click();
  await expect(chart.locator('[data-resolution="monthly"]')).toBeVisible();
  offline = true;
  await context.setOffline(true);
  await page.clock.setFixedTime(nextDay);
  await page.reload();
  await expect(page.getByText(savedBanner)).toBeVisible();
  await page.getByRole("button", { name: "Evapotranspiración", exact: true }).click();
  await expect(chart.locator('[data-resolution="native"]')).toBeVisible();
  await expect(chart.getByLabel("Hasta", { exact: true })).toHaveValue(savedEnd);
  await expect(chart.getByText(/Mostrando el período guardado/)).toBeVisible();
  await expect(page.getByLabel("Disponibilidad sin conexión")).not.toContainText("Copia parcial");
  await chart.getByRole("button", { name: "Todo", exact: true }).click();
  await expect(chart.getByText("Período no guardado", { exact: true })).toBeVisible();
  await chart.getByRole("button", { name: "2 años", exact: true }).click();
  await expect(chart.getByText("Período no guardado", { exact: true })).toBeVisible();
  // An explicit custom range must never silently substitute different dates.
  await chart.getByLabel("Desde", { exact: true }).fill("2021-01-01");
  await chart.getByLabel("Hasta", { exact: true }).fill(nextEnd);
  await chart.getByRole("button", { name: "Aplicar período" }).click();
  await expect(chart.getByText("Período no guardado", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Por parcela", exact: true }).click();
  await expect(chart.locator('[data-resolution="native"]')).toBeVisible();
  await expect(chart.getByLabel("Hasta", { exact: true })).toHaveValue(savedEnd);
  await page.getByRole("button", { name: "Nieve", exact: true }).click();
  const seasons = page.getByRole("group", { name: "Comparación de temporadas de nieve" });
  // 2024 exists only in the saved native histories, never in the summary.
  await expect(seasons.getByRole("combobox", { name: "Temporada", exact: true }).locator("option[value='2024']")).toHaveCount(1);
  await seasons.getByRole("combobox", { name: "Temporada", exact: true }).selectOption("2024");
  await expect(seasons.getByRole("combobox", { name: "Temporada", exact: true })).toHaveValue("2024");
  await page.getByRole("button", { name: "Evapotranspiración", exact: true }).click();
  await expect(chart.getByLabel("Hasta", { exact: true })).toHaveValue(savedEnd);
  // Reconnection must also work when the first query runs before Firebase
  // restores the expired credential, rather than relying on request timing.
  let restoreCredential!: () => void;
  const pendingCredential = new Promise<void>((resolve) => { restoreCredential = resolve; });
  await context.route("https://securetoken.googleapis.com/**", async (route) => {
    await pendingCredential;
    await route.fallback();
  });
  const refreshRequest = page.waitForRequest("https://securetoken.googleapis.com/**");
  offline = false;
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  try {
    await refreshRequest;
    await expect(chart.getByText(/Mostrando el período guardado/)).toHaveCount(0);
    await expect(page.getByText(savedBanner)).toHaveCount(0);
  } finally {
    restoreCredential();
  }
  await expect(chart.locator('[data-resolution="native"]')).toBeVisible();
  await expect(chart.getByText(/Mostrando el período guardado/)).toHaveCount(0);
  await expect(chart.getByLabel("Hasta", { exact: true })).toHaveValue(nextEnd);
});

test("well summary cards use complete history independently from chart filters", async ({ page, context }) => {
  await mockServices(context, () => false);
  await context.route("**/api/v1/wells/groundwater-measurements", (route) => route.fulfill({ json:
    [1, 2].map((id) => ({ wellId: `well-${id}`, name: `Pozo ${id}`, lat: -27.3, lng: -70.5,
      groundwaterMeasurement: { measurementDate: "2026-10-09", measurementTime: "12:00:00", waterTableDepth: 22, source: "api" },
      dailyChange: 2,
      latestStaticLevel: id === 1 ? { value: 0, measuredAt: "2025-01-01T12:00:00Z" } : null,
      latestDynamicLevel: id === 1 ? { value: 31, measuredAt: "2026-10-09T12:00:00Z" } : null,
      latestFlow: id === 1 ? { value: 0, measuredAt: "2026-10-09T12:00:00Z" } : null,
    })),
  }));
  await context.route("**/api/v1/wells/groundwater-measurements/history?**", (route) => route.fulfill({ json: { well_id: "well-1", resolution: "native", points: [] } }));
  await signIn(page, false);
  await page.getByRole("button", { name: "Pozos", exact: true }).click();
  const flowCells = page.locator('button.well-list-row [data-label="Caudal"]');
  await expect(flowCells.nth(0)).toHaveText("0,00 L/s");
  await expect(flowCells.nth(1)).toHaveText("Sin dato");
  await expect(page.locator(".well-list")).not.toContainText("Variación");
  await openWell(page, "Pozo 1");
  const cards = page.locator(".detail-kpi-grid");
  await expect(cards.locator("article")).toHaveCount(4);
  await expect(cards.locator("article").nth(0)).toContainText("Nivel dinámico31,00 m");
  await expect(cards.locator("article").nth(1)).toContainText("Nivel estático0,00 m");
  await expect(cards.locator("article").nth(1).locator("time")).toHaveAttribute("datetime", "2025-01-01T12:00:00Z");
  await expect(cards.locator("article").nth(2)).toContainText("Caudal0,00 L/s");
  await expect(cards.locator("article").nth(3)).toContainText("TotalizadorSin registros");
  await expect(cards).not.toContainText("Profundidad del agua");
  await page.locator("select").filter({ has: page.locator('option[value="all"]') }).selectOption("all");
  await expect(cards.locator("article").nth(1)).toContainText("0,00 m");
  await openWell(page, "Pozo 2");
  await expect(cards.getByText("Sin registros", { exact: true })).toHaveCount(4);
});


test("chart download contains the plotted daily values and Chile dates", async ({ page, context }) => {
  await mockServices(context, () => false);
  await context.route("**/api/v1/wells/groundwater-measurements/history?**", (route) => route.fulfill({ json: {
    well_id: "well-1", resolution: "daily", points: [{ measurement_id: "daily", measurement_date: "2026-10-09",
      measured_at: "2026-10-09T21:00:00Z", source: "api", water_level_condition: "static",
      values: { water_table_depth: 12.345, flow_rate: 0 }, count: { water_table_depth: 24, flow_rate: 24 } }],
  } }));
  await signIn(page, false);
  await page.getByRole("button", { name: "Pozos", exact: true }).click();
  await page.locator("select").filter({ has: page.locator('option[value="all"]') }).selectOption("all");
  await page.locator("fieldset").filter({ has: page.locator("legend", { hasText: "Variable del eje secundario" }) }).locator("select").selectOption("flowRate");
  const pendingDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "Descargar", exact: true }).click();
  const download = await pendingDownload;
  expect(download.suggestedFilename()).toMatch(/Pozo_Pozo_guardado_Nivel-Caudal.*2026-10-09.*xlsx$/);
  const ExcelJS = (await import("exceljs")).default;
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile((await download.path())!);
  const sheet = workbook.worksheets[0];
  expect(sheet.getCell("A2").value).toEqual(new Date("2026-10-09T12:00:00Z"));
  expect(sheet.getCell("B2").value).toBe(12.345);
  expect(sheet.getCell("C2").value).toBe("Estático");
  expect(sheet.getCell("D2").value).toBe(0);
  const secondary = page.locator("fieldset").filter({ has: page.locator("legend", { hasText: "Variable del eje secundario" }) }).locator("select");
  await secondary.selectOption("");
  const pendingPrimaryOnly = page.waitForEvent("download");
  await page.getByRole("button", { name: "Descargar", exact: true }).click();
  const primaryOnly = new ExcelJS.Workbook();
  await primaryOnly.xlsx.readFile((await (await pendingPrimaryOnly).path())!);
  const primarySheet = primaryOnly.worksheets[0];
  expect(primarySheet.columnCount).toBe(3);
  expect(primarySheet.getRow(1).values).toEqual([undefined, "Fecha", "Nivel", "Tipo"]);
  expect(primarySheet.getCell("B2").value).toBe(12.345);
  expect(primarySheet.autoFilter).toBe("A1:C1");
});

test("titular is optional at the well and absent from measurements", async ({ page, context }) => {
  await mockServices(context, () => false);
  await context.route("**/api/v1/wells/admin/me", (route) => route.fulfill({ json: { canViewWells: true, canAddMeasurements: true, canCreateWells: true, canManageWells: true, canManageCas: false } }));
  await context.route("**/api/v1/wells/groundwater-measurements/history?**", (route) => route.fulfill({ json: { well_id: "well-1", resolution: "native", points: [] } }));
  let saved: Record<string, unknown> | null = null;
  const registry = { id: "well-1", name: "Pozo guardado", codigoObra: null, casId: "cas-1", casCode: "CAS", casName: "CAS", lat: -27.3, lng: -70.5, active: true, utmEasting: 350000, utmNorthing: 6970000,
    waterRights: [{ holderName: "Titular derecho", holderRut: "12345678-5", authorizedFlowRate: 2, authorizedVolume: 100 }], ownerContacts: [{ representative: "Contacto existente" }] };
  await context.route("**/api/v1/wells/registry/mine", (route) => route.fulfill({ json: [registry] }));
  await context.route("**/api/v1/wells/registry/writable", (route) => route.fulfill({ json: ["well-1"] }));
  await context.route("**/api/v1/wells/cas/mine", (route) => route.fulfill({ json: [{ id: "cas-1", code: "CAS", name: "CAS", active: true }] }));
  await context.route("**/api/v1/wells/registry/well-1", (route) => {
    saved = route.request().postDataJSON();
    return route.fulfill({ json: { ...registry, ...saved } });
  });
  await signIn(page, false);
  await page.getByRole("button", { name: "Pozos", exact: true }).click();
  await page.getByRole("button", { name: "Agregar medición", exact: true }).click();
  await expect(page.getByLabel("Registrado por *")).toBeVisible();
  await expect(page.getByText("RUT del titular *", { exact: true })).toHaveCount(0);
  await page.getByRole("link", { name: "Volver a la ficha", exact: true }).click();
  await page.getByRole("button", { name: "Administrar pozos", exact: true }).click();
  await page.getByRole("button", { name: "Editar pozo Pozo guardado" }).click();
  await page.getByText("Datos opcionales", { exact: true }).click();
  await page.locator("summary").filter({ hasText: /^Titular$/ }).click();
  const rut = page.getByLabel("RUT del titular del pozo", { exact: true });
  const name = page.getByLabel("Nombre o razón social", { exact: true });
  await expect(name).toHaveValue("");
  await rut.fill("12.345.678-9");
  await page.getByRole("button", { name: "Guardar cambios", exact: true }).click();
  await expect(page.getByText("El RUT ingresado no es válido. Revisa el número y el dígito verificador.", { exact: true })).toBeVisible();
  expect(saved).toBeNull();
  await rut.fill("12.345.678-5");
  await page.getByRole("button", { name: "Guardar cambios", exact: true }).click();
  await expect.poll(() => saved?.titularRut).toBe("12345678-5");
  expect(saved?.titularName).toBeNull();
  expect(saved?.ownerContacts).toEqual([{ representative: "Contacto existente", rut: null, email: null, phone: null }]);
  expect(saved?.waterRights).toEqual(expect.arrayContaining([expect.objectContaining({ holderName: "Titular derecho", holderRut: "12345678-5" })]));
});

/** Batch saves (not previews), with or without the overwrite flag. */
const batchUrl = /\/api\/v1\/wells\/groundwater-measurements\/batch(\?.*)?$/;
const noChanges = (route: { request: () => { postDataJSON: () => { measurements: unknown[] } } }) => ({
  newCount: route.request().postDataJSON().measurements.length, unchangedCount: 0, changedCount: 0, items: [],
});

test("registered wells without measurements appear in the selection and open an empty record", async ({ page, context }) => {
  await mockServices(context, () => false);
  const base = { casId: "cas-1", casCode: "CAS", casName: "CAS", lng: -70.5, active: true };
  await context.route("**/api/v1/wells/registry/mine", (route) => route.fulfill({ json: [
    { ...base, id: "well-1", name: "Pozo guardado", codigoObra: "OB-1", lat: -27.3 },
    { ...base, id: "well-3", name: "Pozo nuevo", codigoObra: "OB-3", lat: -27.4, shacSubsector: "Subsector 4" },
  ] }));
  await context.route("**/api/v1/wells/registry/writable", (route) => route.fulfill({ json: [] }));
  await context.route("**/api/v1/wells/groundwater-measurements/history?**", (route) => route.fulfill({ json: { well_id: "well-3", resolution: "native", points: [] } }));
  await signIn(page, false);
  await page.getByRole("button", { name: "Pozos", exact: true }).click();

  await expect(page.locator(".well-result-count")).toHaveText("2 de 2 pozos");
  const row = page.locator("button.well-list-row").filter({ has: page.locator("strong", { hasText: /^Pozo nuevo$/ }) });
  await expect(row.locator(".status-pill")).toHaveText("Sin datos");
  await expect(row.locator('[data-label="Nivel"]')).toHaveText("Sin dato");
  await expect(row.locator('[data-label="Caudal"]')).toHaveText("Sin dato");
  await expect(page.locator(".leaflet-marker-icon, .leaflet-interactive")).toHaveCount(2);

  await openWell(page, "Pozo nuevo");
  await expect(page.locator(".well-detail-title p")).toContainText("sin mediciones registradas");
  await expect(page.locator(".well-detail-title p")).not.toContainText("NaN");
});

test("a user whose only well has no measurements sees its record instead of an error", async ({ page, context }) => {
  await mockServices(context, () => false);
  await context.route("**/api/v1/wells/groundwater-measurements", (route) => route.fulfill({ json: [] }));
  await context.route("**/api/v1/wells/registry/mine", (route) => route.fulfill({ json: [
    { id: "well-3", name: "Pozo nuevo", codigoObra: "OB-3", casId: "cas-1", casCode: "CAS", casName: "CAS", lat: -27.4, lng: -70.5, active: true },
  ] }));
  await context.route("**/api/v1/wells/registry/writable", (route) => route.fulfill({ json: [] }));
  await context.route("**/api/v1/wells/groundwater-measurements/history?**", (route) => route.fulfill({ json: { well_id: "well-3", resolution: "native", points: [] } }));
  await signIn(page, false);
  await page.getByRole("button", { name: "Pozos", exact: true }).click();

  await expect(page.getByRole("heading", { level: 2, name: "Pozo nuevo", exact: true })).toBeVisible();
  await expect(page.getByText("Sin datos disponibles", { exact: true })).toHaveCount(0);
  await expect(page.locator(".well-detail-title p")).toContainText("sin mediciones registradas");
});

test("Excel import validates every row before one atomic submission", async ({ page, context }) => {
  await mockServices(context, () => false);
  const registry = { id: "well-1", name: "Pozo guardado", codigoObra: "OB-1", casId: "cas-1", casCode: "CAS", casName: "CAS", lat: -27.3, lng: -70.5, active: true };
  await context.route("**/api/v1/wells/registry/mine", (route) => route.fulfill({ json: [registry, { ...registry, id: "well-2", name: "Otro pozo", codigoObra: "OB-2" }] }));
  await context.route("**/api/v1/wells/registry/writable", (route) => route.fulfill({ json: ["well-1", "well-2"] }));
  await context.route("**/api/v1/wells/groundwater-measurements/history?**", (route) => route.fulfill({ json: { well_id: "well-1", resolution: "native", points: [] } }));
  const submissions: { measurements: { wellId: string; credentials: Record<string, string>; groundwaterMeasurement: Record<string, unknown> }[] }[] = [];
  await context.route("**/api/v1/wells/groundwater-measurements/batch/preview", (route) => route.fulfill({ json: noChanges(route) }));
  await context.route(batchUrl, (route) => {
    submissions.push(route.request().postDataJSON());
    return route.fulfill({ json: { insertedCount: 2, skippedCount: 0 } });
  });
  await signIn(page, false);
  await page.getByRole("button", { name: "Pozos", exact: true }).click();
  // "Otro pozo" has no measurements but is registered, so the selection lists both wells.
  await openWell(page, "Pozo guardado");
  await page.getByRole("button", { name: "Agregar medición", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Carga CSV", exact: true })).toHaveCount(0);
  const wellSelect = page.getByLabel("Pozo para la carga", { exact: true });
  const upload = page.getByLabel("Planilla Excel de mediciones", { exact: true });
  const downloadButton = page.getByRole("button", { name: "Descargar planilla", exact: true });
  const submit = page.getByRole("button", { name: "Cargar mediciones", exact: true });
  await expect(wellSelect.locator("option")).toHaveCount(3);
  await expect(wellSelect.getByRole("option", { name: /varios pozos/i })).toHaveCount(0);
  // Opened from the record, the form starts on that well.
  await expect(wellSelect).toHaveValue("well-1");
  await wellSelect.selectOption("");
  await expect(downloadButton).toBeDisabled();
  await expect(upload).toBeDisabled();
  await expect(submit).toBeDisabled();

  const ExcelJS = (await import("exceljs")).default;
  const downloadTemplate = async (wellId: string, name: string) => {
    await wellSelect.selectOption(wellId);
    await expect(page.getByText(`Las mediciones se cargarán en el pozo ${name}`, { exact: true })).toBeVisible();
    const pending = page.waitForEvent("download");
    await downloadButton.click();
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile((await (await pending).path())!);
    const instructions = workbook.getWorksheet("Instrucciones")!;
    expect(instructions.getCell("A3").text).toBe(`Todas las mediciones se cargarán en el pozo ${name}.`);
    expect(instructions.getColumn(1).values).not.toContain("Pozo");
    return workbook;
  };
  await downloadTemplate("well-2", "Otro pozo");
  const workbook = await downloadTemplate("well-1", "Pozo guardado");
  expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual(["Mediciones", "Instrucciones"]);
  const sheet = workbook.getWorksheet("Mediciones")!;
  expect(sheet.getCell("A1").value).toBe("Año *");
  expect(sheet.getCell("H1").value).toBe("Lectura Volumen (m3)");
  // Headers are tolerated when users change only capitalization/accents/asterisks.
  sheet.getCell("G1").value = "  q (L/S)  ";
  const time = (hours: number, minutes: number) => new Date(Date.UTC(1899, 11, 30, hours, minutes));
  sheet.getRow(3).values = [2026, 1, 1, time(10, 30), null, 10, "bad", 123, "12.345.678-5", null, 20, 1200, "No", "Primera"];
  sheet.getRow(4).values = [2026, 1, 1, time(11, 30), 20, null, "0,00001", 124, "12.345.678-5", null, 7, 1200, "Sí", "Segunda"];
  await upload.setInputFiles({ name: "mediciones.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(await workbook.xlsx.writeBuffer()) });
  await page.getByRole("button", { name: "Cargar mediciones", exact: true }).click();
  const feedback = page.locator(".csv-upload-box [role=alert]");
  await expect(feedback).toContainText("Fila 3, «q (L/S)»");
  await expect(feedback).toContainText("Fila 3, «pH»");
  expect(submissions).toHaveLength(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "test-results/excel-import-mobile.png", fullPage: true });
  const validationDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "Descargar Excel con observaciones", exact: true }).click();
  const annotatedDownload = await validationDownload;
  expect(annotatedDownload.suggestedFilename()).toBe("mediciones_con_validaciones.xlsx");
  const corrected = new ExcelJS.Workbook();
  await corrected.xlsx.readFile((await annotatedDownload.path())!);
  const correctedSheet = corrected.getWorksheet("Mediciones")!;
  expect(correctedSheet.getCell("P1").value).toBe("Notas de validación CAS");
  expect(correctedSheet.getCell("P3").text).toContain("q (L/S)");
  expect(correctedSheet.getCell("P3").text).toContain("pH");
  expect(correctedSheet.getCell("P4").value).toBeNull();
  expect(correctedSheet.getCell("N3").value).toBe("Primera");
  expect(correctedSheet.getCell("N4").value).toBe("Segunda");
  correctedSheet.getCell("G3").value = "3,123456789123456789";
  correctedSheet.getCell("K3").value = 7;
  await upload.setInputFiles({ name: annotatedDownload.suggestedFilename(), mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(await corrected.xlsx.writeBuffer()) });
  await expect(page.getByRole("button", { name: "Descargar Excel con observaciones", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Cargar mediciones", exact: true }).click();
  await expect(page.getByText("Se cargaron 2 mediciones en el pozo Pozo guardado.", { exact: true })).toBeVisible();
  expect(submissions).toHaveLength(1);
  expect(submissions[0].measurements).toHaveLength(2);
  expect(submissions[0].measurements.map((measurement) => measurement.wellId)).toEqual(["well-1", "well-1"]);
  expect(submissions[0].measurements[0].credentials).toEqual({ userRut: "12345678-5" });
  expect(submissions[0].measurements[0].groundwaterMeasurement.flowRate).toBe("3.123456789123456789");
  expect(submissions[0].measurements[1].groundwaterMeasurement.flowRate).toBe("0.00001");
  expect(submissions[0].measurements[0].groundwaterMeasurement.measurementTime).toBe("10:30:00");
  expect(submissions[0].measurements[0].groundwaterMeasurement.dynamicWaterTableDepth).toBe("10");
  expect(submissions[0].measurements[1].groundwaterMeasurement.staticWaterTableDepth).toBe("20");
  expect(submissions[0].measurements[0].groundwaterMeasurement.waterLevelCondition).toBeNull();
  expect(submissions[0].measurements[0].groundwaterMeasurement.observations).toBe("Primera");
  expect(submissions[0].measurements[1].groundwaterMeasurement.observations).toBe("Segunda");
  await expect(page.getByRole("button", { name: "Descargar Excel con observaciones", exact: true })).toHaveCount(0);

  // Older multi-well files must never redirect rows or silently assign them to a different well.
  correctedSheet.getCell("Q1").value = "Pozo *";
  const metadata = JSON.parse(corrected.description!);
  metadata.example = JSON.stringify({ well: "Pozo guardado", ...JSON.parse(metadata.example) });
  corrected.description = JSON.stringify(metadata);
  correctedSheet.getCell("Q2").value = "OB-2";
  correctedSheet.getCell("Q3").value = "OB-1";
  correctedSheet.getCell("Q4").value = "OB-1";
  await upload.setInputFiles({ name: "planilla-antigua.xlsx", buffer: Buffer.from(await corrected.xlsx.writeBuffer()), mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  await submit.click();
  await expect(feedback).toContainText("Fila 2, «Pozo *»");
  await expect(feedback).toContainText("Descarga una planilla nueva y copia solo las mediciones");
  expect(submissions).toHaveLength(1);

  await wellSelect.selectOption("well-2");
  await expect(page.getByText("planilla-antigua.xlsx", { exact: true })).toHaveCount(0);
  await expect(feedback).toHaveCount(0);
  await expect(submit).toBeDisabled();
});

test("Meteo daily cards keep raw variables collapsed and reset at Chile midnight", async ({ page, context }) => {
  await page.clock.install({ time: new Date("2026-09-01T03:59:50Z") });
  await mockServices(context, () => false);
  await context.route("**/api/v1/weather-stations/snapshot", (route) => route.fulfill({ json: {
    generatedAt: "2026-09-01T03:55:00Z", stations: [{
      id: "station-1", name: "San Francisco", lat: -27.3, lng: -70.5,
      lastUpdate: "2026-09-01T03:55:00Z", temperatureValue: 21.9,
      measurements: [
        { measurementName: "Soil Temperature", sensorName: "TEROS 12", portNumber: 4, value: 18.5, unit: "°C", recordedAt: "2026-09-01T03:55:00Z" },
        { measurementName: "Air Temperature", sensorName: "ATMOS 41", portNumber: 1, value: 21.9, unit: "°C", recordedAt: "2026-09-01T03:55:00Z" },
        { measurementName: "VPD", sensorName: "ATMOS 41", portNumber: 1, value: 1.1, unit: "kPa", recordedAt: "2026-09-01T03:55:00Z" },
        { measurementName: "Wind Speed", sensorName: "ATMOS 41", portNumber: 1, value: 2.4, unit: "m/s", recordedAt: "2026-09-01T03:55:00Z" },
        { measurementName: "Solar Radiation", sensorName: "ATMOS 41", portNumber: 1, value: 310, unit: "W/m²", recordedAt: "2026-09-01T03:55:00Z" },
      ],
      derived: { date: "2026-08-31", partial: true, cadence_seconds: 300, available_from: "2026-05-09",
        metrics: { air_temperature: { current: 21.9, min: 11, max: 25, mean: 18 }, relative_humidity: { current: 62.4 }, precipitation: { total: 0 }, wind: { mean: 0, direction: null } } },
      agrometeorology: { daily_date: "2026-08-31", today: { chill_hours: 1.5 }, chill_hours_supported: true,
        rules: { degree_days: { start_month: 9, start_day: 1, end_month: 4, end_day: 30 }, chill_hours: { start_month: 5, start_day: 1, end_month: 8, end_day: 31 }, frost_days: { start_month: 9, start_day: 1, end_month: 8, end_day: 31 } },
        periods: { chill_hours: [{ start_date: "2026-05-01", end_date: "2026-08-31", total: 801.5, available_from: "2026-05-09", through_date: "2026-08-31" }] } },
    }],
  } }));
  await signIn(page, false);
  await page.getByRole("button", { name: "Meteo", exact: true }).click();
  const temperature = page.locator('[data-metric="air_temperature"]');
  await expect(temperature).toContainText("21,9 °C");
  await expect(temperature).toContainText("25 °C");
  await expect(page.locator('[data-metric="relative_humidity"]')).toContainText("62 %");
  await expect(page.locator('[data-metric="wind"]')).toContainText("Variable");
  await expect(page.getByText("TEROS 12", { exact: true })).toBeHidden();
  await page.getByRole("tab", { name: "Otras variables", exact: true }).click();
  await expect(page.getByText("TEROS 12", { exact: true })).toBeVisible();
  const otherVariables = page.getByRole("tabpanel");
  await expect(otherVariables).toContainText("Velocidad del viento");
  for (const hidden of ["Temperatura del aire", "Presión atmosférica", "Precipitación", "Déficit de presión de vapor", "Radiación solar"]) {
    await expect(otherVariables).not.toContainText(hidden);
  }
  await page.getByRole("tab", { name: "Temporada agrícola", exact: true }).click();
  const chill = page.locator('[data-agrometric="chill_hours"]');
  await expect(chill).toContainText("Hoy (hasta ahora)");
  await expect(chill).toContainText("1,5 h");
  await expect(chill).toContainText("Datos desde 9 de mayo 2026");
  await page.clock.fastForward(20_000);
  await expect(chill).toContainText("Temporada 2026 cerrada");
  await expect(chill).not.toContainText("Hoy (hasta ahora)");
  await expect(page.locator('[data-agrometric="degree_days_5"]')).toContainText("Hoy (hasta ahora)");
  await page.getByRole("tab", { name: "Hoy", exact: true }).click();
  await expect(temperature).not.toContainText("25 °C");
  await expect(temperature).toContainText("21,9 °C");
  await expect(page.locator('[data-metric="precipitation"] strong')).toHaveText("Sin datos");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "test-results/meteo-daily-mobile.png", fullPage: true });
});

for (const count of [2, 3, 4]) {
  test(`Meteo station cards and map share the same height with ${count} stations`, async ({ page, context }) => {
    await mockServices(context, () => false);
    await context.route("**/api/v1/weather-stations/snapshot", (route) => route.fulfill({ json: {
      generatedAt: "2026-11-07T12:00:00Z",
      // The client always appends the "Lautaro" placeholder station.
      stations: Array.from({ length: count - 1 }, (_, index) => ({
        id: `station-${index}`, name: `Estación ${index + 1}`, lat: -27.3 - index * 0.05, lng: -70.3 + index * 0.05,
        lastUpdate: "2026-11-07T12:00:00Z", temperatureValue: 20 + index, measurements: [],
      })),
    } }));
    await page.setViewportSize({ width: 1366, height: 900 });
    await signIn(page, false);
    await page.getByRole("button", { name: "Meteo", exact: true }).click();
    await expect(page.locator(".meteo-station-card")).toHaveCount(count);
    await expect(page.getByRole("heading", { name: "Selecciona una estación" })).toBeVisible();
    await page.waitForTimeout(600); // let the entry animation settle
    const list = (await page.locator(".meteo-station-list").boundingBox())!;
    const map = (await page.locator(".meteo-map-panel").boundingBox())!;
    const lastCard = (await page.locator(".meteo-station-card").last().boundingBox())!;
    expect(Math.abs(list.y - map.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(lastCard.y + lastCard.height - (map.y + map.height))).toBeLessThanOrEqual(1);
    await page.screenshot({ path: `test-results/meteo-selection-${count}.png` });
    const todayCards = page.locator(".meteo-today-grid > article");
    const tops = await todayCards.evaluateAll((cards) => cards.map((card) => Math.round(card.getBoundingClientRect().top)));
    const perRow = Math.max(...Object.values(tops.reduce<Record<number, number>>((rows, top) => ({ ...rows, [top]: (rows[top] ?? 0) + 1 }), {})));
    expect(perRow).toBe(4);
  });
}

test.describe("Meteo trend interactions", () => {
  test.use({ hasTouch: true });
  test("gaps, sensor isolation, touch tooltips and missing-history cards", async ({ page, context }) => {
    await page.clock.install({ time: new Date("2026-11-07T12:00:00Z") });
    await mockServices(context, () => false);
    let requests = 0;
    const point = (timestamp: string, value: number | null) => ({ timestamp, value });
    await context.route("**/api/v1/weather-stations/snapshot", (route) => {
      requests++;
      return route.fulfill({ json: { generatedAt: "2026-11-07T12:00:00Z", stations: [{
        id: "station-1", name: "San Francisco", lat: -27.3, lng: -70.5,
        lastUpdate: "2026-11-07T12:00:00Z", temperatureValue: 21.9,
        derived: { date: "2026-11-07", partial: true, cadence_seconds: 300, available_from: "2026-05-09", metrics: { air_temperature: { current: 21.9 }, atmospheric_pressure: { current: 95 }, solar_radiation: { total: 21.3 } } },
        measurements: [
          { measurementName: "Soil Temperature", sensorName: "TEROS 12", portNumber: 4, value: 15, unit: "°C", recordedAt: "2026-11-07T12:00:00Z", trendKey: "4:TEROS 12:Soil Temperature" },
          { measurementName: "Soil Temperature", sensorName: "GS3", portNumber: 5, value: 25, unit: "°C", recordedAt: "2026-11-07T12:00:00Z", trendKey: "5:GS3:Soil Temperature" },
          { measurementName: "Battery Voltage", sensorName: "ZL6", portNumber: 0, value: 3, unit: "V", recordedAt: "2026-11-07T12:00:00Z", trendKey: "technical" },
        ],
        trends: {
          air_temperature: { daily: false, unit: "°C", points: [point("2026-11-07T10:00Z", 20), point("2026-11-07T10:05Z", 21), point("2026-11-07T10:30Z", null), point("2026-11-07T11:00Z", 24), point("2026-11-07T12:00Z", 21.9)] },
          atmospheric_pressure: { daily: false, unit: "kPa", points: [point("2026-11-07T12:00Z", 95)] },
          relative_humidity: { daily: false, unit: "%", points: [] },
          solar_radiation: { daily: true, unit: "MJ/m²", points: [point("2026-11-06", 19), point("2026-11-07", 21.3)] },
          "4:TEROS 12:Soil Temperature": { daily: false, unit: "°C", points: [point("2026-11-07T12:00Z", 15)] },
          "5:GS3:Soil Temperature": { daily: false, unit: "°C", points: [point("2026-11-07T12:00Z", 25)] },
          technical: { daily: false, unit: "V", points: [point("2026-11-07T12:00Z", 3)] },
        },
      }] } });
    });
    await signIn(page, false);
    await page.getByRole("button", { name: "Meteo", exact: true }).click();
    const air = page.getByRole("group", { name: "Tendencia de Temperatura del aire", exact: true });
    await expect(air.locator("path")).toHaveCount(2);
    await expect(page.locator('[data-metric="atmospheric_pressure"] .meteo-trend circle')).toHaveCount(1);
    await expect(page.locator('[data-metric="relative_humidity"] .meteo-trend')).toHaveCount(0);
    await expect(page.locator('[data-agrometric] .meteo-trend')).toHaveCount(0);
    await air.focus();
    await page.keyboard.press("Home");
    await expect(page.getByRole("tooltip")).toHaveText("7 nov, 07:00 · 20 °C");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("tooltip")).toHaveCount(0);
    await page.getByRole("tab", { name: "Otras variables", exact: true }).click();
    const teros = page.getByRole("group", { name: "Tendencia de Temperatura del suelo TEROS 12", exact: true });
    const gs3 = page.getByRole("group", { name: "Tendencia de Temperatura del suelo GS3", exact: true });
    await teros.hover();
    await expect(page.getByRole("tooltip")).toContainText("15 °C");
    await gs3.hover();
    await expect(page.getByRole("tooltip")).toContainText("25 °C");
    await expect(page.getByRole("group", { name: /Tendencia de Battery/ })).toHaveCount(0);
    const requestsBeforeInteraction = requests;
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("tab", { name: "Hoy", exact: true }).click();
    const radiation = page.getByRole("group", { name: "Tendencia de Radiación solar", exact: true });
    await radiation.tap({ position: { x: 250, y: 20 } });
    await expect(page.getByRole("tooltip")).toContainText("hoy (hasta ahora) · 21,3 MJ/m²");
    const bounds = await page.getByRole("tooltip").boundingBox();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390);
    expect(bounds!.y).toBeGreaterThanOrEqual(0);
    await page.screenshot({ path: "test-results/meteo-trend-mobile.png", fullPage: false });
    await page.getByRole("heading", { name: "Meteorología en el valle" }).tap();
    await expect(page.getByRole("tooltip")).toHaveCount(0);
    expect(requests).toBe(requestsBeforeInteraction);
    await page.getByRole("button", { name: /Lautaro/ }).click();
    await page.getByRole("tab", { name: "Temporada agrícola", exact: true }).click();
    await expect(page.locator("[data-agrometric]")).toHaveCount(4);
    await expect(page.locator('[data-agrometric="chill_hours"]')).toHaveCount(0);
    await expect(page.locator('[data-agrometric="degree_days_5"] strong')).toHaveText("Sin datos");
  });
});

test("well chart explains flow outside the selected 24-hour window", async ({ page, context }) => {
  await page.clock.setFixedTime(new Date("2026-10-09T16:00:00Z"));
  await mockServices(context, () => false);
  await context.route("**/api/v1/wells/groundwater-measurements/history?**", (route) => route.fulfill({ json: {
    well_id: "well-1", resolution: "native", points: [
      { measurement_id: "old", measurement_date: "2026-10-08", measured_at: "2026-10-08T04:00:00Z",
        source: "api", water_level_condition: "dynamic", values: { water_table_depth: 20, flow_rate: 3 } },
      { measurement_id: "recent", measurement_date: "2026-10-09", measured_at: "2026-10-09T15:00:00Z",
        source: "api", water_level_condition: "unknown", values: { water_table_depth: 21, flow_rate: null } },
    ],
  } }));
  await signIn(page, false);
  await page.getByRole("button", { name: "Pozos", exact: true }).click();
  await page.locator("select").filter({ has: page.locator('option[value="24h"]') }).selectOption("24h");
  await page.locator("fieldset").filter({ has: page.locator("legend", { hasText: "Variable del eje secundario" }) }).locator("select").selectOption("flowRate");
  await expect(page.getByText("Sin datos de caudal en el período", { exact: true })).toBeVisible();
});

test("chart export follows the brush and includes secondary-only readings", async ({ page, context }) => {
  await page.clock.setFixedTime(new Date("2026-10-09T16:00:00Z"));
  await mockServices(context, () => false);
  await context.route("**/api/v1/wells/groundwater-measurements", (route) => route.fulfill({ json:
    [1, 2].map((id) => ({ wellId: `well-${id}`, name: `Pozo ${id}`, lat: -27.3, lng: -70.5,
      groundwaterMeasurement: { measurementDate: "2026-10-09", measurementTime: "12:00:00", waterTableDepth: 22, source: "api" } })),
  }));
  await context.route("**/api/v1/wells/groundwater-measurements/history?**", (route) => {
    const well = new URL(route.request().url()).searchParams.get("wellId");
    const points = [1, 2, 3, 4, 5, 6].map((day) => ({ measurement_id: String(day), measurement_date: `2026-10-0${day}`,
      measured_at: `2026-10-0${day}T15:00:00Z`, source: "api", water_level_condition: "dynamic",
      values: { water_table_depth: well === "well-1" && [1, 4, 6].includes(day) ? day * 10 : null, flow_rate: day === 2 ? 0 : day, ph: day },
    }));
    points.push({ ...points[3], measurement_id: "manual", source: "manual", values: { water_table_depth: null, flow_rate: 9, ph: 9 } });
    return route.fulfill({ json: { well_id: well, resolution: "daily", points } });
  });
  await signIn(page, false);
  await page.getByRole("button", { name: "Pozos", exact: true }).click();
  await openWell(page, "Pozo 1");
  await page.locator("select").filter({ has: page.locator('option[value="all"]') }).selectOption("all");
  await page.locator("fieldset").filter({ has: page.locator("legend", { hasText: "Variable del eje secundario" }) }).locator("select").selectOption("flowRate");
  const ExcelJS = (await import("exceljs")).default;
  const readDownload = async () => {
    const pending = page.waitForEvent("download");
    await page.getByRole("button", { name: "Descargar", exact: true }).click();
    const download = await pending;
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile((await download.path())!);
    return { sheet: workbook.worksheets[0], filename: download.suggestedFilename() };
  };
  const full = await readDownload();
  expect(full.sheet.rowCount).toBe(8);
  expect(full.sheet.getCell("B5").value).toBe(40);
  expect(full.sheet.getCell("B6").value).toBeNull();
  expect(full.sheet.getCell("D6").value).toBe(9);
  expect(full.sheet.getCell("B3").value).toBeNull();
  expect(full.sheet.getCell("C3").value).toBeNull();
  expect(full.sheet.getCell("D3").value).toBe(0);
  const chart = page.locator(".well-chart-panel");
  const brush = chart.locator(".recharts-brush");
  const leftHandle = brush.getByRole("slider").first();
  const rightHandle = brush.getByRole("slider").last();
  const dragHorizontally = async (target: typeof leftHandle, offset: number) => {
    await target.scrollIntoViewIfNeeded();
    const box = (await target.boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + offset, y, { steps: 20 });
    await page.mouse.up();
  };
  const start = (await leftHandle.boundingBox())!;
  const end = (await rightHandle.boundingBox())!;
  const step = (end.x - start.x) / 5;
  const reset = chart.getByRole("button", { name: "Restablecer rango", exact: true });
  await expect(reset).toBeDisabled();
  await dragHorizontally(leftHandle, 2.25 * step);
  expect((await readDownload()).filename).toMatch(/2026-10-03_2026-10-06.xlsx$/);
  await dragHorizontally(rightHandle, -1.75 * step);
  expect((await readDownload()).filename).toMatch(/2026-10-03_2026-10-04.xlsx$/);
  await dragHorizontally(brush.locator(".recharts-brush-slide"), -1.75 * step);
  expect((await readDownload()).filename).toMatch(/2026-10-01_2026-10-02.xlsx$/);
  await reset.click();
  await expect(reset).toBeDisabled();
  expect((await readDownload()).sheet.rowCount).toBe(8);
  const narrowToSecondaryOnly = async () => {
    const right = page.getByRole("slider").last();
    for (let step = 0; step < 3; step++) {
      const previous = await right.getAttribute("aria-valuenow");
      await right.press("ArrowLeft");
      await expect(right).not.toHaveAttribute("aria-valuenow", previous!);
    }
    const left = page.getByRole("slider").first();
    const previous = await left.getAttribute("aria-valuenow");
    await left.press("ArrowRight");
    await expect(left).not.toHaveAttribute("aria-valuenow", previous!);
  };
  await narrowToSecondaryOnly();
  const zoomed = await readDownload();
  expect(zoomed.filename).toMatch(/2026-10-02_2026-10-03.xlsx$/);
  expect(zoomed.sheet.rowCount).toBe(3);
  expect(zoomed.sheet.getCell("B2").value).toBeNull();
  expect(zoomed.sheet.getCell("C2").value).toBeNull();
  expect(zoomed.sheet.getCell("D2").value).toBe(0);
  expect(zoomed.sheet.getCell("B3").value).toBeNull();
  expect(zoomed.sheet.getCell("C3").value).toBeNull();
  expect(zoomed.sheet.getCell("D3").value).toBe(3);
  const secondary = page.locator("fieldset").filter({ has: page.locator("legend", { hasText: "Variable del eje secundario" }) }).locator("select");
  await secondary.selectOption("ph");
  expect((await readDownload()).sheet.rowCount).toBe(8);
  await secondary.selectOption("flowRate");
  expect((await readDownload()).sheet.rowCount).toBe(8); // Returning to the old selection must not restore its old brush.
  await narrowToSecondaryOnly();
  const period = page.locator("select").filter({ has: page.locator('option[value="all"]') });
  await period.selectOption("1m");
  expect((await readDownload()).sheet.rowCount).toBe(8);
  await period.selectOption("all");
  expect((await readDownload()).sheet.rowCount).toBe(8);
  await narrowToSecondaryOnly();
  await page.getByText("Medición API y manual", { exact: true }).click();
  await page.getByLabel("Medición manual", { exact: true }).uncheck();
  expect((await readDownload()).sheet.rowCount).toBe(7);
  await page.getByLabel("Medición manual", { exact: true }).check();
  expect((await readDownload()).sheet.rowCount).toBe(8);
  await narrowToSecondaryOnly();
  await openWell(page, "Pozo 2");
  // Without level readings the flow still plots, with a notice, and can be downloaded.
  await expect(page.getByText("Sin datos de nivel freático en el período", { exact: true })).toBeVisible();
  expect((await readDownload()).sheet.rowCount).toBe(8);
  await secondary.selectOption("");
  await expect(page.getByText("No hay mediciones de nivel freático para los filtros seleccionados.", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Descargar", exact: true })).toBeDisabled();
  await openWell(page, "Pozo 1");
  await secondary.selectOption("flowRate");
  expect((await readDownload()).sheet.rowCount).toBe(8);
});


test("Excel validation download maps server rows and clears after source changes or system failures", async ({ page, context }) => {
  await mockServices(context, () => false);
  const registry = { id: "well-1", name: "Pozo guardado", codigoObra: "OB-1", casId: "cas-1", casCode: "CAS", casName: "CAS", lat: -27.3, lng: -70.5, active: true };
  await context.route("**/api/v1/wells/registry/mine", (route) => route.fulfill({ json: [registry, { ...registry, id: "well-2", name: "Otro pozo", codigoObra: "OB-2" }] }));
  await context.route("**/api/v1/wells/registry/writable", (route) => route.fulfill({ json: ["well-1", "well-2"] }));
  await context.route("**/api/v1/wells/groundwater-measurements", (route) => route.fulfill({ json: [1, 2].map((id) => ({ wellId: `well-${id}`, name: `Pozo ${id}`, lat: -27.3, lng: -70.5,
    groundwaterMeasurement: { measurementDate: "2026-10-09", measurementTime: "12:00:00", waterTableDepth: 22, source: "manual" } })) }));
  await context.route("**/api/v1/wells/groundwater-measurements/history?**", (route) => route.fulfill({ json: { well_id: "well-1", resolution: "native", points: [] } }));
  let submissions = 0;
  let releaseLateError: (() => Promise<void>) | undefined;
  await context.route("**/api/v1/wells/groundwater-measurements/batch/preview", (route) => route.fulfill({ json: noChanges(route) }));
  await context.route(batchUrl, (route) => {
    submissions++;
    if (submissions === 4) return new Promise<void>((resolve) => {
      releaseLateError = async () => {
        await route.fulfill({ status: 422, json: { detail: { errors: [{ row: 1, field: "ph", code: "invalid" }], totalErrors: 1 } } });
        resolve();
      };
    });
    return submissions === 1
      ? route.fulfill({ status: 422, json: { detail: { errors: [{ row: 2, field: "ph", code: "invalid" }], totalErrors: 60 } } })
      : submissions === 2 ? route.fulfill({ status: 500, json: { detail: "Unavailable" } })
      : route.fulfill({ json: { insertedCount: 2, skippedCount: 0 } });
  });
  await signIn(page, false);
  await page.getByRole("button", { name: "Pozos", exact: true }).click();
  await page.getByRole("button", { name: "Agregar medición", exact: true }).click();
  const ExcelJS = (await import("exceljs")).default;
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Mediciones");
  sheet.addRow(["Fecha y hora", "RUT de quien mide", "Caudal", "Totalizador", "Observaciones", "pH"]);
  sheet.getRow(3).values = ["01/01/2026 10:30", "12345678-5", 3, 100, "Primera", 7];
  sheet.getRow(8).values = ["01/01/2026 11:30", "12345678-5", 4, 101, "Segunda", 7];
  const upload = page.getByLabel("Planilla Excel de mediciones", { exact: true });
  const wellSelect = page.getByLabel("Pozo para la carga", { exact: true });
  await wellSelect.selectOption("well-1");
  await upload.setInputFiles({ name: "mediciones.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(await workbook.xlsx.writeBuffer()) });
  await page.getByRole("button", { name: "Cargar mediciones", exact: true }).click();
  await expect(page.locator(".csv-upload-box [role=alert]")).toContainText("Fila 8, «pH»");
  await expect(page.getByText("El archivo incluye 1 de 60 errores", { exact: false })).toBeVisible();
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "Descargar Excel con observaciones", exact: true }).click();
  const download = await pending;
  const annotated = new ExcelJS.Workbook();
  await annotated.xlsx.readFile((await download.path())!);
  const marked = annotated.getWorksheet("Mediciones")!;
  expect(marked.getCell("G3").value).toBeNull();
  expect(marked.getCell("G8").text).toContain("pH");
  expect(marked.getCell("E8").value).toBe("Segunda");
  expect(JSON.stringify(marked.getCell("G1").note)).toContain("60 errores");
  expect(annotated.getWorksheet("Revisión de validación CAS")!.getCell("B3").text).toContain("60 errores");
    await openWell(page, "Otro pozo");
  await page.getByRole("button", { name: "Agregar medición", exact: true }).click();
  await expect(wellSelect).toHaveValue("well-2");
  await expect(page.getByRole("button", { name: "Descargar Excel con observaciones", exact: true })).toHaveCount(0);
  await page.getByLabel("Pozo para la carga", { exact: true }).selectOption("well-1");
  marked.getCell("F8").value = 6.5;
  await upload.setInputFiles({ name: "corregidas.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(await annotated.xlsx.writeBuffer()) });
  await page.getByRole("button", { name: "Cargar mediciones", exact: true }).click();
  await expect(page.locator(".csv-upload-box [role=alert]")).toContainText("problema al confirmar la carga");
  await expect(page.getByRole("button", { name: "Descargar Excel con observaciones", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Cargar mediciones", exact: true }).click();
  await expect(page.getByText("Se cargaron 2 mediciones en el pozo Pozo guardado.", { exact: true })).toBeVisible();
  expect(submissions).toBe(3);
  await expect(page.getByRole("button", { name: "Descargar Excel con observaciones", exact: true })).toHaveCount(0);
  // An old request must not restore its errors after the user leaves and reopens Excel import.
  await upload.setInputFiles({ name: "mediciones.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(await workbook.xlsx.writeBuffer()) });
  await page.getByRole("button", { name: "Cargar mediciones", exact: true }).click();
  await expect.poll(() => Boolean(releaseLateError)).toBe(true);
  await expect(page.getByLabel("Pozo para la carga", { exact: true })).toBeDisabled();
    await openWell(page, "Pozo guardado");
  await page.getByRole("button", { name: "Agregar medición", exact: true }).click();
  const lateResponse = page.waitForResponse((response) => batchUrl.test(response.url()));
  await releaseLateError!();
  await (await lateResponse).finished();
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  await expect(page.locator(".csv-upload-box [role=alert]")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Descargar Excel con observaciones", exact: true })).toHaveCount(0);
});

test("re-uploading a workbook that changes stored values asks to confirm before overwriting", async ({ page, context }) => {
  await mockServices(context, () => false);
  const registry = { id: "well-1", name: "Pozo guardado", codigoObra: "OB-1", casId: "cas-1", casCode: "CAS", casName: "CAS", lat: -27.3, lng: -70.5, active: true };
  await context.route("**/api/v1/wells/registry/mine", (route) => route.fulfill({ json: [registry] }));
  await context.route("**/api/v1/wells/registry/writable", (route) => route.fulfill({ json: ["well-1"] }));
  await context.route("**/api/v1/wells/groundwater-measurements/history?**", (route) => route.fulfill({ json: { well_id: "well-1", resolution: "native", points: [] } }));
  await context.route("**/api/v1/wells/groundwater-measurements/batch/preview", (route) => route.fulfill({ json: {
    newCount: 1, unchangedCount: 0, changedCount: 1,
    items: [
      { row: 1, waterLevelCondition: "dynamic", status: "changed", changes: [{ field: "flowRate", previous: "3.5", new: "4.25" }] },
      { row: 2, waterLevelCondition: null, status: "new", changes: [] },
    ],
  } }));
  const saves: string[] = [];
  await context.route(batchUrl, (route) => {
    saves.push(route.request().url());
    return route.fulfill({ status: 201, json: { insertedCount: 1, skippedCount: 0, updatedCount: 1 } });
  });
  await signIn(page, false);
  await page.getByRole("button", { name: "Pozos", exact: true }).click();
  await page.getByRole("button", { name: "Agregar medición", exact: true }).click();
  const ExcelJS = (await import("exceljs")).default;
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Mediciones");
  sheet.addRow(["Fecha y hora", "RUT de quien mide", "Caudal", "Totalizador"]);
  sheet.getRow(4).values = ["01/01/2026 10:30", "12345678-5", "4,25", 100];
  sheet.getRow(6).values = ["01/01/2026 11:30", "12345678-5", 4, 101];
  const file = { name: "mediciones.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(await workbook.xlsx.writeBuffer()) };
  await page.getByLabel("Pozo para la carga", { exact: true }).selectOption("well-1");
  const upload = page.getByLabel("Planilla Excel de mediciones", { exact: true });
  await upload.setInputFiles(file);
  await page.getByRole("button", { name: "Cargar mediciones", exact: true }).click();
  const review = page.getByRole("region", { name: "Revisión antes de guardar" });
  await expect(review).toContainText("Esta planilla cambia 1 medición ya guardada.");
  await expect(review).toContainText("Fila 4 (ND), Caudal: 3,5 → 4,25");
  await expect(review).toContainText("1 nuevas · 0 sin cambios · 1 con cambios");
  expect(saves).toHaveLength(0);
  await review.getByRole("button", { name: "Cancelar", exact: true }).click();
  await expect(review).toHaveCount(0);
  expect(saves).toHaveLength(0);
  await upload.setInputFiles(file);
  await page.getByRole("button", { name: "Cargar mediciones", exact: true }).click();
  await review.getByRole("button", { name: "Confirmar y guardar cambios", exact: true }).click();
  await expect(page.getByText("Se cargaron 1 mediciones en el pozo Pozo guardado. Se actualizó 1 medición ya guardada.", { exact: true })).toBeVisible();
  await expect(review).toHaveCount(0);
  expect(saves).toHaveLength(1);
  expect(saves[0]).toContain("overwrite=true");
});

test("a water sample far from its visit is saved only after the user confirms it", async ({ page, context }) => {
  await mockServices(context, () => false);
  const registry = { id: "well-1", name: "Pozo guardado", codigoObra: "OB-1", casId: "cas-1", casCode: "CAS", casName: "CAS", lat: -27.3, lng: -70.5, active: true };
  await context.route("**/api/v1/wells/registry/mine", (route) => route.fulfill({ json: [registry] }));
  await context.route("**/api/v1/wells/registry/writable", (route) => route.fulfill({ json: ["well-1"] }));
  await context.route("**/api/v1/wells/groundwater-measurements/history?**", (route) => route.fulfill({ json: { well_id: "well-1", resolution: "native", points: [] } }));
  await context.route("**/api/v1/wells/groundwater-measurements/batch/preview", (route) => route.fulfill({ json: noChanges(route) }));
  const saves: { measurements: { groundwaterMeasurement: Record<string, unknown> }[] }[] = [];
  await context.route(batchUrl, (route) => {
    saves.push(route.request().postDataJSON());
    return route.fulfill({ status: 201, json: { insertedCount: 1, skippedCount: 0, updatedCount: 0 } });
  });
  await signIn(page, false);
  await page.getByRole("button", { name: "Pozos", exact: true }).click();
  await page.getByRole("button", { name: "Agregar medición", exact: true }).click();
  const ExcelJS = (await import("exceljs")).default;
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Hoja2");
  sheet.addRow(["Año", "Mes", "Dia", "Hora", "ND(m)", "Rut de quien mide", "Fecha-Hora calidad de agua", "pH"]);
  sheet.addRow([2026, 3, 11, null, 4.1, "12.345.678-5", new Date("2025-03-24T14:35:00Z"), 7.1]);
  await page.getByLabel("Pozo para la carga", { exact: true }).selectOption("well-1");
  await page.getByLabel("Planilla Excel de mediciones", { exact: true }).setInputFiles({ name: "pozo.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(await workbook.xlsx.writeBuffer()) });
  await page.getByRole("button", { name: "Cargar mediciones", exact: true }).click();
  const review = page.getByRole("region", { name: "Revisión antes de guardar" });
  await expect(review).toContainText("Revisa este dato antes de guardar.");
  await expect(review).toContainText("Fila 2, «Fecha-Hora calidad de agua»: La muestra de calidad (24-03-2025) está a 352 días de la visita (11-03-2026).");
  expect(saves).toHaveLength(0);
  await review.getByRole("button", { name: "Guardar de todos modos", exact: true }).click();
  await expect(page.getByText("Se cargaron 1 mediciones en el pozo Pozo guardado.", { exact: true })).toBeVisible();
  expect(saves).toHaveLength(1);
  expect(saves[0].measurements[0].groundwaterMeasurement.qualitySampledAt).toBe("2025-03-24T14:35:00");
});

test("the well registry lists every well with search and paging", async ({ page, context }) => {
  await mockServices(context, () => false);
  await context.route("**/api/v1/wells/admin/me", (route) => route.fulfill({ json: { canViewWells: true, canAddMeasurements: true, canCreateWells: true, canManageWells: true, canManageCas: false } }));
  await context.route("**/api/v1/wells/groundwater-measurements/history?**", (route) => route.fulfill({ json: { well_id: "well-1", resolution: "native", points: [] } }));
  const wells = Array.from({ length: 38 }, (_, index) => ({
    id: `well-${index + 1}`, name: index === 36 ? "Santa Rosa 2" : `Pozo ${index + 1}`, codigoObra: index === 36 ? null : `OB-${index + 1}`,
    casId: "cas-1", casCode: "CAS2", casName: "Copiapó", lat: -27.3, lng: -70.5, active: true,
  }));
  await context.route("**/api/v1/wells/registry/mine", (route) => route.fulfill({ json: wells }));
  await context.route("**/api/v1/wells/registry/writable", (route) => route.fulfill({ json: wells.map((well) => well.id) }));
  await context.route("**/api/v1/wells/cas/mine", (route) => route.fulfill({ json: [{ id: "cas-1", code: "CAS2", name: "Copiapó", active: true }] }));
  await signIn(page, false);
  await page.getByRole("button", { name: "Pozos", exact: true }).click();
  await page.getByRole("button", { name: "Administrar pozos", exact: true }).click();
  const rows = page.locator(".registry-row");
  await expect(rows).toHaveCount(20);
  await expect(page.getByText("Mostrando 20 de 38 pozos.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Mostrar 18 más", exact: true }).click();
  await expect(rows).toHaveCount(38);
  await expect(page.getByRole("button", { name: /Mostrar \d+ más/ })).toHaveCount(0);
  const search = page.getByLabel("Buscar pozo", { exact: true });
  await search.fill("santa ROSA sin codigo");
  await expect(rows).toHaveCount(1);
  await expect(page.getByText("Mostrando 1 de 1 pozo (de 38 en total).", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Editar pozo Santa Rosa 2", exact: true })).toBeVisible();
  await search.fill("ob-12");
  await expect(rows).toHaveCount(1);
  await search.fill("no existe");
  await expect(rows).toHaveCount(0);
  await expect(page.getByText("Ningún pozo coincide con la búsqueda.", { exact: true })).toBeVisible();
});

test("well record shows photos one at a time and the information folder only when linked", async ({ page, context }) => {
  await mockServices(context, () => false);
  // A technical admin who records measurements in well-1 only.
  await context.route("**/api/v1/wells/admin/me", (route) => route.fulfill({ json: { canViewWells: true, canAddMeasurements: true, canCreateWells: true, canManageWells: false, canManageCas: false } }));
  await context.route("**/api/v1/wells/groundwater-measurements", (route) => route.fulfill({ json: ["Los Loros", "Toledo"].map((name, index) => ({
    wellId: `well-${index + 1}`, name, lat: -27.3 - index / 10, lng: -70.5,
    groundwaterMeasurement: { measurementDate: "2026-10-09", measurementTime: "12:00:00", waterTableDepth: 22, source: "manual" } })) }));
  await context.route("**/api/v1/wells/groundwater-measurements/history?**", (route) => route.fulfill({ json: { well_id: "well-1", resolution: "native", points: [] } }));
  const folder = "https://drive.google.com/drive/folders/los-loros";
  const base = { casId: "cas-1", casCode: "CAS", casName: "CAS", lng: -70.5, active: true };
  await context.route("**/api/v1/wells/registry/mine", (route) => route.fulfill({ json: [
    { ...base, id: "well-1", name: "Los Loros", codigoObra: "OB-1", lat: -27.3, externalFolderUrl: folder },
    { ...base, id: "well-2", name: "Toledo", codigoObra: "OB-2", lat: -27.4, externalFolderUrl: null },
  ] }));
  await context.route("**/api/v1/wells/registry/writable", (route) => route.fulfill({ json: ["well-1"] }));
  const photo = (id: string, originalFilename: string) => ({ id, wellId: "well-1", originalFilename, title: originalFilename.replace(/\.[^.]+$/, ""),
    contentType: "image/jpeg", url: `https://signed.example.test/${id}`, createdAt: "2026-10-09T12:00:00Z" });
  let photos = [photo("p1", "Vista general.jpg"), photo("p2", "Caseta y tablero.jpg"), photo("p3", "Caudalímetro instalado.png")];
  const uploads: string[] = [];
  const deletes: string[] = [];
  const renames: { id: string; title: string }[] = [];
  await context.route("**/api/v1/wells/registry/well-1/photos", async (route) => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataBuffer()?.toString("latin1") ?? "";
      uploads.push(body);
      photos = [...photos, photo("p4", "Boca del pozo.png")];
      return route.fulfill({ status: 201, json: photos.at(-1) });
    }
    return route.fulfill({ json: photos });
  });
  await context.route("**/api/v1/wells/registry/well-1/photos/*", (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-1)!;
    if (route.request().method() === "PATCH") {
      const { title } = route.request().postDataJSON() as { title: string };
      renames.push({ id, title });
      photos = photos.map((item) => (item.id === id ? { ...item, title, originalFilename: `${title}.jpg` } : item));
      return route.fulfill({ json: photos.find((item) => item.id === id) });
    }
    expect(route.request().method()).toBe("DELETE");
    deletes.push(id);
    photos = photos.filter((item) => item.id !== id);
    return route.fulfill({ status: 204 });
  });
  await signIn(page, false);
  await page.getByRole("button", { name: "Pozos", exact: true }).click();

  await openWell(page, "Los Loros");
  const folderLink = page.getByRole("link", { name: "Carpeta de información", exact: true });
  await expect(folderLink).toHaveAttribute("href", folder);
  await expect(folderLink).toHaveAttribute("target", "_blank");
  const carousel = page.locator(".well-photos");
  await expect(carousel.locator(".well-photo-counter")).toHaveText("1 / 3");
  await expect(carousel.locator(".well-photo-caption strong")).toHaveText("Vista general");
  await expect(carousel.locator(".well-photo-frame img")).toHaveCount(1);
  await carousel.getByRole("button", { name: "Foto anterior" }).click();
  await expect(carousel.locator(".well-photo-counter")).toHaveText("3 / 3");
  await expect(carousel.locator(".well-photo-caption strong")).toHaveText("Caudalímetro instalado");
  await carousel.getByRole("button", { name: "Foto siguiente" }).click();
  await carousel.getByRole("button", { name: "Foto siguiente" }).click();
  await expect(carousel.locator(".well-photo-caption strong")).toHaveText("Caseta y tablero");

  // Changing the title keeps the photo and its position.
  await carousel.getByRole("button", { name: "Cambiar título de la foto" }).click();
  const titleInput = carousel.getByRole("textbox", { name: "Título de la foto" });
  await expect(titleInput).toHaveValue("Caseta y tablero");
  await titleInput.fill("Cambiado");
  await titleInput.press("Escape");
  await expect(carousel.locator(".well-photo-caption strong")).toHaveText("Caseta y tablero");
  await carousel.getByRole("button", { name: "Cambiar título de la foto" }).click();
  await titleInput.fill("   ");
  await carousel.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(carousel.getByRole("alert")).toHaveText("Escribe un título para la foto.");
  await titleInput.fill("  Caseta   norte ");
  await titleInput.press("Enter");
  await expect(carousel.locator(".well-photo-caption strong")).toHaveText("Caseta norte");
  await expect(carousel.locator(".well-photo-counter")).toHaveText("2 / 3");
  expect(renames).toEqual([{ id: "p2", title: "Caseta norte" }]);

  await carousel.getByRole("button", { name: "Eliminar esta foto" }).click();
  const dialog = page.getByRole("dialog", { name: "¿Eliminar esta foto?" });
  await dialog.getByRole("button", { name: "Cancelar", exact: true }).click();
  expect(deletes).toEqual([]);
  await carousel.getByRole("button", { name: "Eliminar esta foto" }).click();
  await dialog.getByRole("button", { name: "Eliminar foto", exact: true }).click();
  await expect(carousel.locator(".well-photo-counter")).toHaveText(/ \/ 2$/);
  expect(deletes).toEqual(["p2"]);

  await carousel.locator('input[type="file"]').setInputFiles({ name: "Boca del pozo.png", mimeType: "image/png", buffer: Buffer.from("\x89PNG\r\n\x1a\nfake", "latin1") });
  await expect(carousel.getByText("Se subió 1 foto.", { exact: true })).toBeVisible();
  await expect(carousel.locator(".well-photo-counter")).toHaveText("3 / 3");
  await expect(carousel.locator(".well-photo-caption strong")).toHaveText("Boca del pozo");
  expect(uploads).toHaveLength(1);
  expect(uploads[0]).toContain('filename="Boca del pozo.png"');
  await carousel.locator('input[type="file"]').setInputFiles({ name: "animacion.gif", mimeType: "image/gif", buffer: Buffer.from("GIF89a") });
  await expect(carousel.getByRole("alert")).toContainText("animacion.gif: solo se aceptan fotos JPG, PNG o WebP.");
  expect(uploads).toHaveLength(1);

  // Without write access or a link: photos can only be seen, and there is no folder button.
  await openWell(page, "Toledo");
  await expect(page.getByText("Este pozo aún no tiene fotos", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Subir fotos" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Carpeta de información" })).toHaveCount(0);
});

test("clearing the work code of a well with telemetry asks for confirmation", async ({ page, context }) => {
  await mockServices(context, () => false);
  await context.route("**/api/v1/wells/admin/me", (route) => route.fulfill({ json: { canViewWells: true, canAddMeasurements: true, canCreateWells: true, canManageWells: true, canManageCas: false } }));
  await context.route("**/api/v1/wells/groundwater-measurements/history?**", (route) => route.fulfill({ json: { well_id: "well-1", resolution: "native", points: [] } }));
  const registry = { id: "well-1", name: "Santa Rosa 2", codigoObra: "OB-9999-111", casId: "cas-1", casCode: "CAS", casName: "CAS", lat: -27.3, lng: -70.5, active: true, utmEasting: 350000, utmNorthing: 6970000,
    waterRights: [{ holderName: "Titular derecho", holderRut: "12345678-5", authorizedFlowRate: 2, authorizedVolume: 100 }] };
  await context.route("**/api/v1/wells/registry/mine", (route) => route.fulfill({ json: [registry] }));
  await context.route("**/api/v1/wells/registry/writable", (route) => route.fulfill({ json: ["well-1"] }));
  await context.route("**/api/v1/wells/cas/mine", (route) => route.fulfill({ json: [{ id: "cas-1", code: "CAS", name: "CAS", active: true }] }));
  const puts: { url: string; body: Record<string, unknown> }[] = [];
  const message = "El pozo recibe telemetría con el código de obra OB-9999-111 (último dato: 21-12-2026 06:00). Si lo vas a borrar, los envíos con ese código serán rechazados hasta que el proveedor use el nuevo.";
  await context.route(/\/api\/v1\/wells\/registry\/well-1(\?.*)?$/, (route) => {
    const body = route.request().postDataJSON();
    puts.push({ url: route.request().url(), body });
    if (!route.request().url().includes("confirmWorkCodeChange=true")) {
      return route.fulfill({ status: 409, json: { detail: { code: "work_code_in_use", workCode: "OB-9999-111", lastTelemetry: "2026-12-21T06:00", message } } });
    }
    return route.fulfill({ json: { ...registry, ...body } });
  });
  await signIn(page, false);
  await page.getByRole("button", { name: "Pozos", exact: true }).click();
  await page.getByRole("button", { name: "Administrar pozos", exact: true }).click();
  await page.getByRole("button", { name: "Editar pozo Santa Rosa 2" }).click();
  await page.getByLabel(/^Código de obra/).fill("");
  await page.getByRole("button", { name: "Guardar cambios", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "¿Cambiar el código de obra de un pozo con telemetría?" });
  await expect(dialog).toContainText(message);
  await dialog.getByRole("button", { name: "Cancelar", exact: true }).click();
  await expect(page.getByText("No se guardaron los cambios. El código de obra se mantiene.", { exact: true })).toBeVisible();
  expect(puts).toHaveLength(1);

  await page.getByRole("button", { name: "Guardar cambios", exact: true }).click();
  await dialog.getByRole("button", { name: "Cambiar de todos modos", exact: true }).click();
  await expect(page.getByText("Pozo Santa Rosa 2 actualizado.", { exact: true })).toBeVisible();
  expect(puts).toHaveLength(3);
  expect(puts[2].url).toContain("confirmWorkCodeChange=true");
  expect(puts[2].body.codigoObra).toBeNull();
});

test("well creation shows distinct diagnostics for API responses and a missing response", async ({ page, context }) => {
  await mockServices(context, () => false);
  await context.route("**/api/v1/wells/cas/mine", (route) => route.fulfill({ json: [{ id: "cas-1", code: "CAS", name: "Comunidad de prueba", active: true }] }));
  await context.route("**/api/v1/wells/groundwater-measurements/history?**", (route) => route.fulfill({ json: { well_id: "well-1", resolution: "native", points: [] } }));

  type DiagnosticLog = { diagnosticId: string; method: string; route: string; status: number | null; cause: string };
  const logs: DiagnosticLog[] = [];
  page.on("console", async (message) => {
    if (message.type() === "warning" && message.text().startsWith("well_creation")) {
      logs.push(await message.args()[1].jsonValue() as DiagnosticLog);
    }
  });
  const diagnostics: string[] = [];
  const outcomes = [401, 403, 409, 422, 503, 201, null];
  await context.route("**/api/v1/wells/registry", async (route) => {
    expect(route.request().method()).toBe("POST");
    const diagnosticId = (await route.request().allHeaders())["x-diagnostic-id"];
    expect(diagnosticId).toMatch(/^[a-f0-9-]{36}$/);
    const outcome = outcomes[diagnostics.length];
    diagnostics.push(diagnosticId);
    if (outcome === null) return route.abort("failed");
    return route.fulfill({
      status: outcome,
      headers: { "X-Diagnostic-ID": diagnosticId },
      json: outcome === 201
        ? { id: "well-2", name: "Pozo de prueba", casCode: "CAS", casName: "Comunidad de prueba" }
        : { detail: outcome === 422
          ? [
            { loc: ["body", "lat"], msg: "raw confidential detail", type: "float_parsing" },
            { loc: ["body", "waterRights", 0, "authorizedVolume"], msg: "raw confidential detail", type: "decimal_parsing" },
          ]
          : "raw confidential detail" },
    });
  });

  await signIn(page, false);
  await page.getByRole("button", { name: "Pozos", exact: true }).click();
  await page.getByRole("button", { name: "Administrar pozos", exact: true }).click();
  const form = page.locator(".registry-editor-form");
  const submit = form.getByRole("button", { name: "Crear pozo", exact: true });
  await expect(form.getByRole("combobox", { name: "CAS *", exact: true })).toHaveValue("cas-1");
  const fillRequired = async () => {
    await form.getByLabel("Nombre *", { exact: true }).fill("Pozo de prueba");
    await form.getByLabel("Código de obra (opcional)", { exact: true }).fill("OB-1");
    await form.getByLabel("Latitud *", { exact: true }).fill("-27.3");
    await form.getByLabel("Longitud *", { exact: true }).fill("-70.5");
    await form.getByLabel("Caudal autorizado (L/s) *", { exact: true }).fill("10");
    await form.getByLabel("Volumen anual autorizado (m³/año) *", { exact: true }).fill("50");
    await form.getByLabel("Nombre del titular *", { exact: true }).fill("Titular de prueba");
    await form.getByLabel("RUT del titular *", { exact: true }).fill("12345678-5");
  };
  await fillRequired();
  const failures = [
    { status: 401, cause: "invalid_session", message: /No pudimos validar tu sesión/ },
    { status: 403, cause: "permission_denied", message: /no tiene permiso para crear pozos/ },
    { status: 409, cause: "duplicate_work_code", message: /código de obra ya está registrado/ },
    { status: 422, cause: "invalid_fields", message: /Latitud, Derecho de aprovechamiento 1 \(Volumen anual autorizado\)/ },
    { status: 503, cause: "service_error", message: /El servicio devolvió un error/ },
  ];

  for (const [index, failure] of failures.entries()) {
    await submit.click();
    const alert = form.getByRole("alert");
    await expect(alert).toContainText(failure.message);
    await expect(alert).toContainText(`Referencia de diagnóstico: ${diagnostics[index]}`);
    await expect(alert).not.toContainText("raw confidential detail");
    await expect.poll(() => logs[index]).toEqual({
      diagnosticId: diagnostics[index],
      method: "POST",
      route: "/api/v1/wells/registry",
      status: failure.status,
      cause: failure.cause,
    });
    await expect(form.getByLabel("Nombre *", { exact: true })).toHaveValue("Pozo de prueba");
  }

  await submit.click();
  await expect(form.getByRole("status")).toContainText("Pozo Pozo de prueba asociado a CAS.");
  await expect(form.getByLabel("Nombre *", { exact: true })).toHaveValue("");
  expect(logs).toHaveLength(5);

  await fillRequired();
  await submit.click();
  const networkError = page.getByRole("alert").filter({ hasText: "No recibimos respuesta" });
  await expect(networkError).toContainText(`Referencia de diagnóstico: ${diagnostics[6]}`);
  await expect.poll(() => logs[5]).toEqual({
    diagnosticId: diagnostics[6],
    method: "POST",
    route: "/api/v1/wells/registry",
    status: null,
    cause: "no_response",
  });
  expect(new Set(diagnostics).size).toBe(7);
});

test("manual recorder directory shares entries and remembers each signed-in user's choice", async ({ page, context }) => {
  let actor = "writer-a";
  const writer = () => ({ id: actor, email: `${actor}@example.test`, name: actor, role: "technical_admin" });
  await mockServices(context, () => false, false, false, writer);
  const entry = { id: "well-1", name: "Pozo guardado", codigoObra: "OB-1", casId: "cas-1",
    casCode: "CAS", casName: "CAS", lat: -27.3, lng: -70.5, active: true };
  await context.route("**/api/v1/wells/registry/mine", (route) => route.fulfill({ json: [entry] }));
  await context.route("**/api/v1/wells/registry/writable", (route) => route.fulfill({ json: [entry.id] }));
  await context.route("**/api/v1/wells/groundwater-measurements/history?**", (route) =>
    route.fulfill({ json: { well_id: entry.id, resolution: "native", points: [] } }),
  );
  const people: Array<{ id: string; name: string; rut: string }> = [];
  let registrations = 0;
  await context.route("**/api/v1/wells/measurement-recorders", (route) => {
    const bearer = route.request().headers().authorization!.replace("Bearer ", "");
    expect(JSON.parse(Buffer.from(bearer.split(".")[1], "base64url").toString()).sub).toBe(actor);
    if (route.request().method() === "GET") return route.fulfill({ json: people });
    registrations++;
    const { name, rut } = route.request().postDataJSON();
    const existing = people.find((person) => person.rut === rut);
    if (existing) return route.fulfill({ json: existing });
    const created = { id: `recorder-${people.length + 1}`, name, rut };
    people.push(created);
    return route.fulfill({ json: created });
  });
  let submittedRut: string | undefined;
  await context.route("**/api/v1/wells/groundwater-measurements", (route) => {
    if (route.request().method() === "GET") return route.fallback();
    submittedRut = route.request().postDataJSON().credentials.userRut;
    return route.fulfill({ status: 201, json: {} });
  });

  const openEntry = async () => {
    await page.getByRole("button", { name: "Pozos", exact: true }).click();
    await page.getByRole("button", { name: "Agregar medición", exact: true }).click();
    await expect(page.getByLabel("Registrado por *")).toBeEnabled();
  };
  await signIn(page, false, writer());
  await openEntry();
  const recorder = page.getByLabel("Registrado por *");
  const saveMeasurement = page.getByRole("button", { name: "Guardar medicion individual" });
  await expect(recorder).toHaveValue("");
  await expect(saveMeasurement).toBeDisabled();

  const openAdd = async (name: string, rut: string) => {
    await page.getByRole("button", { name: "+ Agregar persona", exact: true }).click();
    const modal = page.getByRole("dialog", { name: "Agregar persona" });
    await modal.getByLabel("Nombre", { exact: true }).fill(name);
    await modal.getByLabel("RUT", { exact: true }).fill(rut);
    return modal;
  };
  const invalid = await openAdd("Ana Pérez", "12.345.678-0");
  await invalid.getByRole("button", { name: "Guardar persona" }).click();
  await expect(invalid.getByRole("alert")).toContainText("dígito verificador");
  expect(registrations).toBe(0);
  await invalid.getByLabel("RUT", { exact: true }).fill("12.345.678-5");
  await invalid.getByRole("button", { name: "Guardar persona" }).click();
  await expect(recorder).toHaveValue("recorder-1");
  await expect(recorder.locator("option:checked")).toHaveText("Ana Pérez · 12345678-5");

  await page.getByRole("combobox", { name: /^Pozo \*/ }).selectOption(entry.id);
  await page.getByLabel("Caudal", { exact: true }).fill("2.5");
  await page.getByLabel("Totalizador", { exact: true }).fill("100");
  const conductivity = page.getByLabel("Conductividad (µS/cm)", { exact: true });
  await conductivity.fill("1.877");
  await saveMeasurement.click();
  const lowConductivity = page.getByRole("dialog", { name: "Revisa la conductividad" });
  await expect(lowConductivity).toContainText("1,877 µS/cm, muy baja");
  await lowConductivity.getByRole("button", { name: "Cancelar", exact: true }).click();
  await expect(conductivity).toHaveValue("1.877");
  expect(submittedRut).toBeUndefined();
  await saveMeasurement.click();
  await lowConductivity.getByRole("button", { name: "Guardar de todos modos", exact: true }).click();
  await expect.poll(() => submittedRut).toBe("12345678-5");

  await page.getByRole("button", { name: "Cerrar sesión", exact: true }).click();
  await expect(page.getByRole("button", { name: "Iniciar sesión", exact: true })).toBeVisible();
  actor = "writer-b";
  await signIn(page, false, writer());
  await openEntry();
  await expect(recorder).toHaveValue("");
  const search = page.getByLabel("Buscar por nombre o RUT", { exact: true });
  await search.fill("perez");
  await expect(recorder.getByRole("option", { name: /Ana Pérez/ })).toHaveCount(1);
  await search.fill("12.345.678");
  await expect(recorder.getByRole("option", { name: /Ana Pérez/ })).toHaveCount(1);

  const duplicate = await openAdd("Nombre alternativo", "123456785");
  await duplicate.getByRole("button", { name: "Guardar persona" }).click();
  await expect(recorder).toHaveValue("recorder-1");
  await expect(recorder.locator("option:checked")).toHaveText("Ana Pérez · 12345678-5");

  const second = await openAdd("Beatriz", "6.000.000-k");
  await second.getByRole("button", { name: "Guardar persona" }).click();
  await expect(recorder).toHaveValue("recorder-2");
  expect(people).toHaveLength(2);

  await page.getByRole("button", { name: "Cerrar sesión", exact: true }).click();
  await expect(page.getByRole("button", { name: "Iniciar sesión", exact: true })).toBeVisible();
  actor = "writer-a";
  await signIn(page, false, writer());
  await openEntry();
  await expect(recorder).toHaveValue("recorder-1");
  await expect(recorder.getByRole("option", { name: "Beatriz · 6000000-K" })).toHaveCount(1);

  await page.reload();
  await openEntry();
  await expect(recorder).toHaveValue("recorder-1");
});

/** Changes the served service worker, as a new deployment would, and restores it afterwards. */
async function withNewVersion(run: () => Promise<void>) {
  const swPath = "dist/sw.js";
  const original = readFileSync(swPath, "utf8");
  appendFileSync(swPath, `\n// nueva versión ${Date.now()}`);
  try {
    await run();
  } finally {
    writeFileSync(swPath, original);
  }
}

const updateBanner = "Hay una versión nueva de la plataforma.";
const waitingWorker = (page: Page) => page.evaluate(() => navigator.serviceWorker.getRegistration().then((registration) => Boolean(registration?.waiting)));

test("opening the app after a deployment loads the new version without asking", async ({ page, context }) => {
  await mockServices(context, () => false);
  // Counts real document loads; in-app route changes do not.
  await page.addInitScript(() => sessionStorage.setItem("loads", String(Number(sessionStorage.getItem("loads") ?? 0) + 1)));
  const loads = () => page.evaluate(() => Number(sessionStorage.getItem("loads"))).catch(() => 0);
  await page.goto("./");
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  expect(await loads()).toBe(1);
  await withNewVersion(async () => {
    await page.reload();
    // The reload finds the new version; the app reloads itself onto it.
    await expect.poll(loads, { timeout: 15_000 }).toBe(3);
    await expect.poll(() => waitingWorker(page)).toBe(false);
    await expect(page.getByText(updateBanner)).toHaveCount(0);
  });
});

test("a deployment found while the user works is announced and applied only on request", async ({ page, context }) => {
  await mockServices(context, () => false);
  await page.goto("./");
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await page.mouse.click(5, 5);
  await page.evaluate(() => { (window as Window & { workInProgress?: boolean }).workInProgress = true; });
  await withNewVersion(async () => {
    await page.evaluate(() => navigator.serviceWorker.getRegistration().then((registration) => registration?.update()));
    await expect(page.getByText(updateBanner)).toBeVisible({ timeout: 15_000 });
    // Nothing reloaded: the user's work is still on the page.
    expect(await page.evaluate(() => (window as Window & { workInProgress?: boolean }).workInProgress)).toBe(true);
    await page.getByRole("button", { name: "Actualizar ahora" }).click();
    // While the page reloads, evaluate fails; keep waiting until the new page answers.
    await expect.poll(() => page.evaluate(() => (window as Window & { workInProgress?: boolean }).workInProgress ?? false).catch(() => true), { timeout: 15_000 }).toBe(false);
    await expect.poll(() => waitingWorker(page)).toBe(false);
    await expect(page.getByText(updateBanner)).toHaveCount(0);
  });
});
