import { describe, expect, it } from "vitest";
import type { TranslationKey } from "@/lib/i18n";
import { conflictFields, mergeSessionPatch, metaOf, withoutSessionDataKey } from "./editor-patch";

describe("mergeSessionPatch", () => {
  it("lets the newer patch win for meta fields", () => {
    expect(mergeSessionPatch({ title: "A", date: "1" }, { title: "B" })).toEqual({ title: "B", date: "1" });
  });

  it("merges data per key so an earlier data key is kept", () => {
    expect(mergeSessionPatch({ data: { hook: "h", npcs: [] } }, { data: { npcs: [1] }, title: "T" })).toEqual({
      data: { hook: "h", npcs: [1] },
      title: "T",
    });
  });

  it("keeps data from the side that has it", () => {
    expect(mergeSessionPatch({ data: { hook: "h" } }, { title: "T" })).toEqual({ data: { hook: "h" }, title: "T" });
    expect(mergeSessionPatch({ title: "T" }, { data: { hook: "h" } })).toEqual({ data: { hook: "h" }, title: "T" });
  });
});

describe("conflictFields", () => {
  const t = (key: TranslationKey): string => `[${key}]`;

  it("names known lists by their label and other keys as they are", () => {
    expect(conflictFields(["npcs", "title"], t)).toBe("[session.npcs], title");
  });

  it("names a shared label once", () => {
    expect(conflictFields(["dmNotes", "sessionNotes", "encounters"], t)).toBe("[session.conflictNotes], [play.scenes]");
  });
});

describe("metaOf", () => {
  it("turns missing meta fields into empty strings", () => {
    expect(metaOf({ title: null, date: "2026-11-27", location: null, gameLocation: "Port" })).toEqual({
      title: "",
      date: "2026-11-27",
      location: "",
      gameLocation: "Port",
    });
  });
});

describe("withoutSessionDataKey", () => {
  it("takes one data key out and keeps the rest of the patch", () => {
    expect(withoutSessionDataKey({ data: { npcs: [], hook: "h" }, title: "T" }, "npcs")).toEqual({ data: { hook: "h" }, title: "T" });
    expect(withoutSessionDataKey({ data: { npcs: [] }, title: "T" }, "npcs")).toEqual({ title: "T" });
  });

  it("is null when nothing else is left, and the patch itself when it does not hold the key", () => {
    expect(withoutSessionDataKey({ data: { npcs: [] } }, "npcs")).toBeNull();
    const patch = { data: { hook: "h" }, title: "T" };
    expect(withoutSessionDataKey(patch, "npcs")).toBe(patch);
    expect(withoutSessionDataKey(patch, "title")).toBe(patch);
  });
});
