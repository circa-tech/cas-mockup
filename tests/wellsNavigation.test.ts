import assert from "node:assert/strict";
import { test } from "node:test";
import { parentWellsRoute, readWellsRoute, wellsRouteHash, type WellsRoute } from "../src/features/wells/wellsNavigation.ts";
import { buildWellListItems, filterWellListItems, groupBySubsector, NO_SUBSECTOR, subsectorOptions } from "../src/features/wells/wellSelection.ts";
import { missingFieldCount, wellRecordGroups } from "../src/features/wells/wellRecordFields.ts";
import type { WellMapPoint } from "../src/data/mockupData.ts";
import type { WellRegistryEntry } from "../src/services/wellsApi.ts";

test("well routes round-trip through the hash", () => {
  const routes: WellsRoute[] = [
    { screen: "list" },
    { screen: "detail", wellId: "well 1/á" },
    { screen: "measurement", wellId: null },
    { screen: "measurement", wellId: "well-1" },
    { screen: "admin", wellId: null },
    { screen: "admin", wellId: "well-2" },
  ];
  for (const route of routes) assert.deepEqual(readWellsRoute(wellsRouteHash(route)), route);
  assert.equal(wellsRouteHash({ screen: "detail", wellId: "abc" }), "#pozo=abc");
});

test("hashes from other views are not well routes", () => {
  assert.equal(readWellsRoute(""), null);
  assert.equal(readWellsRoute("#content"), null);
  assert.equal(readWellsRoute("#registro=token"), null);
  assert.equal(readWellsRoute("#pozo="), null);
  assert.deepEqual(readWellsRoute("#pozos=desconocido"), { screen: "list" });
});

test("back from a form returns to the well it was opened from", () => {
  assert.deepEqual(parentWellsRoute({ screen: "measurement", wellId: "w" }), { screen: "detail", wellId: "w" });
  assert.deepEqual(parentWellsRoute({ screen: "admin", wellId: null }), { screen: "list" });
  assert.deepEqual(parentWellsRoute({ screen: "detail", wellId: "w" }), { screen: "list" });
});

const point = (id: string, name: string): WellMapPoint => ({
  id, name, lat: -27.3, lng: -70.5, lastUpdate: "2026-10-09T12:00:00Z", sourceType: "manual", status: "fresh",
  aquiferSector: "", levelSeries: [], provider: "",
  latestStaticLevel: { value: 10, measuredAt: "2026-10-08T12:00:00Z" },
  latestDynamicLevel: { value: 12, measuredAt: "2026-10-09T12:00:00Z" },
});
const entry = (id: string, extra: Partial<WellRegistryEntry> = {}): WellRegistryEntry => ({
  id, name: id, active: true, casCode: "CAS", casId: "cas-1", casName: "CAS Copiapó", codigoObra: null,
  createdAt: "", updatedAt: "", lat: -27.3, lng: -70.5, ...extra,
});

test("search covers name, titular and work code, and combines with the subsector filter", () => {
  const items = buildWellListItems(
    [point("w1", "Pozo Los Loros"), point("w2", "Pozo Toledo"), point("OB-9", "Pozo El Bodegón")],
    [
      entry("w1", { titularName: "Agrícola Ejemplo", shacSubsector: "Subsector 10" }),
      entry("w2", { codigoObra: "OB-0302", shacSubsector: "Subsector 3" }),
      entry("reg-3", { codigoObra: "OB-9", titularName: "Comunidad Norte" }),
    ],
  );
  assert.equal(items[2].entry?.id, "reg-3", "older measurements are matched by work code");
  assert.equal(items[0].level?.value, 12, "the newest level reading wins");
  const names = (query: string, subsectors: string[] = []) =>
    filterWellListItems(items, query, subsectors).map((item) => item.well.name);
  assert.deepEqual(names("agricola"), ["Pozo Los Loros"]);
  assert.deepEqual(names("ob-0302"), ["Pozo Toledo"]);
  assert.deepEqual(names("bodegon"), ["Pozo El Bodegón"]);
  assert.deepEqual(names("pozo", ["Subsector 3", NO_SUBSECTOR]), ["Pozo Toledo", "Pozo El Bodegón"]);
  assert.deepEqual(names("loros", ["Subsector 3"]), []);
  assert.deepEqual(subsectorOptions(items), ["Subsector 3", "Subsector 10", NO_SUBSECTOR]);
  assert.deepEqual(groupBySubsector(items).map((group) => [group.name, group.items.length]),
    [["Subsector 3", 1], ["Subsector 10", 1], [NO_SUBSECTOR, 1]]);
});

test("the data dialog lists every registry field and counts the missing ones", () => {
  const groups = wellRecordGroups(entry("w1", {
    name: "Pozo Los Loros", titularName: "Agrícola", pumpDepth: "68", catchmentStatus: "operativa",
    telemetryEnabled: false, waterRights: [{ holderName: "A" }, { holderName: "B", authorizedFlowRate: 2 }],
  }));
  assert.deepEqual(groups.map((group) => group.title),
    ["Identificación", "Construcción", "Ubicación", "Derechos de agua", "Instrumentos", "Contacto", "Observaciones"]);
  const value = (label: string) => groups.flatMap((group) => group.fields).find((field) => field.label === label)?.value;
  assert.equal(value("Profundidad de la bomba"), "68 m");
  assert.equal(value("Estado de la captación"), "Operativa");
  assert.equal(value("Telemetría"), "No");
  assert.equal(value("Caudal autorizado (2)"), "2 L/s");
  assert.equal(value("Observaciones"), null);
  const all = groups.flatMap((group) => group.fields);
  assert.equal(missingFieldCount(groups), all.filter((field) => field.value === null).length);
  assert.ok(missingFieldCount(groups) > 0);
});
