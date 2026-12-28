import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { catalogSessions, parseCatalogFile, type CatalogFile } from "./catalog-file";

// The campaign file of the operator command catalog-import: checked
// with the app's own schemas, and its sessions made into planned copies that
// point at the new stash entries. The database side is in
// src/lib/db/admin-script.db.test.ts.

const FIXTURE = readFileSync(new URL("./fixtures/catalog-file.json", import.meta.url), "utf8");

type Json = Record<string, unknown>;
const fixture = (): Json => JSON.parse(FIXTURE) as Json;
const list = (file: Json, key: "sessions" | "stash"): Json[] => file[key] as Json[];

function parsed(text: string): CatalogFile {
  const result = parseCatalogFile(text);
  if (!result.ok) throw new Error(result.problems.join("\n"));
  return result.file;
}

function problems(file: Json | string): string[] {
  const result = parseCatalogFile(typeof file === "string" ? file : JSON.stringify(file));
  if (result.ok) throw new Error("the file was accepted");
  return result.problems;
}

describe("parseCatalogFile", () => {
  it("reads the campaign, the live sessions by number and the stash, ignoring the other columns", () => {
    const file = parsed(FIXTURE);
    expect(file.campaign).toEqual({ name: "Fyren vid Kallvik", description: "Ett kort äventyr om en släckt fyr." });
    expect(file.sessions.map((s) => [s.oldNumber, s.title])).toEqual([
      [2, "Ankomsten"],
      [5, "Fyren"],
    ]);
    expect(file.trashedSessions).toBe(1);
    expect(file.stash.map((e) => [e.oldId, e.content.kind, e.sortOrder])).toEqual([
      [101, "npc", 0],
      [102, "place", 1],
      [103, "enemy", 2],
      [104, "quest", 3],
    ]);
    // Stored as the stash page stores an entry: the input schema's defaults filled in.
    expect(file.stash[2].content.data).toMatchObject({ name: "Sjörövare", maxHp: 14, role: "", notes: "" });
  });

  it("takes a missing description as empty", () => {
    const file = fixture();
    (file.campaign as Json).description = null;
    expect(parsed(JSON.stringify(file)).campaign.description).toBe("");
  });

  it("refuses text that is not JSON, and a file without its parts", () => {
    expect(problems("{ not json")).toEqual(["the file is not valid JSON"]);
    expect(problems({ campaign: { name: "X" } }).join("\n")).toMatch(/^sessions: .*\nstash: /);
  });

  it("refuses a stash kind that is not one of STASH_KINDS, and an entry its kind's schema refuses", () => {
    const file = fixture();
    list(file, "stash")[0].kind = "dragon";
    (list(file, "stash")[1].data as Json).name = "  ";
    const found = problems(file);
    expect(found.some((p) => p.startsWith("stash[0].kind:"))).toBe(true);
    // The shape is checked first: the place's name is reached once the kinds are right.
    list(file, "stash")[0].kind = "npc";
    expect(problems(file)).toEqual([expect.stringMatching(/^stash\[1\]\.data\.name: /)]);
  });

  it("refuses an id or a session number given twice, and two places with one name", () => {
    const file = fixture();
    list(file, "stash")[3].id = 101;
    list(file, "sessions")[1].session_number = 5;
    list(file, "stash").push({ id: 105, kind: "place", data: { name: "fyren " } });
    const found = problems(file);
    expect(found).toContain("stash[3].id: 101 is in the file twice");
    expect(found).toContain("sessions[1].session_number: 5 is also sessions[0]");
    expect(found).toContain('stash[4].data.name: the place "fyren" is also stash[1]');
  });

  it("refuses session data the session save refuses: an unknown key, a value of the wrong type", () => {
    const file = fixture();
    (list(file, "sessions")[0].data as Json).secret = 1;
    (list(file, "sessions")[1].data as Json).npcs = [{ stashId: 101, status: "dancing" }];
    const found = problems(file);
    expect(found).toContain("sessions[0].data: unknown keys secret");
    expect(found.some((p) => p.startsWith("sessions[1].data.npcs[0].status: "))).toBe(true);
  });

  it("refuses a title longer than a session's", () => {
    const file = fixture();
    list(file, "sessions")[0].title = "x".repeat(201);
    expect(problems(file)).toEqual([expect.stringMatching(/^sessions\[0\]\.title: /)]);
  });

  it("lists at most 20 problems", () => {
    const file = fixture();
    list(file, "stash").forEach((e) => (e.kind = "dragon"));
    for (let i = 0; i < 30; i++) list(file, "stash").push({ id: 1000 + i, kind: "dragon", data: {} });
    const found = problems(file);
    expect(found).toHaveLength(21);
    expect(found[20]).toBe("and 14 more");
  });
});

describe("catalogSessions", () => {
  const file = parsed(FIXTURE);
  const ids = new Map([
    [101, 1101],
    [102, 1102],
    [103, 1103],
    [104, 1104],
  ]);
  const { sessions, dropped } = catalogSessions(file, ids);
  const [first, second] = sessions;
  const at = (data: Json, key: string): Json[] => data[key] as Json[];

  it("numbers the sessions from 1 in the file's order", () => {
    expect(sessions.map((s) => [s.sessionNumber, s.title, s.location, s.gameLocation])).toEqual([
      [1, "Ankomsten", null, null],
      [2, "Fyren", "Kallvik", "Hemma hos Mira"],
    ]);
  });

  it("points every reference at the new entries, and clears one to an id the file has no entry for", () => {
    expect(at(first.data, "npcs").map((n) => n.stashId)).toEqual([1101, null]);
    expect(at(first.data, "items")[0]).toMatchObject({ stashId: 1104, plannedLocationRef: { id: 1102, name: "Fyren" } });
    expect(at(second.data, "places")[0].stashId).toBe(1102);
    const [encounter] = at(second.data, "encounters");
    expect(encounter.locationRef).toEqual({ id: 1102, name: "Fyren" });
    expect((encounter.enemies as Json[])[0].templateId).toBe(1103);
    expect(dropped).toEqual([404]);
  });

  it("keeps only the planning, as the import of a ready campaign does", () => {
    expect(at(first.data, "npcs")[0]).toMatchObject({ status: "unused", visibleTo: "dm" });
    expect(at(first.data, "items")[0]).toMatchObject({ found: false, givenTo: [] });
    expect(at(second.data, "places")[0].visited).toBe(false);
    const [encounter] = at(second.data, "encounters");
    expect(encounter.status).toBe("planned");
    expect((encounter.enemies as Json[])[0]).toMatchObject({ status: "fighting", hp: 14 });
    expect(second.data.eventLog).toEqual([]);
    expect(second.data.sessionNotes).toEqual({ summary: "", wentWell: "", improve: "", followUp: "" });
  });
});
