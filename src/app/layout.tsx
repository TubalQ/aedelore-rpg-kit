import type { Metadata } from "next";
import { Inter, Crimson_Text, Cinzel, EB_Garamond } from "next/font/google";
import { Providers } from "./providers";
import { ThemeScript } from "@/components/theme/theme-script";
import { ThemeHydrator } from "@/components/theme/theme-hydrator";
import Script from "next/script";
import { headers } from "next/headers";
import { NONCE_HEADER } from "@/lib/csp/policy";
import { loadActiveSystem } from "@/systems/load";
import { getSettings } from "@/lib/db/queries/app-settings";
import { getUiText } from "@/lib/db/queries/ui-text";
import { publicSystem, setSystem } from "@/systems/runtime";
import { setUiOverrides } from "@/lib/i18n/overrides";
import { SystemProvider } from "@/components/system/SystemProvider";
import { GameTextsRefresh } from "@/components/system/GameTextsRefresh";
import { browserTexts, textIn } from "@/lib/i18n/game-texts";
import { I18nOverridesProvider } from "@/components/i18n/I18nOverridesProvider";
import { WelcomeNotice } from "@/components/WelcomeNotice";
import { getRequestLocale } from "@/lib/i18n/request-locale";
import { clientDictionary } from "@/lib/i18n/client-dictionary";
import { siteOrigin } from "@/lib/seo/origin";
import "./globals.css";

const inter = Inter({
  variable: "--font-body",
  subsets: ["latin"],
});

// Curated display-font allow-list. Each is bundled via next/font at build time
// (adding a NEW font needs code); an operator SWITCHES between them from the
// theme editor (theme.displayFont). Keys MUST match DISPLAY_FONTS in
// system-admin/specs.ts. --font-display is set per-request from the active theme.
const crimson = Crimson_Text({ variable: "--font-crimson", subsets: ["latin"], weight: ["400", "600", "700"] });
const cinzel = Cinzel({ variable: "--font-cinzel", subsets: ["latin"], weight: ["400", "600", "700"] });
const garamond = EB_Garamond({ variable: "--font-garamond", subsets: ["latin"], weight: ["400", "500", "600", "700"] });

const DISPLAY_FONT_VARS: Record<string, string> = {
  "Crimson Text": "var(--font-crimson)",
  Cinzel: "var(--font-cinzel)",
  "EB Garamond": "var(--font-garamond)",
};

// Live brand metadata from the DB-backed active system.
export async function generateMetadata(): Promise<Metadata> {
  const [{ theme, texts }, locale] = await Promise.all([loadActiveSystem(), getRequestLocale()]);
  return { metadataBase: new URL(await siteOrigin()), title: theme.name, description: textIn(texts?.theme, theme.description, locale) };
}

export const viewport = {
  width: "device-width",
  initialScale: 1,
};

// Game data is loaded from the DB at request time (see loadActiveSystem below),
// so routes must render dynamically rather than be prerendered with build-time
// fallback data. Negligible cost for a self-hosted app; makes live edits show.
export const dynamic = "force-dynamic";

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Load the active system's data (races/classes/...) from the DB, with the
  // bundled JSON as fallback. Set the server holder for this request and hand
  // the public part to the client provider (the theme, the palettes and the
  // texts every page reads); the (app) layout sends the kinds the signed-in
  // app reads, and the landing page stays on the server.
  const system = await loadActiveSystem();
  setSystem(system);
  const settings = await getSettings();
  // Admin UI-text overrides: set the server holder for this request and hand
  // the same data to the client provider (live in client components).
  const uiOverrides = await getUiText();
  setUiOverrides(uiOverrides);
  // The request's CSP nonce from src/proxy.ts (absent when CSP_MODE=off). Next
  // puts it on its own scripts; the two here are ours.
  const nonce = (await headers()).get(NONCE_HEADER) ?? undefined;
  // The language of a public page's address, else the reader's (the cookie the
  // locale store writes), so the page is rendered in it from the start.
  const locale = await getRequestLocale();

  return (
    <html
      lang={locale}
      className={`${inter.variable} ${crimson.variable} ${cinzel.variable} ${garamond.variable} h-full antialiased dark`}
      style={
        {
          "--color-accent-gold": system.theme.accentColor,
          "--color-accent-gold-dim": system.theme.accentColorDim,
          "--font-display": DISPLAY_FONT_VARS[system.theme.displayFont] ?? "var(--font-crimson)",
        } as React.CSSProperties
      }
      suppressHydrationWarning
    >
      <body className="min-h-full flex flex-col bg-bg-base text-text-base">
        <ThemeScript palettes={system.palettes} accent={system.theme} nonce={nonce} />
        {/* First-party Umami analytics – only when an analytics id is set in the
            instance settings (DB). No env var; configured from the admin UI. */}
        {settings.analyticsId && (
          <Script
            src="/stats.js"
            data-website-id={settings.analyticsId}
            strategy="afterInteractive"
            nonce={nonce}
          />
        )}
        <Providers locale={locale} dictionary={clientDictionary(locale)}>
          <ThemeHydrator />
          <I18nOverridesProvider overrides={uiOverrides}>
            <SystemProvider system={{ ...publicSystem(system), texts: browserTexts(system.texts, locale) }}>
              <GameTextsRefresh served={locale} />
              {children}
            </SystemProvider>
          </I18nOverridesProvider>
        </Providers>
        {/* Attribution card for kit-based instances (the Apache NOTICE, shown
            in-app). Hidden on Aedelore itself, which IS the origin; shown on the
            example shell and any system built on the kit. Dismissable. */}
        {system.id !== "aedelore" && <WelcomeNotice />}
      </body>
    </html>
  );
}
