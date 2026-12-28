"use client";

import { useMemo, useState } from "react";
import { useServerDraft } from "@/hooks/useServerDraft";
import { NewerOnServer } from "@/components/ui/newer-on-server";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/error-message";
import { useToastStore } from "@/stores/toast-store";
import { LOCALE_OPTIONS } from "@/lib/i18n/locales";
import { LOCALES, type Locale } from "@/lib/schemas/preferences";
import type { UiTextOverrides } from "@/lib/i18n";

interface Payload {
  overrides: UiTextOverrides;
  keys: string[];
}

type Row = { key: string; texts: Partial<Record<Locale, string>> };

const inputCls =
  "w-full rounded border border-border bg-bg-base px-2 py-1.5 text-sm text-text-base focus:border-accent-gold focus:outline-none";

/**
 * Lines for a text's box: one for a label, more for a longer text such as a
 * section of /privacy, where a blank line starts a new paragraph.
 */
function textRows(text: string): number {
  const lines = text.split("\n").reduce((n, line) => n + Math.max(1, Math.ceil(line.length / 48)), 0);
  return Math.min(12, Math.max(1, lines));
}

function rowsFromOverrides(o: UiTextOverrides): Row[] {
  const keys = new Set<string>(LOCALES.flatMap((locale) => Object.keys(o[locale] ?? {})));
  return [...keys].sort().map((key) => ({ key, texts: Object.fromEntries(LOCALES.map((locale) => [locale, o[locale]?.[key] ?? ""])) }));
}

export default function UiTextAdminPage() {
  const addToast = useToastStore((s) => s.addToast);
  const qc = useQueryClient();
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["ui-text"],
    queryFn: () => api<Payload>("/api/ui-text"),
    // An editor: a return to the tab always asks the server, and so does a
    // check every 15 s, so a save from another tab or another admin shows up as
    // "newer on the server" also without a tab switch.
    staleTime: 0,
    refetchInterval: 15_000,
  });

  // Local editable copy: a refetch replaces it only while it has no unsaved
  // changes; otherwise a newer server copy is offered.
  const { draft: rows, setDraft: setRows, newerOnServer, loadNewer, markSaved } = useServerDraft(
    data,
    (p: Payload): Row[] => rowsFromOverrides(p.overrides),
  );
  const [newKey, setNewKey] = useState("");
  const [saving, setSaving] = useState(false);

  const allKeys = data?.keys ?? [];
  const availableKeys = useMemo(
    () => allKeys.filter((k) => !rows?.some((r) => r.key === k)),
    [allKeys, rows],
  );

  // A failed read says so (it would otherwise stay "Loading…"); the editor
  // is not shown, so nothing can be saved over what could not be read.
  if (!rows && isError) return <p className="text-accent-red">Could not read the UI texts: {errorMessage(error)}</p>;
  if (isLoading || !rows) return <p className="text-text-muted">Loading…</p>;

  const setText = (i: number, locale: Locale, text: string) =>
    setRows(rows.map((r, j) => (j === i ? { ...r, texts: { ...r.texts, [locale]: text } } : r)));
  const removeRow = (i: number) => setRows(rows.filter((_, j) => j !== i));

  function addRow() {
    const key = newKey.trim();
    if (!key) return;
    if (!allKeys.includes(key)) {
      addToast(`"${key}" is not a known translation key`, "error");
      return;
    }
    if (rows!.some((r) => r.key === key)) {
      addToast("That key is already listed", "info");
      return;
    }
    setRows([...rows!, { key, texts: {} }]);
    setNewKey("");
  }

  async function save() {
    setSaving(true);
    const sent = rows;
    try {
      const body: UiTextOverrides = {};
      for (const locale of LOCALES) {
        const texts = rows!.map((r) => [r.key, r.texts[locale]?.trim() ?? ""] as const).filter(([, text]) => text);
        body[locale] = Object.fromEntries(texts);
      }
      await api("/api/ui-text", { method: "PUT", body });
      if (sent) markSaved(sent);
      // The cached copy is now stale. Without this, leaving and coming back
      // within the stale time showed the old values, and the next save wrote
      // them back over this one.
      await qc.invalidateQueries({ queryKey: ["ui-text"] });
      addToast("UI text overrides saved", "success");
    } catch (e) {
      addToast(e instanceof ApiError ? e.message : "Save failed", "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="font-display text-3xl text-accent-gold">UI text</h1>
        <p className="mt-1 text-sm text-text-muted">
          Override specific interface strings per language, stored in the database. Leave a field
          blank to keep the built-in text. Changes apply immediately – no rebuild.
        </p>
      </div>

      {newerOnServer && <NewerOnServer onLoad={loadNewer} />}

      <div className="flex flex-wrap items-end gap-2 rounded-lg border border-border bg-bg-surface p-3">
        <label className="flex-1 text-xs text-text-muted">
          Add a key to override
          <input
            className={inputCls}
            list="ui-text-keys"
            value={newKey}
            placeholder="e.g. sidebar.home" aria-label="e.g. sidebar.home"
            onChange={(e) => setNewKey(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addRow();
              }
            }}
          />
          <datalist id="ui-text-keys">
            {availableKeys.map((k) => (
              <option key={k} value={k} />
            ))}
          </datalist>
        </label>
        <button
          type="button"
          className="rounded-md border border-border px-3 py-1.5 text-sm text-text-muted hover:border-accent-gold hover:text-accent-gold"
          onClick={addRow}
        >
          + Add
        </button>
      </div>

      {rows.length === 0 ? (
        <p className="text-sm text-text-muted">No overrides yet. Add a key above to get started.</p>
      ) : (
        <div className="space-y-3">
          {rows.map((r, i) => (
            <div key={r.key} className="rounded-lg border border-border bg-bg-surface p-3">
              <div className="mb-2 flex items-center justify-between">
                <code className="text-xs text-accent-gold">{r.key}</code>
                <button
                  type="button"
                  className="text-xs text-text-muted hover:text-accent-red"
                  onClick={() => removeRow(i)}
                >
                  Remove
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                {LOCALE_OPTIONS.map(({ id, label }) => (
                  <label key={id} className="text-xs text-text-muted">
                    {label}
                    <textarea className={inputCls} rows={textRows(r.texts[id] ?? "")} value={r.texts[id] ?? ""} onChange={(e) => setText(i, id, e.target.value)} />
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="sticky bottom-0 flex justify-end bg-bg-base/80 py-3 backdrop-blur">
        <button
          className="rounded-md bg-accent-gold px-4 py-2 text-sm font-semibold text-bg-base transition-colors hover:brightness-110 disabled:opacity-50"
          disabled={saving}
          onClick={save}
        >
          {saving ? "Saving…" : "Save overrides"}
        </button>
      </div>
    </div>
  );
}
