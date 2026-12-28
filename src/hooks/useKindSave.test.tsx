// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import { useLocaleStore } from "@/stores/locale-store";
import type { DraftStamp } from "./useServerDraft";
import { useKindSave } from "./useKindSave";

// The editor's save and restore of a kind: both send the version
// the draft was loaded as, a save takes the version the server answers as
// its new base, a restore drops the unsaved changes for the restored value,
// and a refusal because someone saved since (systemDataChanged) is shown in
// the reader's language and fetches the newer copy, which the editor offers.

type Actions = ReturnType<typeof useKindSave>;

let root: Root;
let actions: Actions;
let sent: { method: string; url: string; body: unknown }[];
let answer: (method: string) => Response;
const markSaved = vi.fn();
const discard = vi.fn();
const onSaved = vi.fn();
const onRestored = vi.fn();
const onError = vi.fn();

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function Harness({ expectedUpdatedAt, expose }: { expectedUpdatedAt: DraftStamp; expose: (a: Actions) => void }): null {
  // The editor's own copy of the kind, which a refusal fetches again.
  useQuery({ queryKey: ["sa", "races"], queryFn: () => api<unknown>("/api/system-admin/races") });
  expose(useKindSave({ kind: "races", expectedUpdatedAt, markSaved, discard, onSaved, onRestored, onError }));
  return null;
}

async function show(expectedUpdatedAt: DraftStamp): Promise<void> {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <Harness expectedUpdatedAt={expectedUpdatedAt} expose={(a) => (actions = a)} />
      </QueryClientProvider>,
    ),
  );
  sent = [];
}
const loads = (): number => sent.filter((r) => r.method === "GET").length;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useLocaleStore.setState({ locale: "en" });
  root = createRoot(document.createElement("div"));
  sent = [];
  answer = (method) => (method === "GET" ? json({ data: {}, updatedAt: null }) : json({ ok: true, warnings: ["a note"], updatedAt: "2026-11-29T10:05:00.000Z" }));
  for (const fn of [markSaved, discard, onSaved, onRestored, onError]) fn.mockReset();
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    sent.push({ method, url: String(input), body: init?.body ? JSON.parse(String(init.body)) : undefined });
    return answer(method);
  });
});

afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

describe("useKindSave", () => {
  it("sends the version the draft was loaded as, and takes the saved version as its base", async () => {
    await show("2026-11-29T10:00:00.000Z");
    await act(async () => actions.save({ names: ["Elf"] }));
    expect(sent[0]).toEqual({ method: "PUT", url: "/api/system-admin/races", body: { data: { names: ["Elf"] }, expectedUpdatedAt: "2026-11-29T10:00:00.000Z" } });
    expect(markSaved).toHaveBeenCalledWith({ names: ["Elf"] }, "2026-11-29T10:05:00.000Z");
    expect(onSaved).toHaveBeenCalledWith(["a note"]);
    expect(onError).not.toHaveBeenCalled();
  });

  it("sends null for a draft of the seed, and nothing when the version is not known", async () => {
    await show(null);
    await act(async () => actions.save({}));
    expect(sent[0].body).toEqual({ data: {}, expectedUpdatedAt: null });
    await show(undefined);
    await act(async () => actions.save({}));
    expect(sent[0].body).toEqual({ data: {} });
  });

  it("says in the reader's language that someone saved since, and fetches the newer copy", async () => {
    useLocaleStore.setState({ locale: "sv" });
    await show("2026-11-29T10:00:00.000Z");
    answer = (method) => (method === "GET" ? json({ data: {}, updatedAt: "2026-11-29T10:03:00.000Z" }) : json({ error: "This was saved again", code: "systemDataChanged" }, 409));
    await act(async () => actions.save({ names: ["Elf"] }));
    await act(async () => new Promise((r) => setTimeout(r, 0)));
    expect(onError).toHaveBeenCalledWith(expect.stringMatching(/^Det här sparades igen efter att du öppnade det/));
    expect(markSaved).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
    expect(loads()).toBe(1);
  });

  it("restores a version with the loaded version, and drops the unsaved changes for it", async () => {
    await show("2026-11-29T10:00:00.000Z");
    await act(async () => actions.restore(12));
    expect(sent[0]).toEqual({ method: "POST", url: "/api/system-admin/races/restore", body: { versionId: 12, expectedUpdatedAt: "2026-11-29T10:00:00.000Z" } });
    expect(discard).toHaveBeenCalledTimes(1);
    expect(onRestored).toHaveBeenCalledWith(["a note"]);
    // The restored value is fetched, and the clean draft takes it.
    expect(loads()).toBe(1);
  });

  it("keeps the unsaved changes when a restore is refused", async () => {
    await show("2026-11-29T10:00:00.000Z");
    answer = (method) =>
      method === "GET" ? json({ data: {} }) : json({ error: "names in use", code: "rulesNamesInUse", params: { names: '"Elf" (1/0/0)' } }, 409);
    await act(async () => actions.restore(12));
    expect(discard).not.toHaveBeenCalled();
    expect(onRestored).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith(expect.stringContaining('"Elf" (1/0/0)'));
  });
});
