"use client";

import { type ThemeId, orderedPaletteIds, resolvePalettes } from "@/lib/domain/themes";
import { getPublicSystem } from "@/systems/runtime";
import { gameText } from "@/lib/i18n/game-terms";

type PaletteEntry = { label: string; description: string; descriptionSv?: string; colors: Record<string, string> };
function livePalettes(): Record<string, PaletteEntry> {
  return resolvePalettes(getPublicSystem().palettes);
}
import { useThemeStore } from "@/stores/theme-store";
import { useLocaleStore } from "@/stores/locale-store";
import { LOCALE_OPTIONS } from "@/lib/i18n/locales";
import { useT } from "@/lib/i18n";
import { preloadDictionary } from "@/lib/i18n/use-t";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { LoginHistorySection } from "./login-history";
import { PasswordSection } from "./password-section";
import { McpConnectionSection } from "./mcp-connection";
import { DangerZone } from "./danger-zone";
import { DisplayNameSection } from "./display-name-section";
import { AccountSection } from "./account-section";

interface SettingsViewProps {
  /** The instance's trash period, which the deletion warning states. */
  trashDays: number;
  /** Whether deleting the account goes on to Keycloak's delete step. */
  keycloakStep: boolean;
  /** Keycloak's account page, or null without Keycloak. */
  accountUrl: string | null;
}

/** The settings page. */
export function SettingsView({ trashDays, keycloakStep, accountUrl }: SettingsViewProps) {
  const { t, locale } = useT();
  const { themeId, setTheme } = useThemeStore();
  const setLocale = useLocaleStore((s) => s.setLocale);
  const palettes = livePalettes();

  return (
    <div className="space-y-12">
      <h1 className="font-display text-2xl text-accent-gold">{t("settings.title")}</h1>

      <DisplayNameSection />

      {/* Language */}
      <section>
        <h2 className="font-display text-lg text-text-base mb-4">{t("settings.language")}</h2>
        <div className="flex flex-wrap gap-3">
          {LOCALE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              aria-pressed={locale === opt.id}
              onClick={() => {
                preloadDictionary(opt.id);
                setLocale(opt.id);
              }}
              className={cn(
                "flex items-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-medium transition-colors",
                locale === opt.id
                  ? "border-accent-gold bg-accent-gold/10 text-accent-gold"
                  : "border-border bg-bg-surface text-text-muted hover:border-border-hover"
              )}
            >
              <span className="text-lg">{opt.flag}</span>
              <span lang={opt.id}>{opt.label}</span>
              {locale === opt.id && <Check size={14} />}
            </button>
          ))}
        </div>
      </section>

      {/* Theme */}
      <section>
        <h2 className="font-display text-lg text-text-base mb-4">{t("settings.theme")}</h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {orderedPaletteIds(palettes).map((id) => (
            <ThemeCard
              key={id}
              id={id}
              palette={palettes[id]}
              active={themeId === id}
              onSelect={setTheme}
            />
          ))}
        </div>
      </section>

      <AccountSection accountUrl={accountUrl} />

      <PasswordSection />

      <LoginHistorySection />

      <McpConnectionSection />

      <DangerZone trashDays={trashDays} keycloakStep={keycloakStep} />
    </div>
  );
}

function ThemeCard({
  id,
  palette,
  active,
  onSelect,
}: {
  id: ThemeId;
  palette: PaletteEntry;
  active: boolean;
  onSelect: (id: ThemeId) => void;
}) {
  const theme = palette;
  const c = theme.colors;
  const { locale } = useT();
  const text = gameText("palettes", locale);

  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={() => onSelect(id)}
      className={cn(
        "relative text-left rounded-lg border p-3 transition-all",
        active
          ? "border-accent-gold ring-1 ring-accent-gold/30"
          : "border-border hover:border-border-hover"
      )}
    >
      {active && (
        <div aria-hidden="true" className="absolute top-2 right-2 w-5 h-5 rounded-full bg-accent-gold flex items-center justify-center">
          <Check size={12} className="text-bg-base" />
        </div>
      )}

      <div className="flex gap-1 mb-3">
        <div className="h-8 flex-1 rounded-sm" style={{ background: c["bg-base"] }} />
        <div className="h-8 flex-1 rounded-sm" style={{ background: c["bg-surface"] }} />
        <div className="h-8 flex-1 rounded-sm" style={{ background: c["bg-elevated"] }} />
      </div>

      <div className="flex gap-1 mb-3">
        <div className="h-3 w-3 rounded-full" style={{ background: c["accent-gold"] }} />
        <div className="h-3 w-3 rounded-full" style={{ background: c["accent-purple"] }} />
        <div className="h-3 w-3 rounded-full" style={{ background: c["text-base"] }} />
        <div className="h-3 w-3 rounded-full" style={{ background: c["text-muted"] }} />
      </div>

      <div className="text-sm font-medium text-text-base">{text(theme.label)}</div>
      <div className="text-xs text-text-muted mt-0.5">{text(theme.description, theme.descriptionSv)}</div>
    </button>
  );
}
