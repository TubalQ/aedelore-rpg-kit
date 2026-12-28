import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Expand/contract: a deploy migrates the database before the new code starts,
// and can roll the code back, never the database. So every migration must work
// with the code version before it: add first (expand), remove only when no
// released version uses it any more (contract, in a later release).
//
// A step that can break the previous code (drops, renames, changes a type,
// tightens NOT NULL, deletes data) passes only with a comment
// "-- contract: <why the previous code copes>" in the same statement.
//
// The migrations up to and including LAST_BEFORE_RULE predate the rule and are not checked.

const LAST_BEFORE_RULE = "0003_wiki_search_no_spoilers";

const DESTRUCTIVE: [RegExp, string][] = [
  [/\bDROP\s+TABLE\b/i, "DROP TABLE"],
  [/\bDROP\s+COLUMN\b/i, "DROP COLUMN"],
  [/\bRENAME\b/i, "RENAME"],
  [/\bALTER\s+COLUMN\s+\S+\s+(SET\s+DATA\s+)?TYPE\b/i, "column type change"],
  [/\bSET\s+NOT\s+NULL\b/i, "SET NOT NULL"],
  [/\bTRUNCATE\b/i, "TRUNCATE"],
  [/\bDELETE\s+FROM\b/i, "DELETE FROM"],
  [/\bDROP\s+(TYPE|SCHEMA|FUNCTION|VIEW)\b/i, "DROP of a type, schema, function or view"],
];

type Entry = { tag: string };

function contractViolations(tag: string, sqlText: string): string[] {
  const out: string[] = [];
  for (const stmt of sqlText.split("--> statement-breakpoint")) {
    const code = stmt.replace(/--[^\n]*/g, "");
    for (const [re, label] of DESTRUCTIVE) {
      if (re.test(code) && !/--\s*contract:\s*\S/i.test(stmt)) {
        out.push(`${tag}: ${label} without "-- contract: <reason>"`);
      }
    }
  }
  return out;
}

describe("migrations follow expand/contract", () => {
  const dir = join(process.cwd(), "drizzle");
  const journal = JSON.parse(readFileSync(join(dir, "meta", "_journal.json"), "utf8")) as { entries: Entry[] };
  const cut = journal.entries.findIndex((e) => e.tag === LAST_BEFORE_RULE);

  it("the cut-off is in the journal", () => {
    expect(cut).toBeGreaterThanOrEqual(0);
  });

  it("every step that can break the previous code has a reason", () => {
    const problems = journal.entries
      .slice(cut + 1)
      .flatMap((e) => contractViolations(e.tag, readFileSync(join(dir, `${e.tag}.sql`), "utf8")));
    expect(problems).toEqual([]);
  });

  it("the rule knows destructive steps and accepts a reason", () => {
    expect(contractViolations("x", 'ALTER TABLE "a" DROP COLUMN "b";')).toHaveLength(1);
    expect(contractViolations("x", 'ALTER TABLE "a" ALTER COLUMN "b" SET NOT NULL;')).toHaveLength(1);
    expect(contractViolations("x", 'ALTER TABLE "a" RENAME COLUMN "b" TO "c";')).toHaveLength(1);
    expect(contractViolations("x", '-- contract: nothing reads b any more\nALTER TABLE "a" DROP COLUMN "b";')).toEqual([]);
    expect(contractViolations("x", 'ALTER TABLE "a" ADD COLUMN "b" text;\n--> statement-breakpoint\nCREATE INDEX "i" ON "a" ("b");')).toEqual([]);
    // A comment that only names the words is no step.
    expect(contractViolations("x", '-- no DROP COLUMN here\nALTER TABLE "a" ADD COLUMN "b" text;')).toEqual([]);
  });
});
