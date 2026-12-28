import { describe, expect, it } from "vitest";
import { safeCallback } from "./safe-callback";

describe("safeCallback", () => {
  it("keeps a path on this site with its query, so an invite keeps its code", () => {
    expect(safeCallback("/campaigns/join?code=AB12CD34")).toBe("/campaigns/join?code=AB12CD34");
  });

  it("keeps the path, query and fragment of an ordinary page", () => {
    expect(safeCallback("/characters/12")).toBe("/characters/12");
    expect(safeCallback("/wiki/book/page?x=1#part")).toBe("/wiki/book/page?x=1#part");
    expect(safeCallback("/")).toBe("/");
  });

  it("never sends the user to another origin", () => {
    for (const bad of ["https://evil.example", "//evil.example", "/\\evil.example", "javascript:alert(1)", undefined, ""]) {
      expect(safeCallback(bad)).toBe("/dashboard");
    }
  });

  it("refuses a path a browser would read as another host once it drops tab, newline or CR", () => {
    // URLSearchParams decodes callbackUrl=/%09/evil.example to "/\t/evil.example".
    for (const bad of ["/\t/evil.example", "/\n/evil.example", "/\r/evil.example", "/\t\t/evil.example", "/\r\n/evil.example"]) {
      expect(safeCallback(bad)).toBe("/dashboard");
    }
  });

  it("refuses a backslash anywhere, and any other control character", () => {
    for (const bad of ["/\\x", "/a\\b", "/\\/evil.example", "/x\u0000", "/x\u001f", "/x\u007f"]) {
      expect(safeCallback(bad)).toBe("/dashboard");
    }
  });

  it("refuses a value that does not start with a slash", () => {
    for (const bad of [" /dashboard", "\t//evil.example", "dashboard", "evil.example/x"]) {
      expect(safeCallback(bad)).toBe("/dashboard");
    }
  });

  it("hands back the parsed path, so what is checked is what the browser follows", () => {
    expect(safeCallback("/a/../b")).toBe("/b");
    expect(safeCallback("/./x")).toBe("/x");
    expect(safeCallback("/a//b")).toBe("/a//b");
  });

  it("refuses a path whose dot segments collapse into a protocol-relative host", () => {
    for (const bad of [
      "/.//evil.example",
      "/..//evil.example",
      "/a/..//evil.example",
      "/%2e//evil.example",
      "/%2e%2e//evil.example",
      "/./%2e//evil.example",
    ]) {
      expect(safeCallback(bad)).toBe("/dashboard");
    }
  });
});
