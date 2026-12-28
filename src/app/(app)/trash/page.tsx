"use client";

import { Trash2 } from "lucide-react";
import { useT } from "@/lib/i18n";
import { useTrash, useRestoreFromTrash } from "@/hooks/useTrash";
import { useTrashConfirm } from "@/hooks/useTrashConfirm";
import { formatTrashDate, hasWikiTrash, isTrashEmpty, sessionTrashName } from "@/lib/trash/trash";
import { TrashSection } from "@/components/trash/trash-section";

export default function TrashPage() {
  const { t, locale } = useT();
  const { data, isLoading, error } = useTrash();
  const restore = useRestoreFromTrash();
  const { confirmId, handleDelete } = useTrashConfirm();

  if (isLoading) {
    return <div className="text-text-muted p-8">{t("common.loading")}</div>;
  }
  // A failed load must not look like an empty trash (the user would think
  // their deleted items are gone).
  if (error || !data) {
    return <p className="text-accent-red p-8">{t("trash.loadError")}</p>;
  }

  const hasWiki = hasWikiTrash(data);
  const isEmpty = isTrashEmpty(data);
  const formatDate = (d: string) => formatTrashDate(d, locale);

  return (
    <div>
      <h1 className="font-display text-2xl text-accent-gold mb-2">{t("trash.title")}</h1>
      <p className="text-sm text-text-muted mb-6">{t("trash.keptFor", { days: data.trashDays })}</p>

      {isEmpty ? (
        <div className="text-center py-16">
          <Trash2 className="mx-auto text-text-faint mb-4" size={40} />
          <p className="text-text-muted">{t("trash.empty")}</p>
        </div>
      ) : (
        <div className="space-y-8">
          <TrashSection
            title={t("trash.characters")}
            items={data.characters.map((c) => ({ id: c.id, name: c.name, deletedAt: c.deletedAt }))}
            type="characters"
            onRestore={(id) => restore.mutate({ type: "characters", id })}
            onDelete={(id) => handleDelete("characters", id)}
            confirmId={confirmId}
            formatDate={formatDate}
            t={t}
          />
          <TrashSection
            title={t("trash.campaigns")}
            items={data.campaigns.map((c) => ({ id: c.id, name: c.name, deletedAt: c.deletedAt }))}
            type="campaigns"
            onRestore={(id) => restore.mutate({ type: "campaigns", id })}
            onDelete={(id) => handleDelete("campaigns", id)}
            confirmId={confirmId}
            formatDate={formatDate}
            t={t}
          />
          <TrashSection
            title={t("trash.sessions")}
            items={data.sessions.map((s) => ({
              id: s.id,
              name: sessionTrashName(s, (n) => t("session.sessionN", { n })),
              deletedAt: s.deletedAt,
            }))}
            type="sessions"
            onRestore={(id) => restore.mutate({ type: "sessions", id })}
            onDelete={(id) => handleDelete("sessions", id)}
            confirmId={confirmId}
            formatDate={formatDate}
            t={t}
          />

          {hasWiki && (
            <>
              <hr className="border-border" />
              <h2 className="font-display text-xl text-accent-gold">{t("trash.wikiHeading")}</h2>
              <TrashSection
                title={t("trash.wikiBooks")}
                items={(data.wikiBooks ?? []).map((b) => ({ id: b.id, name: b.title, deletedAt: b.deletedAt }))}
                type="wiki-books"
                onRestore={(id) => restore.mutate({ type: "wiki-books", id })}
                onDelete={(id) => handleDelete("wiki-books", id)}
                confirmId={confirmId}
                formatDate={formatDate}
                t={t}
              />
              <TrashSection
                title={t("trash.wikiChapters")}
                items={(data.wikiChapters ?? []).map((c) => ({ id: c.id, name: `${c.bookTitle} - ${c.title}`, deletedAt: c.deletedAt }))}
                type="wiki-chapters"
                onRestore={(id) => restore.mutate({ type: "wiki-chapters", id })}
                onDelete={(id) => handleDelete("wiki-chapters", id)}
                confirmId={confirmId}
                formatDate={formatDate}
                t={t}
              />
              <TrashSection
                title={t("trash.wikiPages")}
                items={(data.wikiPages ?? []).map((p) => ({ id: p.id, name: `${p.bookTitle} - ${p.title}`, deletedAt: p.deletedAt }))}
                type="wiki-pages"
                onRestore={(id) => restore.mutate({ type: "wiki-pages", id })}
                onDelete={(id) => handleDelete("wiki-pages", id)}
                confirmId={confirmId}
                formatDate={formatDate}
                t={t}
              />
            </>
          )}
        </div>
      )}
    </div>
  );
}
