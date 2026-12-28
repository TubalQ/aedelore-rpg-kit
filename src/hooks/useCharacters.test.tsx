// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useCreateCharacterWithSetup } from "./useCharacters";

// The wizard's last step was three requests, and a failure between
// them left a half-made character. Now it is one request that creates the
// character finished, or nothing.

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

type Create = ReturnType<typeof useCreateCharacterWithSetup>;

function Wizard({ onReady }: { onReady: (m: Create) => void }): null {
  const create = useCreateCharacterWithSetup();
  useEffect(() => {
    onReady(create);
  });
  return null;
}

describe("useCreateCharacterWithSetup", () => {
  let root: Root;
  let create: Create;
  let calls: { method: string; url: string; body: unknown }[];
  let failCreate: boolean;

  beforeEach(() => {
    calls = [];
    failCreate = false;
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push({ method: init.method ?? "GET", url, body: init.body ? JSON.parse(String(init.body)) : null });
      if (failCreate) return new Response(JSON.stringify({ error: "boom" }), { status: 502 });
      return new Response(JSON.stringify({ id: 7 }), { status: 200, headers: { "content-type": "application/json" } });
    });
    root = createRoot(document.createElement("div"));
    const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    act(() => root.render(createElement(QueryClientProvider, { client: qc }, createElement(Wizard, { onReady: (m) => (create = m) }))));
  });
  afterEach(() => {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  });

  const input = { name: "Aria", raceClass: { race: "Human", class: "Warrior" }, data: { hp: 10 } };
  const run = (i: Parameters<Create["mutateAsync"]>[0] = input) => act(async () => void (await create.mutateAsync(i).catch(() => null)));

  it("creates the finished character in one request", async () => {
    await run();
    expect(calls).toEqual([
      {
        method: "POST",
        url: "/api/characters",
        body: { name: "Aria", campaignId: null, raceClass: { race: "Human", class: "Warrior" }, data: { hp: 10 } },
      },
    ]);
  });

  it("sends neither race/class nor data when the wizard has none", async () => {
    await run({ name: "Bo", raceClass: null, data: {} });
    expect(calls[0].body).toEqual({ name: "Bo", campaignId: null });
  });

  it("a retry after a failure is the same single request", async () => {
    failCreate = true;
    await run();
    failCreate = false;
    await run();
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual(["POST /api/characters", "POST /api/characters"]);
  });
});
