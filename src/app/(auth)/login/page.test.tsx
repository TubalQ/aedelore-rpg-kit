import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { translate, type TranslationKey } from "@/lib/i18n";
import type { Locale } from "@/lib/schemas/preferences";

// The login page translates its client components' labels itself, where every
// language is: after a soft navigation from a page in another language
// the browser holds that language's dictionary, not the login page's.

let requestLocale: Locale = "sv";
vi.mock("@/lib/auth/config", () => ({ auth: async () => null }));
vi.mock("@/lib/i18n/request-locale", () => ({ getRequestLocale: async () => requestLocale }));

const { default: LoginPage } = await import("./page");

async function markup(locale: Locale): Promise<string> {
  requestLocale = locale;
  return renderToStaticMarkup(await LoginPage({ searchParams: Promise.resolve({}) }));
}

const labels: TranslationKey[] = ["login.email", "login.password", "login.signIn", "login.createAccount", "login.sso"];

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the login page's sign-in labels", () => {
  it.each(["sv", "en", "es"] as const)("are in the page's language (%s)", async (locale) => {
    vi.stubEnv("AUTH_PASSWORD_ENABLED", "true");
    vi.stubEnv("AUTH_KEYCLOAK_ISSUER", "https://id.example.org/realms/test");
    const html = await markup(locale);
    for (const key of labels) expect(html).toContain(translate(key, locale));
  });

  it("says so in the page's language when no sign-in is configured", async () => {
    vi.stubEnv("AUTH_PASSWORD_ENABLED", "false");
    vi.stubEnv("AUTH_KEYCLOAK_ISSUER", "");
    expect(await markup("sv")).toContain(translate("login.unavailable", "sv"));
    expect(await markup("en")).toContain(translate("login.unavailable", "en"));
  });
});
