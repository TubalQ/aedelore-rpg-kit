// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useUpdateSession } from "./useSessions";
import { useUpdateCharacter } from "./useCharacters";

// The autosave's choice of transport (keepalive) reaches fetch, and
// never the request body the server validates strictly.

const requests: { url: string; init: RequestInit }[] = [];
let root: Root;
let character: ReturnType<typeof useUpdateCharacter>;
let session: ReturnType<typeof useUpdateSession>;

type Exposed = { character: ReturnType<typeof useUpdateCharacter>; session: ReturnType<typeof useUpdateSession> };

function Harness({ expose }: { expose: (e: Exposed) => void }): null {
  expose({ character: useUpdateCharacter(1, { handlesErrors: true }), session: useUpdateSession(2, 9) });
  return null;
}

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  requests.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      requests.push({ url: String(input), init: init ?? {} });
      return new Response(JSON.stringify({ id: 1, data: {} }), { status: 200 });
    }),
  );
  root = createRoot(document.createElement("div"));
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  await act(async () => root.render(<QueryClientProvider client={qc}><Harness expose={(e) => { character = e.character; session = e.session; }} /></QueryClientProvider>));
});

afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

describe("save transport", () => {
  it("sends the character save with keepalive and keeps it out of the body", async () => {
    await act(async () => {
      await character.mutateAsync({ data: { notes: "x" }, send: { keepalive: true } });
    });
    const put = requests.find((r) => r.url === "/api/characters/1");
    expect(put?.init.keepalive).toBe(true);
    expect(JSON.parse(String(put?.init.body))).toEqual({ data: { notes: "x" } });
  });

  it("sends the session save with keepalive and keeps it out of the body", async () => {
    await act(async () => {
      await session.mutateAsync({ data: { prolog: "x" }, send: { keepalive: true } });
    });
    const put = requests.find((r) => r.url === "/api/sessions/2");
    expect(put?.init.keepalive).toBe(true);
    expect(JSON.parse(String(put?.init.body))).toEqual({ data: { prolog: "x" } });
  });
});
