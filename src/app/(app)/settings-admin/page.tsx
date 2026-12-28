"use client";

import { useState } from "react";
import { useServerDraft } from "@/hooks/useServerDraft";
import { NewerOnServer } from "@/components/ui/newer-on-server";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/error-message";
import { useToastStore } from "@/stores/toast-store";
import { BookDownloads } from "./book-downloads";
import type { AppSettings as Settings, DataLimits } from "@/lib/db/queries/app-settings";

const LIMIT_FIELDS: { key: keyof DataLimits; label: string }[] = [
  { key: "fieldKb", label: "Largest field (kB)" },
  { key: "charactersPerUser", label: "Characters per account" },
  { key: "campaignsPerUser", label: "Campaigns per account" },
  { key: "sessionsPerCampaign", label: "Sessions per campaign" },
  { key: "stashPerCampaign", label: "Stash entries per campaign" },
  { key: "trashDays", label: "Days in the trash before deleted for good" },
  { key: "accountMb", label: "Data per account, trash included (MB)" },
  { key: "playersPerCampaign", label: "Players per campaign" },
];

const inputCls =
  "w-full rounded border border-border bg-bg-base px-3 py-2 text-sm text-text-base focus:border-accent-gold focus:outline-none";

export default function SettingsAdminPage() {
  const addToast = useToastStore((s) => s.addToast);
  const qc = useQueryClient();
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["app-settings"],
    queryFn: () => api<Settings>("/api/app-settings"),
    // An editor: a return to the tab always asks the server, and so does a
    // check every 15 s, so a save from another tab or another admin shows up as
    // "newer on the server" also without a tab switch.
    staleTime: 0,
    refetchInterval: 15_000,
  });
  // Local editable copy: a refetch replaces it only while it has no unsaved
  // changes; otherwise a newer server copy is offered.
  const { draft, setDraft, newerOnServer, loadNewer, markSaved } = useServerDraft(data, (s: Settings): Settings => ({ ...s, limits: { ...s.limits } }));
  const [saving, setSaving] = useState(false);

  // A failed read says so (it would otherwise stay "Loading…"); the editor
  // is not shown, so nothing can be saved over what could not be read.
  if (!draft && isError) return <p className="text-accent-red">Could not read the settings: {errorMessage(error)}</p>;
  if (isLoading || !draft) return <p className="text-text-muted">Loading…</p>;

  const set = (patch: Partial<Settings>) => setDraft({ ...draft, ...patch });

  async function save() {
    setSaving(true);
    const sent = draft;
    try {
      await api("/api/app-settings", { method: "PUT", body: sent });
      if (sent) markSaved(sent);
      // The cached copy is now stale. Without this, leaving and coming back
      // within the stale time showed the old values, and the next save wrote
      // them back over this one.
      await qc.invalidateQueries({ queryKey: ["app-settings"] });
      addToast("Instance settings saved", "success");
    } catch (e) {
      addToast(e instanceof ApiError ? e.message : "Save failed", "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-lg space-y-6">
      <div>
        <h1 className="font-display text-3xl text-accent-gold">Instance settings</h1>
        <p className="mt-1 text-sm text-text-muted">
          Site-wide toggles, stored in the database (no env editing needed). Secrets stay in
          the server environment.
        </p>
      </div>

      {newerOnServer && <NewerOnServer onLoad={loadNewer} />}

      <BookDownloads />

      <label className="block rounded-lg border border-border bg-bg-surface p-3 text-sm">
        <span className="font-medium text-text-base">Umami analytics website id</span>
        <span className="mb-2 block text-text-muted">Blank disables analytics.</span>
        <input
          className={inputCls}
          value={draft.analyticsId ?? ""}
          placeholder="e.g. 83b0724f-…" aria-label="e.g. 83b0724f-…"
          onChange={(e) => set({ analyticsId: e.target.value })}
        />
      </label>

      <label className="block rounded-lg border border-border bg-bg-surface p-3 text-sm">
        <span className="font-medium text-text-base">Contact e-mail</span>
        <span className="mb-2 block text-text-muted">
          Shown on /privacy and given as Contact in /.well-known/security.txt. Blank: no address, and security.txt answers 404.
        </span>
        <input
          type="email"
          className={inputCls}
          value={draft.contactEmail ?? ""}
          placeholder="e.g. admin@example.org" aria-label="Contact e-mail"
          onChange={(e) => set({ contactEmail: e.target.value })}
        />
      </label>

      <label className="flex items-start gap-3 rounded-lg border border-border bg-bg-surface p-3 text-sm">
        <input
          type="checkbox"
          className="mt-1"
          checked={draft.keycloakDeleteAccount}
          onChange={(e) => set({ keycloakDeleteAccount: e.target.checked })}
        />
        <span>
          <span className="font-medium text-text-base">Send a deleted account to Keycloak&apos;s delete step</span>
          <span className="block text-text-muted">
            After the app deletes an account, the user is sent to Keycloak to remove the sign-in as well, and then to /account-deleted.
            Turn on only when the realm has the delete_account action enabled, the delete-account role in its default roles, and
            /account-deleted among the app client&apos;s redirect URIs. Off: the page says the sign-in remains.
          </span>
        </span>
      </label>

      <fieldset className="rounded-lg border border-border bg-bg-surface p-3 text-sm">
        <legend className="px-1 font-medium text-text-base">Data limits</legend>
        <span className="mb-2 block text-text-muted">
          Stop abuse, far above normal play. Each character, session and stash entry is also capped at 4 MB in the database.
          The wiki trash is not emptied by itself.
        </span>
        <div className="grid grid-cols-2 gap-2">
          {LIMIT_FIELDS.map(({ key, label }) => (
            <label key={key} className="flex flex-col gap-1">
              <span className="text-xs text-text-muted">{label}</span>
              <input
                type="number"
                min={1}
                className={inputCls}
                value={draft.limits[key]}
                onChange={(e) => set({ limits: { ...draft.limits, [key]: Number(e.target.value) } })}
              />
            </label>
          ))}
        </div>
      </fieldset>

      <div className="flex justify-end">
        <button
          className="rounded-md bg-accent-gold px-4 py-2 text-sm font-semibold text-bg-base transition-colors hover:brightness-110 disabled:opacity-50"
          disabled={saving}
          onClick={save}
        >
          {saving ? "Saving…" : "Save settings"}
        </button>
      </div>
    </div>
  );
}
