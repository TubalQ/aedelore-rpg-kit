import { describe, expect, it, vi } from "vitest";

// The DB client is not needed for the pure conflict rule.
vi.mock("@/lib/db/client", () => ({ db: {} }));

import { importSlugConflict } from "./wiki";
import { CodedHttpError } from "@/lib/api/http-error";

describe("importSlugConflict", () => {
  it("lets an import with no taken and no repeated address run", () => {
    expect(importSlugConflict([], [])).toBeNull();
  });

  it("gives one taken address the code of a single new page", () => {
    const err = importSlugConflict([], ["griffin"]);
    expect(err).toBeInstanceOf(CodedHttpError);
    expect(err).toMatchObject({ status: 409, code: "wikiSlugTaken", params: { slug: "griffin" } });
    expect(err?.message).toBe('There is already a page at the address "griffin" in this book.');
  });

  it("names every taken address when there are several", () => {
    const err = importSlugConflict([], ["griffin", "hydra"]);
    expect(err).toMatchObject({ status: 409, code: "wikiSlugsTaken", params: { slugs: "griffin, hydra" } });
    expect(err?.message).toBe("There are already pages at these addresses in this book: griffin, hydra.");
  });

  it("says an address the import has twice first, since the book does not have it", () => {
    const err = importSlugConflict(["hydra"], ["griffin"]);
    expect(err).toMatchObject({ status: 409, code: "wikiImportSlugTwice", params: { slugs: "hydra" } });
  });
});
