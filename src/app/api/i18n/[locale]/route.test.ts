import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { clientDictionary } from "@/lib/i18n/client-dictionary";

vi.mock("@/lib/auth/api-auth", () => ({ sessionAuth: async () => null, apiAuth: async () => null }));

const { GET } = await import("./route");

// A language's dictionary for the browser: public, the same for
// everyone, and a coded 404 for a language there is not.

const ask = (locale: string): Promise<Response> =>
  GET(new NextRequest(`http://localhost/api/i18n/${locale}?v=x`), { params: Promise.resolve({ locale }) });

describe("GET /api/i18n/[locale]", () => {
  it("answers with the language's dictionary as the root layout sends it, cacheable", async () => {
    for (const locale of ["sv", "en", "es"] as const) {
      const res = await ask(locale);
      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("public, max-age=3600");
      expect(await res.json()).toEqual(JSON.parse(JSON.stringify(clientDictionary(locale))));
    }
  });

  it("answers 404 with a code for a language there is not", async () => {
    const res = await ask("de");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: 'There is no language with the code "de".', code: "unknownLocale", params: { locale: "de" } });
  });
});
