import { describe, expect, it } from "vitest";
import { gmNoticeCookies } from "./gm-notice";

describe("gmNoticeCookies", () => {
  it("remembers reading on at the book's address in every language", () => {
    const paths = gmNoticeCookies("world secrets", true).map((c) => /Path=([^;]+)/.exec(c)?.[1]);
    expect(paths.sort()).toEqual(["/es/wiki/world%20secrets", "/sv/wiki/world%20secrets", "/wiki/world%20secrets"]);
  });
});
