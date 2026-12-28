// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useServerDraft, type ServerDraft } from "./useServerDraft";
import { draftDiffers, draftTakesServerCopy } from "@/lib/admin/draft";

// An admin page's draft was replaced by every refetch (window focus,
// a change from another tab), also while the admin was typing.

type Server = { data: { name: string }; updatedAt?: string | null };
type Draft = { name: string };

let root: Root;
let state: ServerDraft<Draft>;

function Harness({ data, expose }: { data: Server | undefined; expose: (s: ServerDraft<Draft>) => void }): null {
  expose(useServerDraft(data, (s: Server): Draft => ({ ...s.data }), (s) => s.updatedAt));
  return null;
}

const show = (data: Server | undefined) => act(async () => root.render(<Harness data={data} expose={(s) => (state = s)} />));

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  root = createRoot(document.createElement("div"));
});

afterEach(async () => {
  await act(async () => root.unmount());
});

describe("draft rules", () => {
  it("compares as JSON", () => {
    expect(draftDiffers({ a: [1] }, { a: [1] })).toBe(false);
    expect(draftDiffers({ a: [1] }, { a: [2] })).toBe(true);
  });

  it("takes a server copy unless the draft has changes the server lacks", () => {
    expect(draftTakesServerCopy(null, null, { a: 1 })).toBe(true);
    expect(draftTakesServerCopy({ a: 1 }, { a: 1 }, { a: 2 })).toBe(true);
    expect(draftTakesServerCopy({ a: 3 }, { a: 1 }, { a: 2 })).toBe(false);
    expect(draftTakesServerCopy({ a: 2 }, { a: 1 }, { a: 2 })).toBe(true);
  });
});

describe("useServerDraft", () => {
  it("takes a refetch while nothing is edited", async () => {
    await show({ data: { name: "Elf" } });
    expect(state.draft).toEqual({ name: "Elf" });
    await show({ data: { name: "Sea Elf" } });
    expect(state.draft).toEqual({ name: "Sea Elf" });
    expect(state.dirty).toBe(false);
    expect(state.newerOnServer).toBe(false);
  });

  it("keeps an edited draft over a refetch, offers the newer copy, and loads it on request", async () => {
    await show({ data: { name: "Elf" } });
    await act(async () => state.setDraft({ name: "Wood Elf" }));
    expect(state.dirty).toBe(true);
    await show({ data: { name: "Sea Elf" } });
    expect(state.draft).toEqual({ name: "Wood Elf" });
    expect(state.newerOnServer).toBe(true);
    const before = state.version;
    await act(async () => state.loadNewer());
    expect(state.draft).toEqual({ name: "Sea Elf" });
    expect(state.dirty).toBe(false);
    expect(state.newerOnServer).toBe(false);
    expect(state.version).toBe(before + 1);
  });

  it("is clean after a save, and takes the server's answer to it", async () => {
    await show({ data: { name: "Elf" } });
    await act(async () => state.setDraft({ name: "Wood Elf" }));
    await act(async () => state.markSaved({ name: "Wood Elf" }));
    expect(state.dirty).toBe(false);
    await show({ data: { name: "Wood elf" } });
    expect(state.draft).toEqual({ name: "Wood elf" });
    expect(state.newerOnServer).toBe(false);
  });

  it("asks before the tab closes with unsaved changes", async () => {
    await show({ data: { name: "Elf" } });
    const clean = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(clean);
    expect(clean.defaultPrevented).toBe(false);
    await act(async () => state.setDraft({ name: "Wood Elf" }));
    const dirty = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(dirty);
    expect(dirty.defaultPrevented).toBe(true);
  });

  // A save says which server version the draft was edited from.
  it("knows the version its base is: the copy it took, or what a save answered", async () => {
    await show({ data: { name: "Elf" }, updatedAt: null });
    expect(state.baseStamp).toBeNull();
    await act(async () => state.setDraft({ name: "Wood Elf" }));
    // A newer copy waits while the draft is dirty: the base is still the old one.
    await show({ data: { name: "Sea Elf" }, updatedAt: "2026-11-29T10:00:00.000Z" });
    expect(state.baseStamp).toBeNull();
    await act(async () => state.markSaved({ name: "Wood Elf" }, "2026-11-29T10:05:00.000Z"));
    expect(state.baseStamp).toBe("2026-11-29T10:05:00.000Z");
    await show({ data: { name: "Wood Elf" }, updatedAt: "2026-11-29T10:05:00.000Z" });
    expect(state.baseStamp).toBe("2026-11-29T10:05:00.000Z");
    await act(async () => state.setDraft({ name: "Grey Elf" }));
    await show({ data: { name: "Hill Dwarf" }, updatedAt: "2026-11-29T10:09:00.000Z" });
    await act(async () => state.loadNewer());
    expect(state.baseStamp).toBe("2026-11-29T10:09:00.000Z");
  });

  it("drops the local changes on discard, for the newest server copy it has", async () => {
    await show({ data: { name: "Elf" }, updatedAt: "2026-11-29T10:00:00.000Z" });
    await act(async () => state.setDraft({ name: "Wood Elf" }));
    let before = state.version;
    await act(async () => state.discard());
    expect(state.draft).toEqual({ name: "Elf" });
    expect(state.dirty).toBe(false);
    expect(state.version).toBe(before + 1);

    await act(async () => state.setDraft({ name: "Wood Elf" }));
    await show({ data: { name: "Sea Elf" }, updatedAt: "2026-11-29T10:01:00.000Z" });
    before = state.version;
    await act(async () => state.discard());
    expect(state).toMatchObject({ draft: { name: "Sea Elf" }, dirty: false, newerOnServer: false, baseStamp: "2026-11-29T10:01:00.000Z", version: before + 1 });
    // Clean now, so the next copy (a restored version) replaces it.
    await show({ data: { name: "Old Elf" }, updatedAt: "2026-11-29T10:02:00.000Z" });
    expect(state.draft).toEqual({ name: "Old Elf" });
  });
});
