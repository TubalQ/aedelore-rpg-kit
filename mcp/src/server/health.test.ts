import { test } from "node:test";
import assert from "node:assert/strict";
import { healthBody } from "./health.js";

const base = { sessions: 2, uptime: 10, gameDataAgeMs: 500 };

test("health is ok when the contract matches the app", () => {
  assert.equal(healthBody({ ...base, contractDrift: [] }).status, "ok");
});

test("health says drift, and which lists, when the contract has drifted", () => {
  const body = healthBody({ ...base, contractDrift: ["stashKinds"] });
  assert.equal(body.status, "drift");
  assert.deepEqual(body.contractDrift, ["stashKinds"]);
});
