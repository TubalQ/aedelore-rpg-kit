export const WIKI_SUMMARY_MAX: number;

export const WIKI_LABEL_PROSE_MIN: number;

export function stripWikiSpoilers(html: string): string;

export function wikiPlainText(html: string): string;

export function deriveWikiSummary(html: string | null | undefined): string | null;
