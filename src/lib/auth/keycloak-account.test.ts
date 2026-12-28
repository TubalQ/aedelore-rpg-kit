import { describe, expect, it } from "vitest";
import { keycloakAccountUrl, keycloakDeleteAccountUrl } from "./keycloak-account";
import { offersSignInStep, signInDeletionStatus } from "./account-deleted";

const ISSUER = "https://auth.example.org/auth/realms/test";

describe("links into Keycloak", () => {
  it("puts the account console under the issuer, and gives none without a usable issuer", () => {
    expect(keycloakAccountUrl(ISSUER)).toBe(`${ISSUER}/account`);
    expect(keycloakAccountUrl(`${ISSUER}/`)).toBe(`${ISSUER}/account`);
    expect(keycloakAccountUrl(undefined)).toBeNull();
    expect(keycloakAccountUrl("javascript:alert(1)")).toBeNull();
    expect(keycloakAccountUrl("not a url")).toBeNull();
  });

  it("asks the realm's authorization endpoint for the delete_account action, back to /account-deleted, with PKCE", () => {
    const raw = keycloakDeleteAccountUrl({ issuer: ISSUER, clientId: "app", appUrl: "https://example.org" });
    expect(raw).not.toBeNull();
    const url = new URL(raw ?? "");
    expect(url.origin + url.pathname).toBe(`${ISSUER}/protocol/openid-connect/auth`);
    const p = url.searchParams;
    expect([p.get("client_id"), p.get("response_type"), p.get("scope"), p.get("kc_action")]).toEqual(["app", "code", "openid", "delete_account"]);
    expect(p.get("redirect_uri")).toBe("https://example.org/account-deleted");
    expect(p.get("code_challenge_method")).toBe("S256");
    expect(p.get("code_challenge")).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(p.get("state")).toMatch(/^[A-Za-z0-9_-]{22}$/);
    // A fresh challenge and state each time.
    expect(new URL(keycloakDeleteAccountUrl({ issuer: ISSUER, clientId: "app", appUrl: "https://example.org" }) ?? "").searchParams.get("state")).not.toBe(p.get("state"));
  });

  it("gives no delete step when a part of the configuration is missing", () => {
    expect(keycloakDeleteAccountUrl({ issuer: undefined, clientId: "app", appUrl: "https://example.org" })).toBeNull();
    expect(keycloakDeleteAccountUrl({ issuer: ISSUER, clientId: undefined, appUrl: "https://example.org" })).toBeNull();
    expect(keycloakDeleteAccountUrl({ issuer: ISSUER, clientId: "app", appUrl: undefined })).toBeNull();
    expect(keycloakDeleteAccountUrl({ issuer: ISSUER, clientId: "app", appUrl: "nope" })).toBeNull();
  });

  it("passes on the reader's language when there is one", () => {
    const config = { issuer: ISSUER, clientId: "app", appUrl: "https://example.org" };
    expect(new URL(keycloakDeleteAccountUrl({ ...config, locale: "sv" }) ?? "").searchParams.get("ui_locales")).toBe("sv");
    expect(new URL(keycloakDeleteAccountUrl(config) ?? "").searchParams.has("ui_locales")).toBe(false);
  });

  it("offers the step after the deletion and after a cancelled or refused one, never once the sign-in is gone", () => {
    expect(offersSignInStep("sign-in", undefined)).toBe(true);
    expect(offersSignInStep(undefined, "cancelled")).toBe(true);
    expect(offersSignInStep(undefined, "error")).toBe(true);
    expect(offersSignInStep("sign-in", "success")).toBe(false);
    expect(offersSignInStep(undefined, undefined)).toBe(false);
  });

  it("reads how the delete step ended from kc_action_status", () => {
    expect(signInDeletionStatus("success")).toBe("deleted");
    expect(signInDeletionStatus("cancelled")).toBe("cancelled");
    expect(signInDeletionStatus("error")).toBe("kept");
    expect(signInDeletionStatus(undefined)).toBe("kept");
  });
});
