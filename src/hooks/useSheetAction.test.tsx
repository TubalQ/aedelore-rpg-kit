// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MutationCache, QueryClient, QueryClientProvider, useMutation } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/error-message";
import { translate } from "@/lib/i18n";
import { useLocaleStore } from "@/stores/locale-store";
import { useToastStore } from "@/stores/toast-store";
import { useSheetAction, type SheetAction } from "./useSheetAction";

// "Save the sheet, then the action": the order, one action at a time, the
// flush failure toast, and that a failed action is toasted once (by the
// mutation cache, as in providers.tsx), never by the hook as well.

type Vars = { n: number };
type Result = { done: number };

const URL_ = "/api/characters/1/act";
let calls: string[];
let status: number;
let flushImpl: () => Promise<boolean>;
let toasts: { message: string; variant: string | undefined }[];
let action: SheetAction<Vars, Result>;
let container: HTMLDivElement;
let root: Root;
const realAddToast = useToastStore.getState().addToast;

async function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  if (String(input) !== URL_) return new Response("{}", { status: 500 });
  const body: Vars = JSON.parse(String(init?.body));
  calls.push(`run ${body.n}`);
  return status === 200
    ? new Response(JSON.stringify({ done: body.n }), { status })
    : new Response(JSON.stringify({ error: "Not enough money", code: "shopTooPoor" }), { status });
}

function Harness({ expose }: { expose: (a: SheetAction<Vars, Result>) => void }): null {
  const mutation = useMutation({ mutationFn: (v: Vars) => api<Result>(URL_, { method: "POST", body: v }) });
  const flush = async (): Promise<boolean> => {
    calls.push("flush");
    return flushImpl();
  };
  expose(useSheetAction({ flush, run: mutation.mutateAsync, flushFailedKey: "shop.flushFailed" }));
  return null;
}

async function mount(): Promise<void> {
  const qc = new QueryClient({
    mutationCache: new MutationCache({
      onError: (error, _v, _c, mutation) => {
        if (mutation.meta?.handlesErrors) return;
        useToastStore.getState().addToast(errorMessage(error), "error");
      },
    }),
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  await act(async () => {
    root.render(
      <QueryClientProvider client={qc}>
        <Harness expose={(a) => { action = a; }} />
      </QueryClientProvider>,
    );
  });
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("fetch", vi.fn(fakeFetch));
  useLocaleStore.setState({ locale: "en" });
  calls = [];
  status = 200;
  flushImpl = async () => true;
  toasts = [];
  // Every toast counted, also one the store would fold into an equal one.
  useToastStore.setState({
    addToast: (message, variant) => {
      toasts.push({ message, variant });
      return toasts.length;
    },
  });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  useToastStore.setState({ addToast: realAddToast });
});

const flushFailed = (): string => translate("shop.flushFailed", "en");

describe("useSheetAction", () => {
  it("saves the sheet first, then runs the action and gives its result", async () => {
    await mount();
    let out: Awaited<ReturnType<typeof action.act>> | undefined;
    await act(async () => { out = await action.act({ n: 7 }); });
    expect(calls).toEqual(["flush", "run 7"]);
    expect(out).toEqual({ ok: true, result: { done: 7 } });
    expect(toasts).toEqual([]);
  });

  it.each([
    ["answers false", async (): Promise<boolean> => false],
    ["throws", async (): Promise<boolean> => { throw new Error("offline"); }],
  ])("a flush that %s shows the flush toast once and never runs the action", async (_label, impl) => {
    flushImpl = impl;
    await mount();
    let out: Awaited<ReturnType<typeof action.act>> | undefined;
    await act(async () => { out = await action.act({ n: 1 }); });
    expect(out).toEqual({ ok: false, reason: "flushFailed" });
    expect(calls).toEqual(["flush"]);
    expect(toasts).toEqual([{ message: flushFailed(), variant: "error" }]);
    expect(action.pending).toBe(false);
  });

  it("a second click while the sheet saves is busy, and the action runs once", async () => {
    let open: (v: boolean) => void = () => {};
    flushImpl = () => new Promise((r) => { open = r; });
    await mount();
    let first: Promise<Awaited<ReturnType<typeof action.act>>> | undefined;
    act(() => { first = action.act({ n: 1 }); });
    let second: Awaited<ReturnType<typeof action.act>> | undefined;
    await act(async () => { second = await action.act({ n: 2 }); });
    expect(second).toEqual({ ok: false, reason: "busy" });
    await act(async () => { open(true); await first; });
    expect(await first).toEqual({ ok: true, result: { done: 1 } });
    expect(calls).toEqual(["flush", "run 1"]);
  });

  it("a refused action is toasted once, by the mutation cache", async () => {
    status = 409;
    await mount();
    let out: Awaited<ReturnType<typeof action.act>> | undefined;
    await act(async () => { out = await action.act({ n: 3 }); });
    expect(out).toEqual({ ok: false, reason: "failed" });
    expect(toasts).toEqual([{ message: translate("apiError.shopTooPoor", "en"), variant: "error" }]);
    expect(action.pending).toBe(false);
  });

  it("is pending from the click, through the save, until the action settled", async () => {
    let open: (v: boolean) => void = () => {};
    flushImpl = () => new Promise((r) => { open = r; });
    await mount();
    expect(action.pending).toBe(false);
    let run: Promise<Awaited<ReturnType<typeof action.act>>> | undefined;
    await act(async () => { run = action.act({ n: 5 }); });
    expect(action.pending).toBe(true);
    await act(async () => { open(true); await run; });
    expect(action.pending).toBe(false);
    expect(calls).toEqual(["flush", "run 5"]);
  });
});
