import { describe, expect, it } from "vitest";
import { newNpc } from "@/lib/schemas/session";
import { editNpc, linksTo, npcNameTaken, renameNpcInSession, syncNpcInSession } from "./npc-links";

describe("editNpc", () => {
  const npcs = [
    newNpc({ stashId: 3, name: "Oda", day: "1" }),
    newNpc({ stashId: 3, name: "Oda", day: "2", disposition: "arg" }),
    newNpc({ stashId: 4, name: "Vakt" }),
    newNpc({ name: "Lös" }),
  ];

  it("carries name, role and description to every card of the same entry, and keeps the rest per card", () => {
    const out = editNpc(npcs, 0, { description: "Ny", disposition: "glad", name: "Oda F" });
    expect(out.map((n) => [n.name, n.description, n.disposition])).toEqual([["Oda F", "Ny", "glad"], ["Oda F", "Ny", "arg"], ["Vakt", "", ""], ["Lös", "", ""]]);
  });

  it("changes only the card itself for a per-session field or a card without an entry", () => {
    expect(editNpc(npcs, 0, { status: "used" }).map((n) => n.status)).toEqual(["used", "unused", "unused", "unused"]);
    expect(editNpc([newNpc({ name: "A" }), newNpc({ name: "B" })], 0, { role: "x" }).map((n) => n.role)).toEqual(["x", ""]);
  });
});

const session = (npcs: unknown[], extra: Record<string, unknown> = {}) => ({ npcs, ...extra });

describe("renameNpcInSession", () => {
  it("renames every placement of the entry and moves the links to its old name", () => {
    const data = session([{ stashId: 3, name: "Oda" }, { stashId: 3, name: "Oda", day: "2" }, { stashId: 4, name: "Vakt" }], {
      readAloud: [{ title: "Kajen", linkedType: "npc", linkedTo: "Oda" }, { title: "Bron", linkedType: "place", linkedTo: "Oda" }],
      eventLog: [{ text: "Betalade", linkedType: "npc", linkedTo: " Oda " }],
      turningPoints: [{ description: "Valet", linkedType: "npc", linkedTo: "Vakt" }],
    });
    const out = renameNpcInSession(data, 3, "Oda", "Färjkarlen Oda");
    expect(out.npcs).toEqual([{ stashId: 3, name: "Färjkarlen Oda" }, { stashId: 3, name: "Färjkarlen Oda", day: "2" }, { stashId: 4, name: "Vakt" }]);
    expect(out.readAloud).toEqual([{ title: "Kajen", linkedType: "npc", linkedTo: "Färjkarlen Oda" }, { title: "Bron", linkedType: "place", linkedTo: "Oda" }]);
    expect(out.eventLog).toEqual([{ text: "Betalade", linkedType: "npc", linkedTo: "Färjkarlen Oda" }]);
    // Untouched lists are left out.
    expect(out).not.toHaveProperty("turningPoints");
  });

  it("leaves the links when another NPC in the session has the old name", () => {
    const data = session([{ stashId: 3, name: "Oda" }, { name: "Oda" }], { readAloud: [{ linkedType: "npc", linkedTo: "Oda" }] });
    const out = renameNpcInSession(data, 3, "Oda", "Oda den äldre");
    expect(out).toEqual({ npcs: [{ stashId: 3, name: "Oda den äldre" }, { name: "Oda" }] });
  });

  it("leaves the links when another NPC in the session already has the new name", () => {
    const data = session([{ stashId: 3, name: "Oda" }, { stashId: 4, name: "Färjkarlen" }], { eventLog: [{ linkedType: "npc", linkedTo: "Oda" }] });
    const out = renameNpcInSession(data, 3, "Oda", "färjkarlen");
    // Moved, the link could not be told from one to the other Färjkarlen.
    expect(out).toEqual({ npcs: [{ stashId: 3, name: "färjkarlen" }, { stashId: 4, name: "Färjkarlen" }] });
  });

  it("moves links that match the old name in any case, as the scene plan reads them", () => {
    const data = session([{ stashId: 3, name: "Oda" }], { readAloud: [{ linkedType: "npc", linkedTo: "oda" }, { linkedType: "npc", linkedTo: " ODA " }] });
    expect(renameNpcInSession(data, 3, "Oda", "Oda F").readAloud).toEqual([{ linkedType: "npc", linkedTo: "Oda F" }, { linkedType: "npc", linkedTo: "Oda F" }]);
  });

  it("changes nothing for an empty old name, the same name, or a session without the entry", () => {
    const data = session([{ stashId: 3, name: "Oda" }], { readAloud: [{ linkedType: "npc", linkedTo: "" }] });
    expect(renameNpcInSession(data, 3, "", "Oda")).toEqual({});
    expect(renameNpcInSession(data, 3, "Oda", "Oda ")).toEqual({});
    expect(renameNpcInSession(session([{ stashId: 9, name: "Oda" }]), 3, "Oda", "Ny")).toEqual({});
  });

  it("reads stored data as it is: broken elements stay, missing lists are skipped", () => {
    const data = { npcs: [null, "x", { stashId: 3, name: "Oda" }], readAloud: "nope" };
    expect(renameNpcInSession(data, 3, "Oda", "Ny")).toEqual({ npcs: [null, "x", { stashId: 3, name: "Ny" }] });
  });
});

describe("linksTo and npcNameTaken", () => {
  it("match names trimmed and in any case, never an empty one", () => {
    expect(linksTo({ linkedType: "npc", linkedTo: " oDA" }, "npc", "Oda")).toBe(true);
    expect(linksTo({ linkedType: "encounter", linkedTo: "Oda" }, "npc", "Oda")).toBe(false);
    expect(linksTo({ linkedType: "npc", linkedTo: "" }, "npc", " ")).toBe(false);
    const npcs = [{ name: "Oda" }, { name: "bo" }];
    expect(npcNameTaken(npcs, (_n, i) => i === 0, "Oda", "Bo")).toBe(true);
    expect(npcNameTaken(npcs, (_n, i) => i === 1, "Bo", "Ny")).toBe(false);
  });
});

describe("syncNpcInSession", () => {
  const text = { name: "Oda", role: "Färjkarl", description: "Ny" };

  it("gives every placement of the entry its text and keeps the rest per card", () => {
    const data = session([{ stashId: 3, name: "Oda", role: "Gammal", day: "1" }, { stashId: 3, name: "Oda", role: "Gammal", disposition: "arg" }, { stashId: 4, name: "Vakt", role: "x" }]);
    expect(syncNpcInSession(data, 3, text, "Oda")).toEqual({
      npcs: [{ stashId: 3, ...text, day: "1" }, { stashId: 3, ...text, disposition: "arg" }, { stashId: 4, name: "Vakt", role: "x" }],
    });
  });

  it("leaves a placement whose name is cleared, and changes nothing when the copies are current", () => {
    const data = session([{ stashId: 3, name: "", role: "Gammal" }, { stashId: 3, ...text }]);
    expect(syncNpcInSession(data, 3, text, "Oda")).toEqual({});
  });

  it("moves the links on a rename, unless another NPC has the old or the new name", () => {
    const data = session([{ stashId: 3, name: "Bo", role: "" }], { readAloud: [{ linkedType: "npc", linkedTo: "Bo" }] });
    expect(syncNpcInSession(data, 3, text, "Bo")).toEqual({ npcs: [{ stashId: 3, ...text }], readAloud: [{ linkedType: "npc", linkedTo: "Oda" }] });
    const taken = session([{ stashId: 3, name: "Bo" }, { name: "Oda" }], { readAloud: [{ linkedType: "npc", linkedTo: "Bo" }] });
    expect(syncNpcInSession(taken, 3, text, "Bo")).not.toHaveProperty("readAloud");
  });
});
