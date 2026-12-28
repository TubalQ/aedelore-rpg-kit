import { describe, expect, it } from "vitest";
import { SessionDataSchema } from "@/lib/schemas/session";
import { linkSessionCharacters, type CampaignRoster } from "./character-refs";
import { filterSessionForPlayer } from "./player-view";
import {
  namesOutside,
  seesIt,
  shownTo,
  toChosen,
  toDmOnly,
  toEveryone,
  visibilityMode,
  withCharacter,
  withoutName,
  type Visibility,
} from "./visibility";

// The web sets who sees a session entry as everyone, the DM only or
// chosen characters, stored as the MCP stores it (names plus their ids).

const aria = { id: 1, name: "Aria" };
const bo = { id: 2, name: "Bo" };
const live = [aria, bo];
const roster: CampaignRoster = { live, names: new Map([[1, "Aria"], [2, "Bo"]]) };

const all: Visibility = { visibleTo: "all", visibleToRefs: [] };
const dm: Visibility = { visibleTo: "dm", visibleToRefs: [] };

describe("visibilityMode", () => {
  it("reads everyone, the DM only and chosen characters from every stored form", () => {
    expect(visibilityMode("all")).toBe("all");
    expect(visibilityMode(["Aria", "all"])).toBe("all");
    expect(visibilityMode("dm")).toBe("dm");
    expect(visibilityMode(["Aria"])).toBe("chosen");
    expect(visibilityMode("Aria")).toBe("chosen");
    expect(visibilityMode([])).toBe("chosen");
  });
});

describe("withCharacter", () => {
  it("stores a chosen character as its name and its id", () => {
    const v = withCharacter(toChosen(all), aria, true);
    expect(v).toEqual({ visibleTo: ["Aria"], visibleToRefs: [aria] });
    expect(withCharacter(v, bo, true)).toEqual({ visibleTo: ["Aria", "Bo"], visibleToRefs: [aria, bo] });
  });

  it("hides the entry from every player when the last character is unticked: an empty list is never stored", () => {
    expect(withCharacter({ visibleTo: ["Aria"], visibleToRefs: [aria] }, aria, false)).toEqual(dm);
  });

  it("unticks a name stored without an id, and keeps a name another character with an id still holds", () => {
    expect(withCharacter({ visibleTo: ["Aria", "Bo"], visibleToRefs: [bo] }, aria, false)).toEqual({ visibleTo: ["Bo"], visibleToRefs: [bo] });
    const twoArias: Visibility = { visibleTo: ["Aria"], visibleToRefs: [{ id: 9, name: "Aria" }, aria] };
    expect(withCharacter(twoArias, aria, false)).toEqual({ visibleTo: ["Aria"], visibleToRefs: [{ id: 9, name: "Aria" }] });
  });

  it("ticks a character whose name is held by another id (one in the trash) by its own id", () => {
    const v = withCharacter({ visibleTo: ["Aria"], visibleToRefs: [{ id: 9, name: "Aria" }] }, aria, true);
    expect(v.visibleTo).toEqual(["Aria"]);
    expect(seesIt(v, aria)).toBe(true);
    expect(seesIt(v, { id: 9, name: "Aria" })).toBe(true);
  });

  it("returns the entry itself when nothing changes", () => {
    const v: Visibility = { visibleTo: ["Aria"], visibleToRefs: [aria] };
    expect(withCharacter(v, aria, true)).toBe(v);
    expect(withCharacter(v, bo, false)).toBe(v);
  });
});

describe("switching between everyone, the DM only and chosen characters", () => {
  it("hides a list from every player and gives it back to the same characters", () => {
    const list: Visibility = { visibleTo: ["Aria", "Bo"], visibleToRefs: [aria, bo] };
    const hidden = toDmOnly(list);
    expect(hidden).toEqual({ visibleTo: "dm", visibleToRefs: [aria, bo] });
    expect(seesIt(hidden, aria)).toBe(false);
    expect(toChosen(hidden)).toEqual(list);
  });

  it("gives a hidden entry back to its characters under the names they have now", () => {
    const hidden: Visibility = { visibleTo: "dm", visibleToRefs: [{ id: 1, name: "Aria the Young" }] };
    expect(toChosen(hidden, live)).toEqual({ visibleTo: ["Aria"], visibleToRefs: [aria] });
    expect(toChosen(hidden)).toEqual({ visibleTo: ["Aria the Young"], visibleToRefs: [{ id: 1, name: "Aria the Young" }] });
  });

  it("chooses nobody when coming from an entry that was never shared with chosen characters", () => {
    expect(toChosen(all)).toEqual(dm);
    expect(toChosen(dm)).toBe(dm);
  });

  it("shows it to everyone and keeps the chosen ids, so that choosing again gives it back to them", () => {
    const list: Visibility = { visibleTo: ["Aria"], visibleToRefs: [aria] };
    const everyone = toEveryone(list);
    expect(everyone).toEqual({ visibleTo: "all", visibleToRefs: [aria] });
    expect(visibilityMode(everyone.visibleTo)).toBe("all");
    expect(seesIt(everyone, bo)).toBe(true);
    expect(toChosen(everyone)).toEqual(list);
    expect(toChosen(toEveryone(toDmOnly(list)))).toEqual(list);
    expect(toDmOnly(everyone)).toEqual({ visibleTo: "dm", visibleToRefs: [aria] });
    expect(toEveryone(all)).toBe(all);
    expect(toDmOnly(dm)).toBe(dm);
  });
});

describe("namesOutside and withoutName", () => {
  it("lists a name that stands for no character in the campaign, and removes it", () => {
    const v: Visibility = { visibleTo: ["Aria", "Ghost", "Bo"], visibleToRefs: [aria, { id: 9, name: "Bo" }] };
    expect(namesOutside(v, live)).toEqual(["Ghost", "Bo"]);
    expect(withoutName(v, "Ghost")).toEqual({ visibleTo: ["Aria", "Bo"], visibleToRefs: [aria, { id: 9, name: "Bo" }] });
    expect(withoutName({ visibleTo: "Ghost", visibleToRefs: [] }, "Ghost")).toEqual(dm);
  });
});

describe("shownTo", () => {
  it("names who sees it besides the DM, holders of the item included", () => {
    expect(shownTo(all, ["Bo"])).toBe("all");
    expect(shownTo(dm)).toEqual([]);
    expect(shownTo(dm, ["Bo"])).toEqual(["Bo"]);
    expect(shownTo({ visibleTo: ["Aria"], visibleToRefs: [aria] }, ["Aria", "Bo"])).toEqual(["Aria", "Bo"]);
    expect(shownTo({ visibleTo: "Aria", visibleToRefs: [] })).toEqual(["Aria"]);
  });
});

describe("an entry shared with a chosen character, through the save and the player view", () => {
  // What the web writes (withCharacter) is linked on save (linkSessionCharacters)
  // and filtered for each player (filterSessionForPlayer), as the route does.
  function seenBy(viewer: { id: number; name: string }, v: Visibility): string[] {
    const npcs = SessionDataSchema.shape.npcs.parse([{ name: "Spy", status: "used", ...v }]);
    const events = SessionDataSchema.shape.eventLog.parse([{ text: "A letter", ...v }]);
    const saved = linkSessionCharacters({ npcs, eventLog: events }, roster);
    const out = filterSessionForPlayer(saved, viewer, "started") as { npcs: { name: string }[]; eventLog: { text: string }[] };
    return [...out.npcs.map((n) => n.name), ...out.eventLog.map((e) => e.text)];
  }

  it("shows the entry to the chosen character and hides it from another", () => {
    const v = withCharacter(toChosen(all), aria, true);
    expect(seenBy(aria, v)).toEqual(["Spy", "A letter"]);
    expect(seenBy(bo, v)).toEqual([]);
  });

  it("goes by the id: a character that takes the chosen one's name does not see it", () => {
    const v = withCharacter(toChosen(all), aria, true);
    expect(seenBy({ id: 5, name: "Aria" }, v)).toEqual([]);
  });

  it("hides it from the chosen character too while it is the DM's only, and shows it to them again", () => {
    const hidden = toDmOnly(withCharacter(toChosen(all), aria, true));
    expect(seenBy(aria, hidden)).toEqual([]);
    expect(seenBy(aria, toChosen(hidden))).toEqual(["Spy", "A letter"]);
  });
});
