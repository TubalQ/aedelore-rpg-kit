import type { Metadata } from "next";
import { getSettings } from "@/lib/db/queries/app-settings";
import { PrivacyContent } from "@/components/privacy/privacy-content";
import { AddressLocale } from "@/components/i18n/AddressLocale";
import { WikiLocaleRefresh } from "@/components/wiki/WikiLocaleRefresh";
import { translate } from "@/lib/i18n";
import { getRequestLocale } from "@/lib/i18n/request-locale";
import { languageAlternates } from "@/lib/seo/alternates";
import { loadActiveSystem } from "@/systems/load";

// "Privacy and rules": public, one short page in the reader's
// language. The text is translation keys (privacy.* in i18n), edited in
// /ui-text-admin; the contact address is the instance setting.
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const [{ theme }, locale] = await Promise.all([loadActiveSystem(), getRequestLocale()]);
  return { title: `${translate("privacy.title", locale)} - ${theme.name}`, alternates: languageAlternates("/privacy", locale) };
}

export default async function PrivacyPage() {
  const [{ contactEmail }, locale] = await Promise.all([getSettings(), getRequestLocale()]);
  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-12 sm:px-6">
      <AddressLocale locale={locale}>
        <WikiLocaleRefresh served={locale} />
        <PrivacyContent contactEmail={contactEmail} />
      </AddressLocale>
    </main>
  );
}
