"use client";

import { useState } from "react";
import { useT } from "@/lib/i18n";
import type { StashEntry } from "@/lib/schemas/stash";
import { useCampaignCharacters } from "@/hooks/useCampaigns";
import { useGiveStashEntry } from "@/hooks/useStash";

/** Give a stash entry to one or more characters in the campaign. */
export function GiveForm({ campaignId, entry, onDone }: { campaignId: number; entry: StashEntry; onDone: (who: string) => void }) {
  const { t } = useT();
  const { data: characters } = useCampaignCharacters(campaignId);
  const give = useGiveStashEntry(campaignId);
  const holding = new Set(entry.holders.filter((h) => !h.archived).map((h) => h.characterId));
  const [picked, setPicked] = useState<Set<number>>(new Set());

  if (characters && characters.length === 0) return <p className="text-sm text-text-faint">{t("stash.noCharacters")}</p>;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const chosen = (characters ?? []).filter((c) => picked.has(c.id));
    // One request per character; the global error toast reports a failure.
    for (const c of chosen) await give.mutateAsync({ id: entry.id, characterId: c.id });
    onDone(chosen.map((c) => c.name).join(", "));
  }

  return (
    <form onSubmit={(e) => { submit(e).catch(() => undefined); }} className="flex flex-col gap-3">
      <p className="text-xs text-text-faint">{t("stash.giveHint")}</p>
      <ul className="flex flex-col gap-1.5">
        {(characters ?? []).map((c) => {
          const has = holding.has(c.id);
          return (
            <li key={c.id}>
              <label className={`flex min-h-11 items-center gap-3 rounded-lg border px-3 text-sm ${has ? "border-border text-text-faint" : "cursor-pointer border-border text-text-base hover:border-border-hover"}`}>
                <input
                  type="checkbox"
                  disabled={has}
                  checked={has || picked.has(c.id)}
                  onChange={(e) => setPicked((p) => { const n = new Set(p); if (e.target.checked) n.add(c.id); else n.delete(c.id); return n; })}
                  className="h-4 w-4 accent-[var(--color-accent-gold)]"
                />
                <span className="flex-1">{c.name}</span>
                {c.playerName && <span className="text-xs text-text-faint">{c.playerName}</span>}
              </label>
            </li>
          );
        })}
      </ul>
      <button type="submit" disabled={picked.size === 0 || give.isPending} className="min-h-11 rounded-lg bg-accent-gold px-4 text-sm font-semibold text-bg-base disabled:opacity-50">
        {t("stash.giveAction")}
      </button>
    </form>
  );
}
