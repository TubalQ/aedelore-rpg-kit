"use client";

import { useId } from "react";
import { useT } from "@/lib/i18n";
import type { WikiChapter } from "@/lib/schemas/wiki";

/** A wiki page's editable fields, as the edit form holds them. */
export interface PageFields {
  [key: string]: unknown;
  title: string;
  slug: string;
  authorNote: string;
  tagsStr: string;
  sortOrder: number;
  chapterId: number | null;
  content: string;
  /** The Swedish version ("" for none): sent through svPatch (lib/wiki/sv-patch.ts). */
  titleSv: string;
  contentSv: string;
}

const INPUT = "w-full bg-bg-base border border-border rounded-lg px-3 py-2 text-text-base focus:border-accent-gold focus:outline-none focus:ring-1 focus:ring-accent-gold";

interface Props {
  fields: PageFields;
  setField: <K extends keyof PageFields>(key: K, value: PageFields[K]) => void;
  chapters: WikiChapter[];
  /** Whether the address is one the wiki takes (WikiSlugSchema). */
  slugValid: boolean;
}

// The page's fields above the text: title, address, tags, chapter, order and
// the author's note. A new address keeps the old one, which then leads to the
// page. The summary is not here: the server derives it from the text.
export function PageFieldsForm({ fields, setField, chapters, slugValid }: Props) {
  const { t } = useT();
  const slugHelp = useId();

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <Field label={t("wikiAdmin.bookTitle")}>
        <input value={fields.title} onChange={(e) => setField("title", e.target.value)} className={INPUT} />
      </Field>
      <Field label={t("wikiAdmin.slug")}>
        <input
          value={fields.slug}
          onChange={(e) => setField("slug", e.target.value)}
          aria-invalid={!slugValid}
          aria-describedby={slugHelp}
          className={INPUT}
        />
        <p id={slugHelp} className={`mt-1 text-xs ${slugValid ? "text-text-faint" : "text-accent-red"}`}>
          {slugValid ? t("wikiAdmin.slugHint") : t("wikiAdmin.slugInvalid")}
        </p>
      </Field>
      <Field label={t("wikiAdmin.tags")}>
        <input value={fields.tagsStr} onChange={(e) => setField("tagsStr", e.target.value)} className={INPUT} />
      </Field>
      <Field label={t("wikiAdmin.chapter")}>
        <select value={fields.chapterId ?? ""} onChange={(e) => setField("chapterId", e.target.value ? Number(e.target.value) : null)} className={INPUT}>
          <option value="">{t("wikiAdmin.noChapter")}</option>
          {chapters.map((ch) => <option key={ch.id} value={ch.id}>{ch.title}</option>)}
        </select>
      </Field>
      <Field label={t("wikiAdmin.sortOrder")}>
        <input type="number" value={fields.sortOrder} onChange={(e) => setField("sortOrder", Number(e.target.value))} className={`w-32 ${INPUT}`} />
      </Field>
      <div className="md:col-span-2">
        <Field label={t("wikiAdmin.authorNote")}>
          <textarea value={fields.authorNote} onChange={(e) => setField("authorNote", e.target.value)} rows={2} className={INPUT} />
        </Field>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-sm text-text-muted mb-1">{label}</span>
      {children}
    </label>
  );
}
