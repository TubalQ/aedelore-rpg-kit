import { isValidElement, type ComponentProps, type ReactElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { activeSystem } from "@/systems";
import type { GameTexts } from "@/lib/i18n/game-texts";
import type { Locale } from "@/lib/schemas/preferences";

// The root layout and the landing page hand the game data's texts in the
// reader's language on to what shows them.

const reader = vi.hoisted(() => ({ locale: "es" as Locale }));
const TAGLINE = activeSystem.theme.tagline ?? "";
const TEXTS: GameTexts = {
  races: { es: { Dwarf: "Enano" } },
  theme: { es: { [activeSystem.theme.description]: "La descripcion", [TAGLINE]: "El lema" } },
  landing: { es: { [activeSystem.landing.footer]: "El pie" } },
};
vi.mock("next/font/google", () => {
  const font = () => ({ variable: "font" });
  return { Inter: font, Crimson_Text: font, Cinzel: font, EB_Garamond: font };
});
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/i18n/request-locale", () => ({ getRequestLocale: async () => reader.locale }));
vi.mock("@/systems/load", () => ({ loadActiveSystem: async () => ({ ...activeSystem, texts: TEXTS }) }));
vi.mock("@/lib/db/queries/app-settings", () => ({ getSettings: async () => ({ analyticsId: "" }) }));
vi.mock("@/lib/db/queries/ui-text", () => ({ getUiText: async () => ({}) }));
vi.mock("@/lib/seo/origin", () => ({ siteOrigin: async () => "https://example.org" }));
vi.mock("@/lib/auth/config", () => ({ auth: async () => null }));
vi.mock("./providers", () => ({ Providers: () => null }));

const { default: RootLayout, generateMetadata: layoutMetadata } = await import("./layout");
const { default: LandingPage } = await import("./page");
const { SystemProvider } = await import("@/components/system/SystemProvider");
const { GameTextsRefresh } = await import("@/components/system/GameTextsRefresh");
const { LandingHero } = await import("@/components/landing/landing-hero");

/** Every element in a server component's tree, through children and element props alike. */
function elements(node: ReactNode): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(node)) return node.flatMap((n: ReactNode) => elements(n));
  if (!isValidElement<Record<string, unknown>>(node)) return [];
  return [node, ...Object.values(node.props).flatMap((v) => (Array.isArray(v) || isValidElement(v) ? elements(v as ReactNode) : []))];
}

/** The props of the one element of `type` in the tree. */
function propsOf<P>(tree: ReactNode, type: (props: P) => ReactNode): P {
  const found = elements(tree).filter((e) => e.type === type);
  expect(found).toHaveLength(1);
  return found[0].props as P;
}

beforeEach(() => {
  reader.locale = "es";
});

describe("the game data's texts in the reader's language", () => {
  it("go to the browser with the root layout, which fetches another language when the reader changes", async () => {
    const tree = await RootLayout({ children: null });
    expect(propsOf<ComponentProps<typeof SystemProvider>>(tree, SystemProvider).system.texts).toEqual({ races: TEXTS.races });
    expect(propsOf(tree, GameTextsRefresh)).toEqual({ served: "es" });
    reader.locale = "en";
    expect(propsOf<ComponentProps<typeof SystemProvider>>(await RootLayout({ children: null }), SystemProvider).system.texts).toEqual({});
  });

  it("are in the site's description", async () => {
    expect((await layoutMetadata()).description).toBe("La descripcion");
  });

  it("are on the landing page", async () => {
    const tree = await LandingPage();
    expect(elements(tree).map((e) => e.props.children)).toContain("El pie");
    expect(propsOf<ComponentProps<typeof LandingHero>>(tree, LandingHero).text(TAGLINE)).toBe("El lema");
  });
});
