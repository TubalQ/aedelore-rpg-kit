import { describe, expect, it } from "vitest";
import { NPC_FROM_COPY_KEY } from "@/lib/schemas/stash";
import { mergedSessionData, planNpcMerge, type MergeSession } from "./npc-merge";

// changedAt follows the session number unless a test says otherwise.
const session = (id: number, sessionNumber: number, data: Record<string, unknown>, deleted = false, changedAt = sessionNumber): MergeSession => ({
  id, sessionNumber, title: "", deleted, changedAt, data,
});
const copy = (id: number, data: Record<string, unknown>) => ({ id, data: { ...data, [NPC_FROM_COPY_KEY]: true } });

describe("planNpcMerge", () => {
  const sessions = [
    session(1, 1, { npcs: [{ name: "Oda", role: "Färjkarl", description: "Gammal" }, { name: "Vakten" }] }),
    session(2, 2, { npcs: [{ name: " oda ", role: "Färjkarl", description: "Ny", disposition: "arg" }] }),
    session(3, 3, { npcs: [{ name: "Oda", role: "Senast", description: "I papperskorgen" }] }, true),
    session(4, 4, { npcs: [{ name: "", role: "tom" }, null] }),
  ];

  it("groups the cards per name and text, so a rewritten description keeps its own group", () => {
    const groups = planNpcMerge(
      [
        ...sessions,
        session(5, 5, { npcs: [{ name: "ODA", role: "Färjkarl", description: "Ny" }] }),
      ],
      [],
    );
    // Oda has three texts: each is its own group (and entry), none is lost.
    expect(groups.map((g) => [g.key, g.cards.map((c) => c.sessionId)])).toEqual([
      ["oda", [1]],
      ["oda", [2, 5]],
      ["oda", [3]],
      ["vakten", [1]],
    ]);
    expect(groups.map((g) => g.text.description)).toEqual(["Gammal", "Ny", "I papperskorgen", ""]);
    expect(groups.map((g) => g.otherTexts)).toEqual([2, 2, 2, 0]);
    // Within a group only the spelling differs.
    expect(groups[1].variants.map((v) => [v.text.name, v.sessions])).toEqual([["oda", [2]], ["ODA", [5]]]);
    expect(groups.every((g) => g.keep === null)).toBe(true);
  });

  it("spells the name as the session changed last does, not the one with the highest number", () => {
    const groups = planNpcMerge(
      [
        session(1, 1, { npcs: [{ name: "ODA", role: "Färjkarl" }] }, false, 500),
        session(2, 2, { npcs: [{ name: "Oda", role: "Färjkarl" }] }, false, 100),
      ],
      [],
    );
    expect(groups).toHaveLength(1);
    expect(groups[0].text.name).toBe("ODA");
  });

  it("merges entries made from copies with the same text, and leaves one with another text its own", () => {
    const entries = [
      copy(10, { name: "Oda", role: "Post", description: "Från förrådet" }),
      copy(11, { name: "ODA", role: "", description: "" }),
      copy(13, { name: "oda", role: "", description: "" }),
      { id: 12, data: { name: "Annan", role: "", description: "" } },
    ];
    const linked = [
      session(1, 1, { npcs: [{ stashId: 11, name: "Oda" }, { name: "Oda" }] }),
      session(2, 2, { npcs: [{ stashId: 10, name: "gammal kopia" }] }),
    ];
    const [empty, post] = planNpcMerge(linked, entries);
    // A linked card reads as its entry: grouped on the entry's text.
    expect(empty.cards.map((c) => [c.sessionId, c.index])).toEqual([[1, 0], [1, 1]]);
    expect(empty.keep).toBe(11);
    // 13 has the same text and is placed nowhere: a copy's entry whose card was removed.
    expect(empty.remove).toEqual([13]);
    expect(post.text).toEqual({ name: "Oda", role: "Post", description: "Från förrådet" });
    expect(post).toMatchObject({ keep: 10, remove: [] });
  });

  it("never merges cards of entries made on purpose, nor removes or rewrites those entries", () => {
    const entries = [
      { id: 20, data: { name: "Vakten", role: "Vid porten", description: "" } },
      { id: 21, data: { name: "Vakten", role: "Vid bron", description: "" } },
    ];
    const data = [
      session(1, 1, { npcs: [{ stashId: 20, name: "Vakten" }, { name: "Vakten", role: "Kopia" }] }),
      session(2, 2, { npcs: [{ stashId: 21, name: "Vakten" }] }),
    ];
    const groups = planNpcMerge(data, entries);
    // Only the copy is a group; it gets an entry of its own, and the two
    // entries with the same name are listed for the DM.
    expect(groups).toHaveLength(1);
    expect(groups[0].cards.map((c) => [c.sessionId, c.index])).toEqual([[1, 1]]);
    expect(groups[0]).toMatchObject({ keep: null, remove: [], sameName: [20, 21] });
  });

  it("leaves out the groups it is told to skip, every text of that name", () => {
    expect(planNpcMerge(sessions, [], new Set(["oda"])).map((g) => g.key)).toEqual(["vakten"]);
    expect(planNpcMerge(sessions, [], new Set(["vakten"])).map((g) => g.key)).toEqual(["oda", "oda", "oda"]);
  });
});

describe("mergedSessionData", () => {
  it("points every card of the group at the entry with its text, keeps the per-session fields and moves renamed links", () => {
    const data = {
      npcs: [{ name: " oda ", role: "x", description: "y", disposition: "arg", day: "2" }, { name: "Vakten" }],
      readAloud: [{ title: "Kajen", linkedType: "npc", linkedTo: " oda " }],
    };
    const [oda] = planNpcMerge([session(2, 2, data)], []);
    const out = mergedSessionData(data, [{ cards: oda.cards, text: { name: "Oda", role: "Färjkarl", description: "Ny" }, id: 10 }], 2);
    expect(out.npcs).toEqual([
      { name: "Oda", role: "Färjkarl", description: "Ny", disposition: "arg", day: "2", stashId: 10 },
      { name: "Vakten" },
    ]);
    expect(out.readAloud).toEqual([{ title: "Kajen", linkedType: "npc", linkedTo: "Oda" }]);
  });

  it("changes nothing when the cards already point at the entry with its text", () => {
    const data = { npcs: [{ stashId: 10, name: "Oda", role: "", description: "" }] };
    const [oda] = planNpcMerge([session(1, 1, data)], [copy(10, { name: "Oda", role: "", description: "" })]);
    expect(mergedSessionData(data, [{ cards: oda.cards, text: oda.text, id: 10 }], 1)).toEqual({});
  });
});
