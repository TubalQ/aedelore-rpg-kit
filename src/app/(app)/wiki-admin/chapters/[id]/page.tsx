"use client";

import { errorMessage } from "@/lib/api/error-message";
import { useParams, useRouter } from "next/navigation";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "@/lib/api/client";
import { useState } from "react";
import Link from "next/link";
import { useT } from "@/lib/i18n";
import { WIKI_LOCALIZED, type AdminWikiChapter } from "@/lib/schemas/wiki";
import { svIncomplete, svPatch, svRemoves } from "@/lib/wiki/sv-patch";
import { SvTextFields } from "../../sv-text-fields";

const INPUT = "w-full bg-bg-base border border-border rounded-lg px-3 py-2 text-text-base focus:border-accent-gold focus:outline-none focus:ring-1 focus:ring-accent-gold";

type ChapterData = AdminWikiChapter & { authorNote: string | null };

export default function EditChapterPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const { t } = useT();

  const { data, isLoading, error } = useQuery({
    queryKey: ["wiki-chapter", id],
    queryFn: () => api<ChapterData>(`/api/wiki/admin/chapters/${id}`),
  });

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [titleSv, setTitleSv] = useState("");
  const [descriptionSv, setDescriptionSv] = useState("");
  // Clearing the Swedish title removes the Swedish version: the save asks twice.
  const [confirmSvRemoval, setConfirmSvRemoval] = useState(false);
  const [authorNote, setAuthorNote] = useState("");
  const [sortOrder, setSortOrder] = useState(0);
  const [status, setStatus] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Local editable copy, (re)initialised when the server data changes. Done during
  // render (React's pattern for state derived from a changing prop), not in an effect.
  const [synced, setSynced] = useState<typeof data>(undefined);
  if (data && data !== synced) {
    setSynced(data);
    setTitle(data.title);
    setDescription(data.description ?? "");
    setTitleSv(data.titleSv ?? "");
    setDescriptionSv(data.descriptionSv ?? "");
    setAuthorNote(data.authorNote ?? "");
    setSortOrder(data.sortOrder);
  }

  const save = useMutation({
    mutationFn: () =>
      api(`/api/wiki/admin/chapters/${id}`, {
        method: "PATCH",
        body: {
          title,
          description: description || null,
          // Only a changed Swedish version is sent, and then whole (sv-patch.ts).
          ...(data ? svPatch(WIKI_LOCALIZED.chapter, { titleSv, descriptionSv }, data) : {}),
          authorNote: authorNote || null,
          sortOrder,
        },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["wiki-chapter", id] });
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
    mutationFn: () =>
      api(`/api/wiki/admin/chapters/${id}`, { method: "DELETE" }),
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
  if (error || !data) return <p className="text-accent-red p-8">{t("wikiAdmin.chapterNotFound")}</p>;

  const incomplete = svIncomplete(WIKI_LOCALIZED.chapter, { titleSv, descriptionSv });
  function handleSave(): void {
    if (incomplete || !data) return;
    if (svRemoves(WIKI_LOCALIZED.chapter, { titleSv, descriptionSv }, data) && !confirmSvRemoval) {
      setConfirmSvRemoval(true);
      setStatus(t("wikiAdmin.confirmDeleteSv"));
      return;
    }
    setConfirmSvRemoval(false);
    save.mutate();
  }

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <Link href={`/wiki-admin/books/${data.bookId}`} className="text-text-muted hover:text-text-base text-sm">
        {t("wikiAdmin.backToBook")}
      </Link>

      <h1 className="font-display text-2xl text-accent-gold">{t("wikiAdmin.editChapter")}</h1>

      <div className="space-y-4">
        <div>
          <label htmlFor="chapter-title" className="block text-sm text-text-muted mb-1">{t("wikiAdmin.bookTitle")}</label>
          <input
            id="chapter-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className={INPUT}
          />
        </div>

        <div>
          <label htmlFor="chapter-slug" className="block text-sm text-text-muted mb-1">{t("wikiAdmin.slug")}</label>
          <input
            id="chapter-slug"
            value={data.slug}
            readOnly
            className="w-full bg-bg-base border border-border rounded-lg px-3 py-2 text-text-muted opacity-60 cursor-not-allowed"
          />
        </div>

        <div>
          <label htmlFor="chapter-description" className="block text-sm text-text-muted mb-1">{t("wikiAdmin.description")}</label>
          <textarea
            id="chapter-description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
            className={INPUT}
          />
        </div>

        <SvTextFields
          titleSv={titleSv}
          descriptionSv={descriptionSv}
          onTitleSv={(v) => { setTitleSv(v); setConfirmSvRemoval(false); }}
          onDescriptionSv={(v) => { setDescriptionSv(v); setConfirmSvRemoval(false); }}
          incomplete={incomplete}
        />

        <div>
          <label htmlFor="chapter-author-note" className="block text-sm text-text-muted mb-1">{t("wikiAdmin.authorNote")}</label>
          <textarea
            id="chapter-author-note"
            value={authorNote}
            onChange={(e) => setAuthorNote(e.target.value)}
            rows={2}
            className={INPUT}
          />
        </div>

        <div>
          <label htmlFor="chapter-sort-order" className="block text-sm text-text-muted mb-1">{t("wikiAdmin.sortOrder")}</label>
          <input
            id="chapter-sort-order"
            type="number"
            value={sortOrder}
            onChange={(e) => setSortOrder(Number(e.target.value))}
            className={`w-32 ${INPUT}`}
          />
        </div>
      </div>

      <div className="flex items-center gap-4 pt-2">
        <button
          onClick={handleSave}
          disabled={save.isPending || incomplete}
          className="bg-accent-gold text-bg-base font-semibold rounded-lg px-4 py-2 hover:bg-accent-gold/80 disabled:opacity-50"
        >
          {save.isPending ? t("wikiAdmin.saving") : t("wikiAdmin.save")}
        </button>

        <button
          onClick={() => { if (!confirmDelete) { setConfirmDelete(true); return; } remove.mutate(); }}
          className="text-accent-red hover:bg-accent-red/10 rounded-lg px-4 py-2"
        >
          {confirmDelete ? t("wikiAdmin.confirmDeleteAction") : t("wikiAdmin.delete")}
        </button>

        {status && <span className={`text-sm ${status === t("wikiAdmin.saved") ? "text-accent-green" : "text-accent-red"}`}>{status}</span>}
      </div>
    </div>
  );
}
