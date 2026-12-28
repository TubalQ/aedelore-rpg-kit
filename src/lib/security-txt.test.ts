import { describe, expect, it } from "vitest";
import { publicOrigin, securityTxt } from "./security-txt";

describe("security.txt (RFC 9116)", () => {
  it("names the contact, an Expires a year from the request, the languages, the policy and its own address", () => {
    const text = securityTxt({ contactEmail: "admin@example.org", origin: "https://example.org", now: new Date("2026-12-09T10:20:30.456Z") });
    expect(text).toBe(
      [
        "Contact: mailto:admin@example.org",
        "Expires: 2027-12-09T10:20:30Z",
        "Preferred-Languages: sv, en, es",
        "Policy: https://example.org/privacy",
        "Canonical: https://example.org/.well-known/security.txt",
        "",
      ].join("\n"),
    );
  });

  it("takes the origin from AUTH_URL, else from the forwarded host, else from the request", () => {
    const req = (headers: Record<string, string>) => ({ url: "http://127.0.0.1:3002/.well-known/security.txt", headers: new Headers(headers) });
    expect(publicOrigin("https://example.org/some/path", req({ "x-forwarded-host": "other.example" }))).toBe("https://example.org");
    expect(publicOrigin(undefined, req({ "x-forwarded-host": "staging.example.org", "x-forwarded-proto": "https" }))).toBe("https://staging.example.org");
    expect(publicOrigin("not a url", req({}))).toBe("http://127.0.0.1:3002");
  });
});
