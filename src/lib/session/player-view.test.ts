import { describe, expect, it } from "vitest";
import { SessionDataSchema, sessionState } from "@/lib/schemas/session";
import { filterSessionForPlayer, shownStashIds, type PlayerSessionEquipment, type PlayerSessionItem } from "./player-view";

// The real filter the player-view route applies: what reaches a player of
// a session with content hidden from players, shared with one character,
// and shared with everyone.

const session = {
  npcs: [
    { name: "Open Npc", status: "used", visibleTo: "all" },
    { name: "Secret Npc", status: "used", visibleTo: "dm" },
    { name: "Mira's Npc", status: "used", visibleTo: ["Mira"] },
    { name: "Mira's Old Npc", status: "used", visibleTo: "Mira" },
  ],
  items: [
    { name: "Open Item", found: true, visibleTo: "all" },
    { name: "Secret Item", found: true, visibleTo: "dm" },
  ],
  // Equipment is hidden from players by default.
  equipment: [{ name: "Planned Loot" }],
  eventLog: [
    { text: "Open event", visibleTo: "all" },
    { text: "Secret event", visibleTo: "dm" },
  ],
};

function seen(characterName: string | null): string[] {
  const viewer = characterName === null ? null : { id: 7, name: characterName };
  const out = filterSessionForPlayer(session, viewer, "started") as Record<string, { name?: string; text?: string }[]>;
  return [...out.npcs, ...out.items, ...out.equipment, ...out.eventLog].map((e) => e.name ?? e.text ?? "");
}

const OPEN = ["Open Npc", "Open Item", "Open event"];

describe("filterSessionForPlayer", () => {
  it("a player sees what everyone sees and what is shared with their character", () => {
    expect(seen("Mira")).toEqual(["Open Npc", "Mira's Npc", "Mira's Old Npc", "Open Item", "Open event"]);
    expect(seen("Arvid")).toEqual(OPEN);
    expect(seen(null)).toEqual(OPEN);
  });

  it.each(["dm", "DM", " dm ", "all"])("a character called %j sees only what everyone sees", (name) => {
    expect(seen(name)).toEqual(OPEN);
  });
});

describe("filterSessionForPlayer sends only what the player is shown", () => {
  it("leaves out visibleTo, plannedLocation, linkedTo, stashId and notes", () => {
    const out = filterSessionForPlayer(
      {
        items: [{ name: "Ring", description: "Gold", found: true, plannedLocation: "Secret Vault", stashId: 7, visibleTo: ["Mira", "Bo"], notes: "cursed" }],
        readAloud: [{ title: "Door", text: "It creaks", read: true, linkedType: "npc", linkedTo: "Hidden Traitor", day: 1, time: "night" }],
        npcs: [{ name: "Guard", status: "used", plannedLocation: "Secret Vault", visibleTo: "all", day: 1, time: "night", visibleToRefs: [{ id: 9, name: "Bo" }] }],
      },
      { id: 7, name: "Mira" }, "started",
    );
    const json = JSON.stringify(out);
    for (const leak of ["Secret Vault", "Hidden Traitor", "stashId", "visibleTo", "Refs", "cursed", "\"Bo\""]) expect(json).not.toContain(leak);
    expect(json).toContain("Ring");
    expect(json).toContain("It creaks");
  });
});

describe("filterSessionForPlayer keys on the character's id", () => {
  const data = {
    npcs: [{ name: "Aria's Npc", status: "used", visibleTo: ["Aria"], visibleToRefs: [{ id: 1, name: "Aria" }] }],
    items: [{ name: "Aria's Map", givenTo: ["Aria"], givenToRefs: [{ id: 1, name: "Aria" }], visibleTo: "dm" }],
    equipment: [{ name: "Aria's Blade", givenTo: ["Aria"], givenToRefs: [{ id: 1, name: "Aria" }] }],
    eventLog: [{ text: "Old secret", visibleTo: ["Aria"] }],
  };
  const names = (viewer: { id: number; name: string }): string[] => {
    const out = filterSessionForPlayer(data, viewer, "started") as Record<string, { name?: string; text?: string }[]>;
    return [...out.npcs, ...out.items, ...out.equipment, ...out.eventLog].map((e) => e.name ?? e.text ?? "");
  };

  it("the character it was shared with sees it, also after a rename", () => {
    expect(names({ id: 1, name: "Aria" })).toEqual(["Aria's Npc", "Aria's Map", "Aria's Blade", "Old secret"]);
    expect(names({ id: 1, name: "Aria the Bold" })).toEqual(["Aria's Npc", "Aria's Map", "Aria's Blade"]);
  });

  it("a new character with the same name sees only what was stored without an id", () => {
    expect(names({ id: 2, name: "Aria" })).toEqual(["Old secret"]);
  });

  it("marks what was handed to this character, so the page lists it as received", () => {
    const mine = filterSessionForPlayer(data, { id: 1, name: "Aria" }, "started") as Record<string, { givenToMe?: boolean }[]>;
    expect(mine.items[0].givenToMe).toBe(true);
    const shared = filterSessionForPlayer(
      { items: [{ name: "Open Map", found: true, givenTo: ["Aria"], givenToRefs: [{ id: 1, name: "Aria" }] }] },
      { id: 2, name: "Aria" }, "started",
    ) as Record<string, { givenToMe?: boolean; givenTo?: string[] }[]>;
    expect(shared.items[0]).toMatchObject({ givenToMe: false, givenTo: ["Aria"] });
  });

  it("an item card with a stash entry stays hidden from its holder until it is found in this session", () => {
    const viewer = { id: 1, name: "Aria" };
    const card = { name: "Map", stashId: 10, givenTo: ["Aria"], givenToRefs: [viewer], visibleTo: "dm" };
    const shown = (found: boolean): string[] =>
      (filterSessionForPlayer({ items: [{ ...card, found }] }, viewer, "started") as { items: { name: string }[] }).items.map((it) => it.name);
    expect(shown(false)).toEqual([]);
    expect(shown(true)).toEqual(["Map"]);
  });

  it("gives items and equipment exactly the shape the player page reads (PlayerSessionItem, PlayerSessionEquipment)", () => {
    const out = filterSessionForPlayer(
      {
        items: [{ name: "Map", description: "Old", found: true, givenTo: ["Aria"], givenToRefs: [{ id: 1, name: "Aria" }], notes: "dm" }],
        equipment: [{ name: "Blade", type: "weapon", rarity: "rare", givenTo: ["Aria"], givenToRefs: [{ id: 1, name: "Aria" }], visibleTo: "dm" }],
      },
      { id: 1, name: "Aria" }, "started",
    ) as { items: PlayerSessionItem[]; equipment: PlayerSessionEquipment[] };
    const item: PlayerSessionItem = { name: "Map", description: "Old", found: true, givenTo: ["Aria"], givenToMe: true };
    const equipment: PlayerSessionEquipment = {
      name: "Blade", type: "weapon", rarity: "rare", description: "", specialEffect: "", givenTo: ["Aria"], givenToMe: true,
    };
    expect(out.items).toEqual([item]);
    expect(out.equipment).toEqual([equipment]);
  });
});

describe("shownStashIds: the stash entries the player view reads", () => {
  const data = SessionDataSchema.parse({
    npcs: [
      { stashId: 1, name: "Met", status: "used" },
      { stashId: 2, name: "Not met", status: "unused" },
    ],
    places: [
      { stashId: 3, name: "Visited", visited: true },
      { stashId: 4, name: "Planned", visited: false },
    ],
    items: [
      { stashId: 5, name: "Found", found: true },
      { stashId: 6, name: "Lying there", found: false },
      // Found here, hidden from everyone else: an entry with a stash card shows its holder only once found.
      { stashId: 7, name: "Handed over", found: true, visibleTo: "dm", givenTo: ["Aria"], givenToRefs: [{ id: 1, name: "Aria" }] },
      { name: "Own copy", found: true },
    ],
    equipment: [
      { stashId: 8, name: "Hidden loot" },
      { stashId: 9, name: "Shown loot", visibleTo: "all" },
    ],
    encounters: [
      { name: "Fight", location: "Mill", locationRef: { id: 10, name: "Mill" }, status: "started" },
      { name: "Renamed by name only", location: "Barn", locationRef: { id: 11, name: "Mill" }, status: "started" },
      { name: "Later", location: "Cave", locationRef: { id: 12, name: "Cave" }, status: "planned" },
    ],
  });

  it("gives the entries of what the player is shown, and the places of shown scenes while their ref holds", () => {
    expect(shownStashIds(data, { id: 1, name: "Aria" })).toEqual([1, 3, 5, 7, 9, 10]);
    expect(shownStashIds(data, null)).toEqual([1, 3, 5, 9, 10]);
  });

  it("matches what the filter lets through", () => {
    const out = filterSessionForPlayer(data, null, "started") as Record<string, { name: string }[]>;
    expect([...out.npcs, ...out.places, ...out.items, ...out.equipment].map((e) => e.name)).toEqual(["Met", "Visited", "Found", "Own copy", "Shown loot"]);
  });
});

// A planned session shows the players nothing, and hook
// and prolog come with a started or locked one.
describe("filterSessionForPlayer by session state", () => {
  const story = { hook: "The bell", prolog: "Fog", eventLog: [{ text: "Open event" }] };
  it("gives a started or locked session's hook and prolog", () => {
    for (const state of ["started", "locked"] as const) {
      expect(filterSessionForPlayer(story, null, state)).toMatchObject({ hook: "The bell", prolog: "Fog", eventLog: [{ text: "Open event" }] });
    }
  });
  it("gives nothing of a planned session", () => {
    expect(filterSessionForPlayer(story, null, "planned")).toEqual({});
  });
});

describe("sessionState", () => {
  it("reads locked from the status first, then whether the session has started", () => {
    expect(sessionState({ status: "locked", started: false })).toBe("locked");
    expect(sessionState({ status: "locked", started: true })).toBe("locked");
    expect(sessionState({ status: "active", started: true })).toBe("started");
    expect(sessionState({ status: "active", started: false })).toBe("planned");
  });
});
