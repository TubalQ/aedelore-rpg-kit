import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { TokenRef } from "../auth/token-ref.js";
import { createMcpServer } from "../server/mcp-factory.js";
import { toolErrorText } from "./safe-tool.js";
import { CODE_HINTS } from "./error-hints.js";
import { ApiError } from "../api/client.js";

// A sign-in made through an AI client's own login has a valid
// token and no app account until the user signs in once on the website. The
// app says so with the code accountNotLinked; the tools pass its words on.

const NOT_LINKED = "This sign-in works, but no account in the app is linked to it yet. Sign in once at https://play.example with the same login, then try again.";

test("the app's accountNotLinked message is told as it is", () => {
  const body = JSON.stringify({ error: NOT_LINKED, code: "accountNotLinked", params: { site: "https://play.example" } });
  assert.equal(toolErrorText(`API 403: ${body}`), NOT_LINKED);
});

test("other errors keep their status and body", () => {
  assert.equal(toolErrorText('API 403: {"error":"Forbidden"}'), 'Error (403): {"error":"Forbidden"}');
  assert.equal(toolErrorText('API 404: {"error":"Not found","code":"accountNotLinked"}'), "Error (404, accountNotLinked): Not found");
  assert.equal(toolErrorText("API 403: <html>"), "Error (403): <html>");
  assert.equal(toolErrorText("socket hang up"), "Error: socket hang up");
});

test("a tool called by a user without an app account answers with what to do", async () => {
  const app: Server = createServer((_req, res) => {
    res.writeHead(403, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: NOT_LINKED, code: "accountNotLinked", params: { site: "https://play.example" } }));
  });
  await new Promise<void>((resolve) => app.listen(0, "127.0.0.1", resolve));
  try {
    const { port } = app.address() as AddressInfo;
    const server = createMcpServer({ apiUrl: `http://127.0.0.1:${port}`, token: new TokenRef("t", 0, "u"), userId: "u", isAdmin: false, profile: "full" });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await server.connect(a);
    const client = new Client({ name: "test", version: "1" });
    await client.connect(b);
    const result = await client.callTool({ name: "list_campaigns", arguments: {} });
    assert.equal(result.isError, true);
    const text = (result.content as Array<{ type: string; text: string }>).map((c) => c.text).join("\n");
    assert.match(text, /Sign in once at https:\/\/play\.example/);
    assert.doesNotMatch(text, /Error \(403\)|"code"/);
  } finally {
    await new Promise<void>((resolve) => app.close(() => resolve()));
  }
});

test("an app error with a code shows the status, the code, the app's text and what to do", () => {
  const body = JSON.stringify({ error: "Not enough money. Nothing was paid.", code: "shopTooPoor" });
  assert.equal(
    toolErrorText(new ApiError(409, body)),
    "Error (409, shopTooPoor): Not enough money. Nothing was paid. Check the purse (shop action catalog shows it) and buy fewer, or something cheaper.",
  );
  // A code without a hint shows the app's text alone.
  assert.equal(toolErrorText(new ApiError(404, JSON.stringify({ error: "Not found", code: "notFound" }))), "Error (404, notFound): Not found");
});

test("a refused field adds the app's details, cut to a readable length", () => {
  const short = JSON.stringify({ error: "Invalid value for item.rowId", code: "invalidField", params: { field: "item.rowId" }, details: [{ path: ["item", "rowId"] }] });
  assert.equal(toolErrorText(new ApiError(400, short)), 'Error (400, invalidField): Invalid value for item.rowId [{"path":["item","rowId"]}]');
  const long = JSON.stringify({ error: "Invalid", code: "validationFailed", details: "x".repeat(1000) });
  const text = toolErrorText(new ApiError(400, long));
  assert.ok(text.length < 360, text);
  assert.match(text, /x…$/);
});

test("the error keeps the message the client always threw", () => {
  const err = new ApiError(409, JSON.stringify({ error: "Closed", code: "shopClosed", params: { a: 1 }, details: { b: 2 } }));
  assert.equal(err.message, 'API 409: {"error":"Closed","code":"shopClosed","params":{"a":1},"details":{"b":2}}');
  assert.deepEqual([err.status, err.code, err.error, err.params, err.details], [409, "shopClosed", "Closed", { a: 1 }, { b: 2 }]);
  const raw = new ApiError(502, "<html>");
  assert.deepEqual([raw.status, raw.code, raw.error], [502, undefined, undefined]);
});

// A rest the app refuses stays refused: the hints explain the rule and leave
// the decision to play, never a sheet edit that clears the refusal.
test("no rest refusal hint sends the AI to edit the sheet around it", () => {
  for (const code of ["restBleeding", "restDown", "restTransformed", "restWaitsForDm"]) {
    const hint = CODE_HINTS[code];
    assert.ok(hint, code);
    assert.doesNotMatch(hint, /update_character|bleed 0|heal it above/, code);
  }
  assert.match(CODE_HINTS.restDown, /DM decides/);
  assert.match(CODE_HINTS.restBleeding, /treated in play/);
});

test("the steal and item hints agree with the app's rules", () => {
  // The try comes back with a long rest as well as the DM's reset.
  assert.match(CODE_HINTS.stealUsed, /long rest/);
  assert.match(CODE_HINTS.stealUsed, /steal action reset/);
  // itemNotHeld answers give, steal and sell alike: each has its own reread.
  for (const where of [/get_character/, /steal action view/, /shop action catalog/]) assert.match(CODE_HINTS.itemNotHeld, where);
  assert.doesNotMatch(CODE_HINTS.shopTooPoor, /shop action status/);
});
