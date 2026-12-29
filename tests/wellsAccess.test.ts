import assert from "node:assert/strict";
import test from "node:test";
import { resolveWellsAccess } from "../src/features/wells/wellsAccess";

const user = { signedIn: true, hasSession: true, role: "cas_user", canViewWells: true, failed: false };

test("signed-out visitors and public users never get the wells view", () => {
  assert.equal(resolveWellsAccess({ ...user, signedIn: false }), "denied");
  assert.equal(resolveWellsAccess({ ...user, role: "public_user" }), "denied");
});

test("the API decides for everyone else", () => {
  assert.equal(resolveWellsAccess(user), "allowed");
  assert.equal(resolveWellsAccess({ ...user, canViewWells: false }), "denied");
});

test("access is unknown until the API answers, and a failure keeps the view", () => {
  assert.equal(resolveWellsAccess({ ...user, canViewWells: undefined }), "loading");
  assert.equal(resolveWellsAccess({ ...user, hasSession: false }), "loading");
  assert.equal(resolveWellsAccess({ ...user, canViewWells: undefined, failed: true }), "allowed");
  assert.equal(resolveWellsAccess({ ...user, canViewWells: false, failed: true }), "denied");
});
