import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { ApiClient } from "./client.js";
import { TokenRef } from "../auth/token-ref.js";

const tok = new TokenRef("t", 0, "u");

// The retry rules were untested. A GET is retried on 5xx; a write never
// is (a 5xx after the app committed it would save it twice); a 4xx is final;
// a long error body is cut so the model gets a readable error.

let app: Server;
let client: ApiClient;
let hits: Record<string, number>;
let failuresLeft: number;

before(async () => {
  app = createServer((req, res) => {
    const key = `${req.method} ${req.url}`;
    hits[key] = (hits[key] ?? 0) + 1;
    const send = (status: number, body: string) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(body);
    };
    if (req.url === "/flaky") {
      if (failuresLeft > 0) {
        failuresLeft -= 1;
        return send(500, '{"error":"busy"}');
      }
      return send(200, '{"ok":true}');
    }
    if (req.url === "/missing") return send(404, '{"error":"Not found"}');
    if (req.url === "/huge") return send(400, "x".repeat(2000));
    if (req.url === "/empty") return send(204, "");
    send(500, '{"error":"down"}');
  });
  await new Promise<void>((r) => app.listen(0, "127.0.0.1", r));
  client = new ApiClient(`http://127.0.0.1:${(app.address() as AddressInfo).port}`);
});

after(() => new Promise<void>((r) => app.close(() => r())));

beforeEach(() => {
  hits = {};
  failuresLeft = 0;
});

test("a GET that fails with 5xx twice is retried and succeeds on the third try", async () => {
  failuresLeft = 2;
  assert.deepEqual(await client.request("/flaky", tok), { ok: true });
  assert.equal(hits["GET /flaky"], 3);
});

test("a GET that keeps failing gives up after three tries with the app's error", async () => {
  await assert.rejects(client.request("/down", tok), /^Error: API 500: \{"error":"down"\}$/);
  assert.equal(hits["GET /down"], 3);
});

test("a POST or PUT that fails with 5xx is sent once", async () => {
  for (const method of ["POST", "PUT"]) {
    failuresLeft = 1;
    await assert.rejects(client.request("/flaky", tok, { method, body: {} }), /API 500/);
    assert.equal(hits[`${method} /flaky`], 1, method);
  }
});

test("a 4xx is final, without a retry", async () => {
  await assert.rejects(client.request("/missing", tok), /API 404: \{"error":"Not found"\}/);
  assert.equal(hits["GET /missing"], 1);
});

test("a long error body is cut to 500 characters", async () => {
  await assert.rejects(client.request("/huge", tok), (err: Error) => {
    assert.equal(err.message, `API 400: ${"x".repeat(500)}…`);
    return true;
  });
});

test("204 gives null", async () => {
  assert.equal(await client.request("/empty", tok, { method: "DELETE" }), null);
});
