import assert from "node:assert/strict";
import { test } from "node:test";
import { createUpdatePolicy, UPDATE_CHECK_MIN_GAP_MS } from "../src/offline/updatePolicy.ts";

const setup = () => {
  const calls: string[] = [];
  let time = 1_000_000;
  const policy = createUpdatePolicy({
    apply: () => calls.push("apply"),
    announce: () => calls.push("announce"),
    now: () => time,
  });
  return { policy, calls, advance: (ms: number) => { time += ms; } };
};

test("a new version found before the user interacts is applied at once", () => {
  const { policy, calls } = setup();
  policy.onUpdateFound();
  assert.deepEqual(calls, ["apply"]);
});

test("a new version found while the user is working is announced, never applied", () => {
  const { policy, calls } = setup();
  policy.markInteracted();
  policy.onUpdateFound();
  assert.deepEqual(calls, ["announce"]);
});

test("returning to the tab checks for updates at most once per minimum gap", () => {
  const { policy, advance } = setup();
  assert.equal(policy.shouldCheck(), true);
  advance(UPDATE_CHECK_MIN_GAP_MS - 1);
  assert.equal(policy.shouldCheck(), false);
  advance(1);
  assert.equal(policy.shouldCheck(), true);
});

test("the periodic check always runs", () => {
  const { policy } = setup();
  assert.equal(policy.shouldCheck(), true);
  assert.equal(policy.shouldCheck(true), true);
});
