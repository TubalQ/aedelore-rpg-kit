import { describe, expect, it } from "vitest";
import { formatViolation, parseCspReport, redactUrl } from "@/lib/csp/report";

describe("redactUrl", () => {
  it("drops query and fragment from a URL", () => {
    expect(redactUrl("https://aedelore.nu/api/auth/callback/keycloak?code=secret&state=x#y")).toBe(
      "https://aedelore.nu/api/auth/callback/keycloak",
    );
  });

  it("keeps keywords and reduces other schemes to the scheme", () => {
    expect(redactUrl("inline")).toBe("inline");
    expect(redactUrl("eval")).toBe("eval");
    expect(redactUrl("data:image/png;base64,AAAA")).toBe("data:");
  });

  it("strips control characters, so a report cannot forge log lines", () => {
    expect(redactUrl("inline\n[csp] fake line")).toBe("inline[csp] fake line");
  });

  it("caps the length", () => {
    expect(redactUrl(`https://example.org/${"a".repeat(500)}`).length).toBeLessThanOrEqual(200);
  });
});

describe("parseCspReport", () => {
  it("reads the report-uri shape", () => {
    const violations = parseCspReport({
      "csp-report": {
        "document-uri": "https://app.example.com/wiki/the-world/intro?x=1",
        "violated-directive": "script-src-elem",
        "effective-directive": "script-src-elem",
        "blocked-uri": "inline",
        "source-file": "https://app.example.com/wiki/the-world/intro?x=1",
        "line-number": 12,
        disposition: "report",
      },
    });
    expect(violations).toEqual([{
      directive: "script-src-elem",
      blocked: "inline",
      document: "/wiki/the-world/intro",
      source: "https://app.example.com/wiki/the-world/intro:12",
      disposition: "report",
    }]);
  });

  it("takes the directive name from violated-directive when effective-directive is missing", () => {
    const [v] = parseCspReport({ "csp-report": { "violated-directive": "img-src 'self' data: blob:", "blocked-uri": "https://cdn.example.org/a.png" } }) ?? [];
    expect(v.directive).toBe("img-src");
    expect(v.blocked).toBe("https://cdn.example.org/a.png");
    expect(v.disposition).toBe("unknown");
  });

  it("reads the Reporting API shape and skips other report types", () => {
    const violations = parseCspReport([
      { type: "deprecation", url: "https://aedelore.nu/", body: { id: "x" } },
      {
        type: "csp-violation",
        url: "https://aedelore.nu/characters/7",
        body: { effectiveDirective: "img-src", blockedURL: "https://evil.example/p.gif?c=1", disposition: "enforce", lineNumber: 3, sourceFile: "https://aedelore.nu/_next/static/chunks/a.js" },
      },
    ]);
    expect(violations).toEqual([{
      directive: "img-src",
      blocked: "https://evil.example/p.gif",
      document: "/characters/7",
      source: "https://aedelore.nu/_next/static/chunks/a.js:3",
      disposition: "enforce",
    }]);
  });

  it("tolerates odd field types instead of refusing the report", () => {
    const [v] = parseCspReport({ "csp-report": { "blocked-uri": 42, "line-number": "x", "effective-directive": "style-src" } }) ?? [];
    expect(v).toEqual({ directive: "style-src", blocked: "unknown", document: "", source: null, disposition: "unknown" });
  });

  it("logs at most ten violations from one batch", () => {
    const one = { type: "csp-violation", body: { effectiveDirective: "img-src", blockedURL: "inline" } };
    expect(parseCspReport(Array.from({ length: 50 }, () => one))).toHaveLength(10);
  });

  it("is null for anything else", () => {
    expect(parseCspReport({ hello: "world" })).toBeNull();
    expect(parseCspReport("csp")).toBeNull();
    expect(parseCspReport(null)).toBeNull();
    expect(parseCspReport(Array.from({ length: 101 }, () => ({})))).toBeNull();
  });
});

describe("formatViolation", () => {
  it("is one short line", () => {
    expect(formatViolation({ directive: "script-src-elem", blocked: "inline", document: "/wiki", source: null, disposition: "report" })).toBe(
      "[csp] report script-src-elem blocked=inline page=/wiki",
    );
  });
});
