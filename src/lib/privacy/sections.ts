import type { TranslationKey } from "@/lib/i18n";

// The sections of /privacy ("Privacy and rules"). Each title and
// body is a translation key, so the text is edited per language in
// /ui-text-admin like the rest of the interface. The id is the section's
// anchor (/privacy#contact).

export interface PrivacySection {
  id: string;
  title: TranslationKey;
  body: TranslationKey;
}

export const PRIVACY_SECTIONS = [
  { id: "operator", title: "privacy.operatorTitle", body: "privacy.operatorBody" },
  { id: "data", title: "privacy.dataTitle", body: "privacy.dataBody" },
  { id: "access", title: "privacy.accessTitle", body: "privacy.accessBody" },
  { id: "forum", title: "privacy.forumTitle", body: "privacy.forumBody" },
  { id: "retention", title: "privacy.retentionTitle", body: "privacy.retentionBody" },
  { id: "cookies", title: "privacy.cookiesTitle", body: "privacy.cookiesBody" },
  { id: "ads", title: "privacy.adsTitle", body: "privacy.adsBody" },
  { id: "rights", title: "privacy.rightsTitle", body: "privacy.rightsBody" },
  { id: "conduct", title: "privacy.conductTitle", body: "privacy.conductBody" },
  { id: "contact", title: "privacy.contactTitle", body: "privacy.contactBody" },
] as const satisfies readonly PrivacySection[];

/** The sections an installation shows: the forum's only where there is a forum. */
export function privacySections(forumUrl: string | null): readonly PrivacySection[] {
  return PRIVACY_SECTIONS.filter((s) => s.id !== "forum" || forumUrl);
}

/** A text's paragraphs: blank lines part them, a single newline stays a line break. */
export function paragraphs(text: string): string[] {
  return text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
}
