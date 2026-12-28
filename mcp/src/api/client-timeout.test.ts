import { TokenRef } from "../auth/token-ref.js";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { ApiClient } from "./client.js";

// A write that gets no answer in time may still have been saved.
// The error must say so instead of inviting a blind retry.

let app: Server;
let client: ApiClient;
let hits = 0;

before(async () => {
  app = createServer(() => {
    hits += 1; // never answers
  });
  await new Promise<void>((r) => app.listen(0, "127.0.0.1", r));
  client = new ApiClient(`http://127.0.0.1:${(app.address() as AddressInfo).port}`);
});

after(() => {
  app.closeAllConnections();
  return new Promise<void>((r) => app.close(() => r()));
});

test("a timed-out write is sent once and says the outcome is unknown", async () => {
  hits = 0;
  await assert.rejects(
    client.request("/api/x", new TokenRef("t", 0, "u"), { method: "POST", body: {}, timeout: 100 }),
    /may or may not have been saved/,
  );
  assert.equal(hits, 1);
});
