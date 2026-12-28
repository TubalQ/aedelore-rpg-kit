import { describe, expect, it } from "vitest";
import { translate } from "@/lib/i18n";
import type { ChatSummary } from "@/lib/schemas/chat";
import { chatTime, directThreads, personLabel, unreadText } from "./people";

// How the chat names people: never the account name, the DM as "DM".

const t = (key: Parameters<typeof translate>[0], vars?: Record<string, string | number>): string => translate(key, "en", vars);

describe("the chat's names", () => {
  it("shows the character's name with the display name under it, and the DM as DM", () => {
    expect(personLabel({ id: "a", role: "player", characterName: "Aria", displayName: "mira" }, t)).toEqual({ name: "Aria", detail: "mira" });
    expect(personLabel({ id: "a", role: "player", characterName: null, displayName: "mira" }, t)).toEqual({ name: "mira", detail: null });
    expect(personLabel({ id: "a", role: "player", characterName: null, displayName: null }, t)).toEqual({ name: "Player", detail: null });
    expect(personLabel({ id: "d", role: "dm", characterName: "Guide", displayName: "gm" }, t)).toEqual({ name: "DM", detail: "gm" });
    expect(personLabel(undefined, t).name).toBe("Player");
  });

  it("caps the badge", () => {
    expect(unreadText(5, 99)).toBe("5");
    expect(unreadText(100, 99)).toBe("99+");
  });

  it("pairs each person with their conversation and block: unread first, then the most recent, then the summary's order", () => {
    const summary: ChatSummary = {
      me: "me",
      isDm: false,
      paused: false,
      people: [
        { id: "d", role: "dm", characterName: null, displayName: "gm" },
        { id: "a", role: "player", characterName: "Ada", displayName: null },
        { id: "p", role: "player", characterName: "Bo", displayName: null },
        { id: "q", role: "player", characterName: "Cy", displayName: null },
        { id: "r", role: "player", characterName: "Di", displayName: null },
      ],
      threads: [
        { with: "group", unread: 0, lastId: null, lastAt: null },
        { with: "p", unread: 2, lastId: 9, lastAt: "2026-12-15T10:00:00.000Z" },
        { with: "q", unread: 0, lastId: 12, lastAt: "2026-12-15T10:05:00.000Z" },
        { with: "r", unread: 0, lastId: 4, lastAt: "2026-12-15T09:00:00.000Z" },
      ],
      blocked: ["p"],
    };
    expect(directThreads(summary).map((d) => [d.person.id, d.thread.unread, d.blocked])).toEqual([
      ["p", 2, true],
      ["q", 0, false],
      ["r", 0, false],
      ["d", 0, false],
      ["a", 0, false],
    ]);
  });
});

describe("the time of a message", () => {
  it("is written as the reader's language writes dates and the clock", () => {
    const at = new Date(2026, 11, 3, 18, 5);
    const later = new Date(2026, 11, 20);
    expect(chatTime(at.toISOString(), "sv", later)).toBe("2026-12-03 18:05");
    expect(chatTime(at.toISOString(), "en", later)).toBe("03/12/2026, 18:05");
    expect(chatTime(at.toISOString(), "es", later)).toBe("3/12/26, 18:05");
    expect(chatTime(at.toISOString(), "es", at)).toBe("18:05");
  });
});
