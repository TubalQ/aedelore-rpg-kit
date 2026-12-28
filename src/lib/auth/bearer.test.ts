import { describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/lib/db/client", () => ({ db: {} }));

describe("audienceMatches", async () => {
  process.env.AUTH_KEYCLOAK_ID = "app-client";
  process.env.MCP_KEYCLOAK_CLIENT_ID = "mcp-client";
  const { audienceMatches } = await import("./bearer");

  it("accepts tokens our clients got", () => {
    expect(audienceMatches({ aud: "account", azp: "mcp-client" })).toBe(true);
    expect(audienceMatches({ aud: "account", azp: "app-client" })).toBe(true);
  });

  it("refuses a token another client in the realm got, even with aud account", () => {
    expect(audienceMatches({ aud: "account", azp: "admin-cli" })).toBe(false);
    expect(audienceMatches({ aud: ["account", "mcp-client"], azp: "admin-cli" })).toBe(false);
  });

  it("without azp, one of our clients must be the audience", () => {
    expect(audienceMatches({ aud: "account" })).toBe(false);
    expect(audienceMatches({ aud: ["mcp-client"] })).toBe(true);
  });
});
