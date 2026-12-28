// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { SAVE_TIMEOUT_MS, isFinalRejection, refusedKey, useAutosave, type Autosave, type KeyRefusal } from "./useAutosave";
import { ApiError } from "@/lib/api/client";
import { apiErrorBody } from "@/lib/api/error-codes";
import { useToastStore } from "@/stores/toast-store";
import { saveOpenEditors } from "./useAutoLogout";

// Leaving the page while the last save fails must not lose the change
// without a word. The save is retried after the unmount, and if it never
// lands an error toast says so.

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

type Patch = Record<string, unknown>;

function Editor({ save, onReady }: { save: (p: Patch) => Promise<unknown>; onReady: (a: Autosave<Patch>) => void }) {
  const autosave = useAutosave<Patch>({
    save,
    merge: (a, b) => ({ ...a, ...b }),
    keysOf: (p) => Object.keys(p),
    lostMessage: "lost",
  });
  useEffect(() => {
    onReady(autosave);
  });
  return null;
}

describe("useAutosave after leaving the page", () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    vi.useFakeTimers();
    container = document.createElement("div");
    root = createRoot(container);
    useToastStore.setState({ toasts: [] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  async function mountAndQueue(save: (p: Patch) => Promise<unknown>) {
    let autosave: Autosave<Patch> | null = null;
    await act(async () => root.render(<Editor save={save} onReady={(a) => (autosave = a)} />));
    act(() => autosave!.schedule({ name: "Kvarnen" }));
    await act(async () => root.unmount());
  }

  it("retries a failed save after the unmount and stays quiet when it lands", async () => {
    let calls = 0;
    const save = vi.fn(async (_p: Patch) => {
      calls += 1;
      if (calls < 3) throw new Error("502");
    });
    await mountAndQueue(save);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(save).toHaveBeenCalledTimes(3);
    expect(save.mock.calls[2][0]).toEqual({ name: "Kvarnen" });
    expect(useToastStore.getState().toasts).toEqual([]);
  });

  it("shows an error toast when the change never lands", async () => {
    const save = vi.fn(async (_p: Patch) => {
      throw new Error("offline");
    });
    await mountAndQueue(save);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(40_000);
    });
    expect(save).toHaveBeenCalledTimes(5);
    expect(useToastStore.getState().toasts.map((t) => [t.message, t.variant])).toEqual([["lost", "error"]]);
  });

  it("retries a failed save by itself while the page is open", async () => {
    let calls = 0;
    const save = vi.fn(async (_p: Patch) => {
      calls += 1;
      if (calls === 1) throw new Error("502");
    });
    let autosave: Autosave<Patch> | null = null;
    await act(async () => root.render(<Editor save={save} onReady={(a) => (autosave = a)} />));
    act(() => autosave!.schedule({ name: "Kvarnen" }));
    // The debounced save fails; the commit of "error" schedules the retry.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1600);
    });
    expect(autosave!.status).toBe("error");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5100);
    });
    expect(save).toHaveBeenCalledTimes(2);
    expect(autosave!.status).toBe("saved");
    await act(async () => root.unmount());
  });
});

describe("useAutosave and a save refused for good", () => {
  let root: Root;
  let container: HTMLDivElement;
  beforeEach(() => {
    vi.useFakeTimers();
    container = document.createElement("div");
    root = createRoot(container);
    useToastStore.setState({ toasts: [] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("knows which refusals are final", () => {
    expect(isFinalRejection(new ApiError(400, { error: "bad" }))).toBe(true);
    expect(isFinalRejection(new ApiError(404, { error: "gone" }))).toBe(true);
    expect(isFinalRejection(new ApiError(413, { error: "big" }))).toBe(true);
    expect(isFinalRejection(new ApiError(401, { error: "signed out" }))).toBe(false);
    expect(isFinalRejection(new ApiError(502, { error: "restart" }))).toBe(false);
    expect(isFinalRejection(new Error("offline"))).toBe(false);
  });

  it("does not retry a 400 by itself, but keeps the change for Retry", async () => {
    let calls = 0;
    const save = vi.fn(async (_p: Patch) => {
      calls += 1;
      if (calls === 1) throw new ApiError(400, { error: "Unknown key" });
    });
    let autosave: Autosave<Patch> | null = null;
    await act(async () => root.render(<Editor save={save} onReady={(a) => (autosave = a)} />));
    act(() => autosave!.schedule({ name: "Kvarnen" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(save).toHaveBeenCalledTimes(1);
    expect(autosave!.status).toBe("error");
    expect(autosave!.failure).toBeInstanceOf(ApiError);
    // Retry (the pill's button) sends the kept change again.
    await act(async () => {
      await autosave!.flush();
    });
    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[1][0]).toEqual({ name: "Kvarnen" });
    expect(autosave!.status).toBe("saved");
    await act(async () => root.unmount());
  });
});

// A refusal used to keep the refused patch
// in the queue and merge every later change into it, so one refused key
// stopped every later save of the sheet or the session.
describe("useAutosave and a refusal that names a key", () => {
  let root: Root;
  const without = (p: Patch, key: string): Patch | null => {
    const { [key]: _dropped, ...rest } = p;
    return Object.keys(rest).length > 0 ? rest : null;
  };
  const invalid = (field: string) => new ApiError(400, apiErrorBody("invalidDataField", { field, problem: "Invalid input" }));

  function KeyEditor({ save, reload, onReady }: { save: (p: Patch) => Promise<unknown>; reload: (key: string) => void; onReady: (a: Autosave<Patch>) => void }) {
    const keyRefusal: KeyRefusal<Patch> = { without, reload, message: "Shows the saved value again." };
    const autosave = useAutosave<Patch>({ save, merge: (a, b) => ({ ...a, ...b }), keysOf: (p) => Object.keys(p), lostMessage: "lost", keyRefusal });
    useEffect(() => {
      onReady(autosave);
    });
    return null;
  }

  async function mount(save: (p: Patch) => Promise<unknown>, reload: (key: string) => void = () => {}) {
    let autosave: Autosave<Patch> | null = null;
    await act(async () => root.render(<KeyEditor save={save} reload={reload} onReady={(a) => (autosave = a)} />));
    return () => autosave!;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    root = createRoot(document.createElement("div"));
    useToastStore.setState({ toasts: [] });
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    vi.useRealTimers();
  });

  it("reads the key from the field a coded final refusal names", () => {
    expect(refusedKey(invalid("encounters[0].status"))).toBe("encounters");
    expect(refusedKey(invalid("gold"))).toBe("gold");
    expect(refusedKey(invalid("attributes.Strength"))).toBe("attributes");
    expect(refusedKey(new ApiError(413, apiErrorBody("fieldTooLarge", { field: "background", max: 256 })))).toBe("background");
    // No field, no code, or a refusal that is not final: no key.
    expect(refusedKey(new ApiError(413, apiErrorBody("rowTooLarge")))).toBeNull();
    expect(refusedKey(new ApiError(400, { error: "Unknown character data keys", details: { unknownKeys: ["x"] } }))).toBeNull();
    expect(refusedKey(new ApiError(401, { error: "Unauthorized", code: "invalidDataField", params: { field: "gold" } }))).toBeNull();
    expect(refusedKey(new Error("offline"))).toBeNull();
  });

  it("never splits a retired class refused: the code names no field, so the choice and its stats stay together", async () => {
    const retired = new ApiError(400, apiErrorBody("retiredClass", { name: "Bard" }));
    expect(refusedKey(retired)).toBeNull();
    expect(refusedKey(new ApiError(400, apiErrorBody("retiredReligion", { name: "Old Way" })))).toBeNull();
    const save = vi.fn(async (p: Patch) => {
      if ("class" in p) throw retired;
    });
    const reload = vi.fn();
    const autosave = await mount(save, reload);
    act(() => autosave().schedule({ class: "Bard", maxHp: 30, spells: [] }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    // No retry without the class: the stats it brought are never written alone.
    for (const [sent] of save.mock.calls) expect(sent).toHaveProperty("class", "Bard");
    expect(save.mock.calls.some(([sent]) => !("class" in sent))).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  it("drops only the refused key, saves the rest at once, reloads the key and says so", async () => {
    const save = vi.fn(async (p: Patch) => {
      if ("gold" in p) throw invalid("gold");
    });
    const reload = vi.fn();
    const autosave = await mount(save, reload);
    act(() => autosave().schedule({ gold: 1.5, notes: "Met the miller" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1600);
    });
    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[1][0]).toEqual({ notes: "Met the miller" });
    expect(reload).toHaveBeenCalledWith("gold");
    expect(autosave().status).toBe("saved");
    expect(autosave().failure).toBeNull();
    expect(autosave().dirtyKeys()).toEqual(new Set());
    const [toast] = useToastStore.getState().toasts;
    expect(toast.variant).toBe("error");
    expect(toast.message).toContain('"gold"');
    expect(toast.message).toContain("Shows the saved value again.");
    // Nothing is retried by itself: the refused value is gone from the queue.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(save).toHaveBeenCalledTimes(2);
  });

  it("lets a correcting save of the key through after the refusal", async () => {
    let refuse = true;
    const save = vi.fn(async (_p: Patch) => {
      if (refuse) {
        refuse = false;
        throw invalid("gold");
      }
    });
    const autosave = await mount(save);
    act(() => autosave().schedule({ gold: 1.5 }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1600);
    });
    // Nothing else was queued: nothing to save, and no error with a Retry that would send nothing.
    expect(save).toHaveBeenCalledTimes(1);
    expect(autosave().status).toBe("idle");
    expect(autosave().failure).toBeNull();

    act(() => autosave().schedule({ gold: 2 }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1600);
    });
    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[1][0]).toEqual({ gold: 2 });
    expect(autosave().status).toBe("saved");
  });

  it("answers false to a flush whose change was dropped, so a lock waiting on it does not go ahead", async () => {
    const save = vi.fn(async (p: Patch) => {
      if ("gold" in p) throw invalid("gold");
    });
    const autosave = await mount(save);
    act(() => autosave().schedule({ gold: 1.5, notes: "x" }));
    let ok = true;
    await act(async () => {
      ok = await autosave().flush();
    });
    expect(ok).toBe(false);
    expect(save.mock.calls.map((c) => c[0])).toEqual([{ gold: 1.5, notes: "x" }, { notes: "x" }]);
    // The next flush has nothing left that failed.
    await act(async () => {
      ok = await autosave().flush();
    });
    expect(ok).toBe(true);
  });

  it("keeps a newer change of the refused key, made while the save ran, and does not reload it", async () => {
    const releases: (() => void)[] = [];
    const save = vi.fn((p: Patch) =>
      new Promise<void>((resolve, reject) => {
        releases.push(() => (p.gold === 1.5 ? reject(invalid("gold")) : resolve()));
      }),
    );
    const reload = vi.fn();
    const autosave = await mount(save, reload);
    act(() => autosave().schedule({ gold: 1.5 }, true));
    act(() => autosave().schedule({ gold: 2 }));
    await act(async () => {
      releases[0]();
      for (let i = 0; i < 5; i++) await Promise.resolve();
    });
    expect(reload).not.toHaveBeenCalled();
    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[1][0]).toEqual({ gold: 2 });
    await act(async () => {
      releases[1]();
      for (let i = 0; i < 5; i++) await Promise.resolve();
    });
    expect(autosave().status).toBe("saved");
  });

  it("keeps today's behaviour for a refusal that names no key, or a key the patch does not hold", async () => {
    let calls = 0;
    const save = vi.fn(async (_p: Patch) => {
      calls += 1;
      if (calls === 1) throw new ApiError(413, apiErrorBody("rowTooLarge"));
      if (calls === 2) throw invalid("hp");
    });
    const reload = vi.fn();
    const autosave = await mount(save, reload);
    act(() => autosave().schedule({ notes: "a" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1600);
    });
    expect(autosave().status).toBe("error");
    // A later change is merged with the refused one and sent with it.
    act(() => autosave().schedule({ gold: 3 }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1600);
    });
    expect(save.mock.calls[1][0]).toEqual({ notes: "a", gold: 3 });
    expect(autosave().status).toBe("error");
    expect(reload).not.toHaveBeenCalled();
    expect(useToastStore.getState().toasts).toEqual([]);
    // Retry sends it all again.
    await act(async () => {
      await autosave().flush();
    });
    expect(save.mock.calls[2][0]).toEqual({ notes: "a", gold: 3 });
    expect(autosave().status).toBe("saved");
  });
});

describe("useAutosave flush", () => {
  it("does not answer saved while the save another waiting flush started is running", async () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    const releases: (() => void)[] = [];
    const save = vi.fn(() => new Promise<void>((resolve) => releases.push(resolve)));
    let autosave: Autosave<Patch> | null = null;
    await act(async () => root.render(<Editor save={save} onReady={(a) => (autosave = a)} />));

    // X in flight, a newer change queued, then two flushes both waiting on X.
    act(() => autosave!.schedule({ a: 1 }, true));
    act(() => autosave!.schedule({ c: 1 }));
    let aDone: boolean | null = null;
    let bDone: boolean | null = null;
    const a = autosave!.flush().then((ok) => (aDone = ok));
    const b = autosave!.flush().then((ok) => (bDone = ok));
    // X lands: the first waiter starts Y with the queued change.
    await act(async () => {
      releases[0]();
      for (let i = 0; i < 5; i++) await Promise.resolve();
    });
    expect(save).toHaveBeenCalledTimes(2);
    expect(aDone).toBeNull();
    expect(bDone).toBeNull();
    await act(async () => {
      releases[1]();
      await Promise.all([a, b]);
    });
    expect([aDone, bDone]).toEqual([true, true]);
    await act(async () => root.unmount());
  });
});

// A hidden page (a locked phone) may be discarded without warning.
describe("useAutosave when the page is hidden", () => {
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    root = createRoot(document.createElement("div"));
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    vi.useRealTimers();
  });

  it("saves at once instead of after the pause", async () => {
    const save = vi.fn(async (_p: Patch) => {});
    let autosave: Autosave<Patch> | null = null;
    await act(async () => root.render(<Editor save={save} onReady={(a) => (autosave = a)} />));
    act(() => autosave!.schedule({ notes: "typed just now" }));
    expect(save).not.toHaveBeenCalled();

    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(save).toHaveBeenCalledTimes(1);
    // With keepalive, so closing the tab right away does not cut it off.
    expect(save).toHaveBeenCalledWith({ notes: "typed just now" }, { keepalive: true, timeoutMs: SAVE_TIMEOUT_MS });
  });

  it("saves without keepalive after the usual pause", async () => {
    const save = vi.fn(async (_p: Patch) => {});
    let autosave: Autosave<Patch> | null = null;
    await act(async () => root.render(<Editor save={save} onReady={(a) => (autosave = a)} />));
    act(() => autosave!.schedule({ notes: "typed" }));
    await act(async () => {
      vi.advanceTimersByTime(2000);
    });
    expect(save).toHaveBeenCalledWith({ notes: "typed" }, { timeoutMs: SAVE_TIMEOUT_MS });
  });

  it("does nothing when there is nothing to save", async () => {
    const save = vi.fn(async (_p: Patch) => {});
    await act(async () => root.render(<Editor save={save} onReady={() => {}} />));
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(save).not.toHaveBeenCalled();
  });
});

// "Lock attributes" within the autosave pause used to overtake the save of the points just handed out, which was then refused.
describe("saveOpenEditors", () => {
  let root: Root;

  beforeEach(() => {
    vi.useFakeTimers();
    root = createRoot(document.createElement("div"));
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    vi.useRealTimers();
  });

  it("saves what an open editor has queued and answers true", async () => {
    const save = vi.fn(async (_p: Patch) => {});
    let autosave: Autosave<Patch> | null = null;
    await act(async () => root.render(<Editor save={save} onReady={(a) => (autosave = a)} />));
    act(() => autosave!.schedule({ attributes: { Dexterity: 2 } }));
    let saved = false;
    await act(async () => {
      saved = await saveOpenEditors();
    });
    expect(save).toHaveBeenCalledWith({ attributes: { Dexterity: 2 } }, { timeoutMs: SAVE_TIMEOUT_MS });
    expect(saved).toBe(true);
  });

  it("answers false when the save fails, so the action does not go ahead", async () => {
    const save = vi.fn(async (_p: Patch) => {
      throw new Error("502");
    });
    let autosave: Autosave<Patch> | null = null;
    await act(async () => root.render(<Editor save={save} onReady={(a) => (autosave = a)} />));
    act(() => autosave!.schedule({ attributes: { Dexterity: 2 } }));
    let saved = true;
    await act(async () => {
      saved = await saveOpenEditors();
    });
    expect(saved).toBe(false);
  });

  it("answers true when no editor is open", async () => {
    expect(await saveOpenEditors()).toBe(true);
  });
});
