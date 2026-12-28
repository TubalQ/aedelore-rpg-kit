import { describe, expect, it } from "vitest";
import type { TrashData } from "@/hooks/useTrash";
import {
  CONFIRM_DELAY_MS,
  deleteClick,
  formatTrashDate,
  hasWikiTrash,
  isTrashEmpty,
  sessionTrashName,
  trashRowKey,
} from "./trash";

const empty: TrashData = { characters: [], campaigns: [], sessions: [], trashDays: 30 };
const at = "2026-11-27T12:00:00.000Z";

describe("hasWikiTrash and isTrashEmpty", () => {
  it("call a trash with nothing empty, also without the wiki lists", () => {
    expect(hasWikiTrash(empty)).toBe(false);
    expect(isTrashEmpty(empty)).toBe(true);
    expect(isTrashEmpty({ ...empty, wikiBooks: [], wikiChapters: [], wikiPages: [] })).toBe(true);
  });

  it("see wiki content in any of the three lists", () => {
    const page = { id: 1, title: "P", bookTitle: "B", deletedAt: at };
    expect(hasWikiTrash({ ...empty, wikiBooks: [{ id: 1, title: "B", deletedAt: at }] })).toBe(true);
    expect(hasWikiTrash({ ...empty, wikiChapters: [page] })).toBe(true);
    expect(hasWikiTrash({ ...empty, wikiPages: [page] })).toBe(true);
    expect(isTrashEmpty({ ...empty, wikiPages: [page] })).toBe(false);
  });

  it("see characters, campaigns and sessions", () => {
    const row = { id: 1, name: "X", deletedAt: at };
    expect(isTrashEmpty({ ...empty, characters: [row] })).toBe(false);
    expect(isTrashEmpty({ ...empty, campaigns: [row] })).toBe(false);
    expect(isTrashEmpty({ ...empty, sessions: [{ id: 1, title: null, sessionNumber: 1, campaignName: "C", deletedAt: at }] })).toBe(false);
  });
});

describe("deleteClick", () => {
  const key = trashRowKey("sessions", 4);

  it("arms a row that is not armed, also when another row is", () => {
    expect(key).toBe("sessions-4");
    expect(deleteClick(null, key, 0, 10_000)).toBe("arm");
    expect(deleteClick(trashRowKey("characters", 4), key, 0, 10_000)).toBe("arm");
  });

  it("ignores the confirming click that comes too soon, as in a double click", () => {
    expect(deleteClick(key, key, 10_000, 10_000)).toBe("wait");
    expect(deleteClick(key, key, 10_000, 10_000 + CONFIRM_DELAY_MS - 1)).toBe("wait");
  });

  it("deletes on a confirming click after the delay", () => {
    expect(deleteClick(key, key, 10_000, 10_000 + CONFIRM_DELAY_MS)).toBe("delete");
  });
});

describe("formatTrashDate", () => {
  it("writes the date in the player's language", () => {
    expect(formatTrashDate(at, "en")).toBe(new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }));
    expect(formatTrashDate(at, "sv")).toBe(new Date(at).toLocaleDateString("sv-SE", { day: "numeric", month: "short", year: "numeric" }));
  });
});

describe("sessionTrashName", () => {
  const session = { id: 1, title: "The Ford", sessionNumber: 3, campaignName: "Westmarch", deletedAt: at };
  const untitled = (n: number) => `Session ${n}`;

  it("names the campaign and the title", () => {
    expect(sessionTrashName(session, untitled)).toBe("Westmarch · The Ford");
  });

  it("gives the number for a session without a title, or with only blanks", () => {
    expect(sessionTrashName({ ...session, title: null }, untitled)).toBe("Westmarch · Session 3");
    expect(sessionTrashName({ ...session, title: "  " }, untitled)).toBe("Westmarch · Session 3");
  });
});
