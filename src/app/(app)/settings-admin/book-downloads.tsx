"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type { BookDownloadStats } from "@/lib/db/queries/book-downloads";
import { LOCALE_OPTIONS } from "@/lib/i18n/locales";

/** How many times the landing page's book has been downloaded. */
export function BookDownloads() {
  const { data, isError } = useQuery({
    queryKey: ["book-downloads"],
    queryFn: () => api<BookDownloadStats>("/api/app-settings/book-downloads"),
  });
  return (
    <section className="rounded-lg border border-border bg-bg-surface p-3 text-sm">
      <h2 className="font-medium text-text-base">Book downloads</h2>
      <p className="mb-2 text-text-muted">Counted per day (UTC) from the landing page&apos;s button. Nothing about who downloads is saved.</p>
      {isError && <p className="text-accent-red">Could not read the number.</p>}
      {data && (
        <>
          <dl className="flex flex-wrap gap-x-6 gap-y-2">
            {([["Total", data.total], ["Last 30 days", data.last30Days], ["Today", data.today]] as const).map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-text-muted">{label}</dt>
                <dd className="text-lg text-text-base">{value}</dd>
              </div>
            ))}
          </dl>
          <h3 className="mb-1 mt-3 text-xs font-medium text-text-muted">Total, per language</h3>
          <dl className="flex flex-wrap gap-x-6 gap-y-2">
            {LOCALE_OPTIONS.map(({ id, label }) => (
              <div key={id}>
                <dt className="text-xs text-text-muted">{label}</dt>
                <dd className="text-lg text-text-base">{data.byLanguage[id]}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </section>
  );
}
