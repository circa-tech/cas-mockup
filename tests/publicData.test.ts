import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { apiFetch, isPublicResource } from "../src/offline/apiFetch.ts";
import { setOfflineSession, updateOfflineState } from "../src/offline/state.ts";

const api = "https://example.test/api/v1";
const originalFetch = globalThis.fetch;
const originalWindow = globalThis.window;

beforeEach(() => {
  Object.assign(globalThis, { window: { location: { origin: "https://example.test" }, setTimeout } });
  setOfflineSession(null);
  updateOfflineState({ online: true });
});
afterEach(() => {
  mock.restoreAll();
  Object.assign(globalThis, { fetch: originalFetch, window: originalWindow });
});

test("only summary, sector ET, snow and weather are public", () => {
  for (const path of ["weather-stations/snapshot", "modis-snow/latest-image", "modis-snow/history?area=ae", "et-lat/std-ae", "et-lat/et-cult?sector_id=19", "et-lat/history?sector_id=19"]) {
    assert.equal(isPublicResource(`${api}/${path}`), true, path);
  }
  for (const path of ["et-lat/history?uso_id=855", "et-lat/mapa-cult", "et-lat/et-poly?uso_id=855", "et-lat/data-cuad", "et-lat/down-cuad", "wells/groundwater-measurements", "forum/threads", "admin/users"]) {
    assert.equal(isPublicResource(`${api}/${path}`), false, path);
  }
});

test("a visitor reads public data without a credential", async () => {
  const fetch = mock.fn(async (_url: string, _init: RequestInit) => Response.json({ stations: [] }));
  Object.assign(globalThis, { fetch });
  // Services build the header from a null token; it must never be sent.
  await apiFetch(`${api}/weather-stations/snapshot`, { headers: { Authorization: "Bearer null" } });
  assert.equal(new Headers(fetch.mock.calls[0].arguments[1].headers).has("Authorization"), false);
});

test("a visitor cannot request private data or write", async () => {
  const fetch = mock.fn(async () => Response.json({}));
  Object.assign(globalThis, { fetch });
  await assert.rejects(apiFetch(`${api}/et-lat/history?uso_id=855`));
  await assert.rejects(apiFetch(`${api}/wells/groundwater-measurements`));
  await assert.rejects(apiFetch(`${api}/weather-stations/snapshot`, { method: "POST" }));
  assert.equal(fetch.mock.callCount(), 0);
});
