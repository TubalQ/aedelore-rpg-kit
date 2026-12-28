import { describe, expect, it } from "vitest";
import { buildCsp, createNonce, cspHeaderName, issuerOrigin, parseCspMode } from "@/lib/csp/policy";

function directives(policy: string): Map<string, string[]> {
  return new Map(
    policy.split("; ").map((d) => {
      const [name, ...values] = d.split(" ");
      return [name, values];
    }),
  );
}

describe("parseCspMode", () => {
  it("defaults to report when unset or empty", () => {
    expect(parseCspMode(undefined)).toEqual({ mode: "report", invalid: false });
    expect(parseCspMode("  ")).toEqual({ mode: "report", invalid: false });
  });

  it("reads the three modes, ignoring case and spaces", () => {
    expect(parseCspMode("enforce").mode).toBe("enforce");
    expect(parseCspMode(" Report ").mode).toBe("report");
    expect(parseCspMode("OFF").mode).toBe("off");
  });

  it("falls back to report on a typo, so the policy is never switched off by mistake", () => {
    expect(parseCspMode("enforced")).toEqual({ mode: "report", invalid: true });
    expect(parseCspMode("false")).toEqual({ mode: "report", invalid: true });
  });
});

describe("cspHeaderName", () => {
  it("is Report-Only in report mode, the blocking header in enforce, none when off", () => {
    expect(cspHeaderName("report")).toBe("content-security-policy-report-only");
    expect(cspHeaderName("enforce")).toBe("content-security-policy");
    expect(cspHeaderName("off")).toBeNull();
  });
});

describe("createNonce", () => {
  it("is 128 random bits in base64, new every time", () => {
    const a = createNonce();
    const b = createNonce();
    expect(a).toMatch(/^[A-Za-z0-9+/]{22}==$/);
    expect(Buffer.from(a, "base64")).toHaveLength(16);
    expect(a).not.toBe(b);
  });
});

describe("issuerOrigin", () => {
  it("keeps only the origin of the issuer", () => {
    expect(issuerOrigin("https://auth.example.org/realms/game")).toBe("https://auth.example.org");
    expect(issuerOrigin("http://localhost:8080/realms/dev")).toBe("http://localhost:8080");
  });

  it("is null when unset, not a URL or not http(s)", () => {
    expect(issuerOrigin(undefined)).toBeNull();
    expect(issuerOrigin("")).toBeNull();
    expect(issuerOrigin("auth.example.org/realms/game")).toBeNull();
    expect(issuerOrigin("javascript:alert(1)")).toBeNull();
  });
});

describe("buildCsp", () => {
  const nonce = "abc123abc123abc123abcw==";
  const policy = buildCsp({ nonce, authOrigin: "https://auth.example.org", dev: false });
  const d = directives(policy);

  it("lets only scripts with this request's nonce run, and what they load", () => {
    expect(d.get("script-src")).toEqual(["'self'", `'nonce-${nonce}'`, "'strict-dynamic'"]);
    expect(policy).not.toContain("unsafe-eval");
    expect(d.get("script-src")).not.toContain("'unsafe-inline'");
  });

  it("has the decided directives", () => {
    expect(d.get("default-src")).toEqual(["'self'"]);
    expect(d.get("style-src")).toEqual(["'self'", "'unsafe-inline'"]);
    expect(d.get("img-src")).toEqual(["'self'", "data:", "blob:"]);
    expect(d.get("connect-src")).toEqual(["'self'"]);
    expect(d.get("frame-ancestors")).toEqual(["'none'"]);
    expect(d.get("base-uri")).toEqual(["'self'"]);
    expect(d.get("object-src")).toEqual(["'none'"]);
    expect(d.get("report-uri")).toEqual(["/api/csp-report"]);
  });

  it("allows the sign-in provider as a form target", () => {
    expect(d.get("form-action")).toEqual(["'self'", "https://auth.example.org"]);
    const without = directives(buildCsp({ nonce, authOrigin: null, dev: false }));
    expect(without.get("form-action")).toEqual(["'self'"]);
  });

  it("adds unsafe-eval only for next dev", () => {
    const dev = directives(buildCsp({ nonce, authOrigin: null, dev: true }));
    expect(dev.get("script-src")).toContain("'unsafe-eval'");
  });

  it("never puts a nonce in style-src, which would switch unsafe-inline off for styles", () => {
    expect(d.get("style-src")?.some((v) => v.startsWith("'nonce-"))).toBe(false);
  });

  it("is one header line with no stray whitespace", () => {
    expect(policy).not.toMatch(/\s{2,}|\n/);
    expect(policy).toBe(policy.trim());
  });
});
