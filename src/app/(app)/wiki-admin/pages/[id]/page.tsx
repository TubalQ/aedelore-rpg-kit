"use client";

import { errorMessage } from "@/lib/api/error-message";
import { useParams, useRouter } from "next/navigation";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "@/lib/api/client";
import { useId, useState } from "react";
import Link from "next/link";
import { useT } from "@/lib/i18n";
import { useBeforeUnload } from "@/hooks/useBeforeUnload";
import { useSyncedFields } from "@/hooks/useSyncedFields";
import WikiEditor from "@/components/wiki/WikiEditor";
import ImageUploadBar from "@/components/wiki/ImageUploadBar";
import { WIKI_PAGE_EDITED, WikiSlugSchema, type AdminWikiPage, type WikiChapter } from "@/lib/schemas/wiki";
import type { Locale } from "@/lib/schemas/preferences";
import { svPatch } from "@/lib/wiki/sv-patch";
import { PageFieldsForm, type PageFields } from "./page-fields-form";
import { PageLanguageTabs, languagePanelId } from "./page-language-tabs";
import { PageSvFields } from "./page-sv-fields";
import { svOf, usePageSv } from "./use-page-sv";

const fieldsOf = (page: AdminWikiPage): PageFields => ({
  title: page.title,
  slug: page.slug,
  authorNote: page.authorNote ?? "",
  tagsStr: page.tags?.join(", ") ?? "",
  sortOrder: page.sortOrder,
  chapterId: page.chapterId,
  content: page.content ?? "",
  titleSv: page.titleSv ?? "",
  contentSv: page.contentSv ?? "",
});

export default function EditPagePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const { t } = useT();

  const { data, isLoading, error } = useQuery({
    queryKey: ["wiki-page", id],
    queryFn: () => api<AdminWikiPage>(`/api/wiki/admin/pages/${id}`),
  });

  const chapters = useQuery({
    queryKey: ["wiki-chapters-for-book", data?.bookId],
    queryFn: () => api<WikiChapter[]>(`/api/wiki/admin/chapters?bookId=${data!.bookId}`),
    enabled: !!data?.bookId,
  });

  const { fields, setField, dirty, markSaved } = useSyncedFields(data ? fieldsOf(data) : null, data);
  const [status, setStatus] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // One editor per language: switching tabs unmounts the other one.
  const [lang, setLang] = useState<Locale>("en");
  const panelBase = useId();
  const sv = usePageSv(fields, setField, data);

  // Closing or reloading the tab with unsaved text asks first.
  useBeforeUnload(dirty);

  const save = useMutation({
    // The fields are passed in, so onSuccess knows exactly what was saved even
    // when the user kept typing while the request ran.
    mutationFn: (sent: PageFields) => {
      const tags = sent.tagsStr.split(",").map((tag) => tag.trim()).filter(Boolean);
      return api(`/api/wiki/admin/pages/${id}`, {
        method: "PATCH",
        body: {
          title: sent.title,
          // A new address keeps the old one as a redirect (wiki_page_aliases).
          ...(data && sent.slug !== data.slug ? { slug: sent.slug } : {}),
          authorNote: sent.authorNote || null,
          tags: tags.length > 0 ? tags : null,
          sortOrder: sent.sortOrder,
          chapterId: sent.chapterId || null,
          content: sent.content || null,
          // Only a changed Swedish version is sent, and then whole. The
          // summaries are not sent: the server derives them from the texts.
          ...(data ? svPatch(WIKI_PAGE_EDITED, svOf(sent), data, "content") : {}),
        },
      });
    },
    onSuccess: (_result, sent) => {
      markSaved(sent);
      qc.invalidateQueries({ queryKey: ["wiki-page", id] });
      qc.invalidateQueries({ queryKey: ["wiki-book"] });
      qc.invalidateQueries({ queryKey: ["wiki-books"] });
      setStatus(t("wikiAdmin.saved"));
      setTimeout(() => setStatus(null), 2000);
    },
    onError: (err) => {
      setStatus(err instanceof ApiError ? errorMessage(err) : t("wikiAdmin.saveError"));
    },
  });

  const remove = useMutation({
    mutationFn: () => api(`/api/wiki/admin/pages/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["wiki-book"] });
      qc.invalidateQueries({ queryKey: ["wiki-books"] });
      if (data) router.push(`/wiki-admin/books/${data.bookId}`);
    },
    onError: (err) => {
      setStatus(err instanceof ApiError ? errorMessage(err) : t("wikiAdmin.deleteError"));
    },
  });

  if (isLoading) return <p className="text-text-muted p-8">{t("common.loading")}</p>;
  if (error || !data || !fields) return <p className="text-accent-red p-8">{t("wikiAdmin.pageNotFound")}</p>;

  const slugValid = WikiSlugSchema.safeParse(fields.slug).success;

  function saveFields(sent: PageFields | null, asked = false): void {
    if (!sent) return;
    if (sv.maySave(sent, asked)) save.mutate(sent);
    else setStatus(t("wikiAdmin.confirmDeleteSv"));
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <Link
        href={`/wiki-admin/books/${data.bookId}`}
        onClick={(e) => {
          // The same question for the way out inside the app.
          if (dirty && !save.isPending && !window.confirm(t("wikiAdmin.leaveUnsaved"))) e.preventDefault();
        }}
        className="text-text-muted hover:text-text-base text-sm"
      >
        {t("wikiAdmin.backToBook")}
      </Link>
      <h1 className="font-display text-2xl text-accent-gold">{t("wikiAdmin.editPage")}</h1>

      <PageLanguageTabs lang={lang} onChange={setLang} hasSv={data.titleSv !== null} panelBase={panelBase} />

      <div role="tabpanel" id={languagePanelId(panelBase, lang)} aria-labelledby={`${languagePanelId(panelBase, lang)}-tab`} className="space-y-6">
        {lang === "en" ? (
          <PageFieldsForm fields={fields} setField={setField} chapters={chapters.data ?? []} slugValid={slugValid} />
        ) : (
          <PageSvFields
            fields={fields}
            setSv={sv.setSv}
            saved={data.titleSv !== null}
            incomplete={sv.incomplete}
            onCopyFromEnglish={() => sv.replaceSv({ titleSv: fields.title, contentSv: fields.content })}
            onDelete={() => saveFields(sv.replaceSv({ titleSv: "", contentSv: "" }), true)}
          />
        )}

        {/* Uploaded images are files both versions can use. */}
        <ImageUploadBar onError={(msg) => setStatus(msg)} />
        {lang === "en" ? (
          <WikiEditor key="en" content={fields.content} onChange={(html) => setField("content", html)} placeholder={t("wikiAdmin.contentPlaceholder")} />
        ) : (
          <div lang="sv">
            <WikiEditor key={`sv-${sv.editorKey}`} content={fields.contentSv} onChange={(html) => sv.setSv("contentSv", html)} placeholder={t("wikiAdmin.contentPlaceholderSv")} />
          </div>
        )}
      </div>

      <div className="flex items-center gap-4 pt-2">
        <button onClick={() => saveFields(fields)} disabled={save.isPending || !slugValid || sv.incomplete} className="bg-accent-gold text-bg-base font-semibold rounded-lg px-4 py-2 hover:bg-accent-gold/80 disabled:opacity-50">
          {save.isPending ? t("wikiAdmin.saving") : t("wikiAdmin.save")}
        </button>
        <button
          onClick={() => { if (!confirmDelete) { setConfirmDelete(true); return; } remove.mutate(); }}
          className="text-accent-red hover:bg-accent-red/10 rounded-lg px-4 py-2"
        >
          {confirmDelete ? t("wikiAdmin.confirmDeleteAction") : t("wikiAdmin.delete")}
        </button>
        {status && (
          <span className={`text-sm ${status === t("wikiAdmin.saved") ? "text-accent-green" : "text-accent-red"}`}>{status}</span>
        )}
      </div>
    </div>
  );
}
