"use client";

import type { ReactNode } from "react";
import { useT, type TranslationKey } from "@/lib/i18n";
import type { ReadyCampaignSession } from "@/lib/schemas/ready-campaign";

function Block({ label, children }: { label: TranslationKey; children: ReactNode }) {
  const { t } = useT();
  return (
    <div className="space-y-2">
      <h4 className="text-xs font-semibold uppercase tracking-wider text-text-faint">{t(label)}</h4>
      {children}
    </div>
  );
}

function Prose({ text }: { text: string }) {
  return text ? <p className="whitespace-pre-line text-sm leading-relaxed text-text-muted">{text}</p> : null;
}

type Entry = { key: string; title: string; detail?: string; text?: string };

function Entries({ label, entries }: { label: TranslationKey; entries: readonly Entry[] }) {
  if (entries.length === 0) return null;
  return (
    <Block label={label}>
      <ul className="space-y-2">
        {entries.map((e) => (
          <li key={e.key} className="rounded-md border border-border bg-bg-base px-3 py-2">
            {e.title && <p className="font-medium text-text-base">{e.title}</p>}
            {e.detail && <p className="text-xs text-text-faint">{e.detail}</p>}
            {e.text && <Prose text={e.text} />}
          </li>
        ))}
      </ul>
    </Block>
  );
}

/** One session of a ready campaign, read only: the story, places, people, encounters, things and notes. */
export function ReadyCampaignSessionView({ session }: { session: ReadyCampaignSession }) {
  const { t } = useT();
  const d = session.data;
  return (
    <section className="space-y-4 rounded-lg border border-border bg-bg-surface p-4">
      <h3 className="text-lg font-semibold text-text-base">
        {t("readyCampaign.sessionHeading", { n: session.sessionNumber })}
        {session.title && <span className="ml-2 font-normal text-text-muted">{session.title}</span>}
      </h3>
      {d.hook && <Block label="session.hook"><Prose text={d.hook} /></Block>}
      {d.prolog && <Block label="session.prologue"><Prose text={d.prolog} /></Block>}
      <Entries label="play.readAloud" entries={d.readAloud.map((r, i) => ({ key: `r${i}`, title: r.title, text: r.text }))} />
      <Entries label="session.places" entries={d.places.map((p, i) => ({ key: `p${i}`, title: p.name, text: p.description || p.notes }))} />
      <Entries label="session.npcs" entries={d.npcs.map((n, i) => ({ key: `n${i}`, title: n.name, detail: n.role, text: n.description }))} />
      <Entries
        label="readyCampaign.encounters"
        entries={d.encounters.map((e, i) => ({
          key: `e${i}`,
          title: e.name,
          detail: [e.location, e.enemies.map((x) => x.name).filter(Boolean).join(", ")].filter(Boolean).join(" · "),
          text: [e.tactics, e.loot].filter(Boolean).join("\n\n"),
        }))}
      />
      <Entries label="session.items" entries={d.items.map((it, i) => ({ key: `i${i}`, title: it.name, detail: it.plannedLocation, text: it.description }))} />
      <Entries label="session.equipment" entries={d.equipment.map((eq, i) => ({ key: `q${i}`, title: eq.name, detail: eq.plannedLocation, text: eq.description }))} />
      <Entries
        label="session.turningPoints"
        entries={d.turningPoints.map((tp, i) => ({
          key: `t${i}`,
          title: tp.description,
          text: tp.consequence ? `${t("readyCampaign.consequence")}: ${tp.consequence}` : undefined,
        }))}
      />
      <Entries label="session.dmNotes" entries={d.dmNotes.map((n, i) => ({ key: `d${i}`, title: "", text: n.text }))} />
    </section>
  );
}
