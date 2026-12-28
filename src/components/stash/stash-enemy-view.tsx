"use client";

import Link from "next/link";
import { Swords } from "lucide-react";
import { useT } from "@/lib/i18n";
import type { StashEnemy, StashEntry } from "@/lib/schemas/stash";
import { Stat } from "./stash-equipment-view";

/** An enemy template's stats and notes. */
export function StashEnemyView({ enemy }: { enemy: StashEnemy }) {
  const { t } = useT();
  return (
    <>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label={t("encounter.maxHp")} value={enemy.maxHp} />
        <Stat label={t("sessionCard.encounter.enemyAtk")} value={enemy.atkBonus} />
        <Stat label={t("sessionCard.encounter.enemyDmg")} value={enemy.dmg} />
        <Stat label={t("sessionCard.encounter.enemyWeapon")} value={enemy.weapon} />
        <Stat label={t("sessionCard.encounter.enemyArmor")} value={enemy.armor} />
        <Stat label={t("stash.enemyDisposition")} value={enemy.disposition} />
      </div>
      {enemy.notes && <p className="whitespace-pre-line text-sm leading-relaxed text-text-muted">{enemy.notes}</p>}
    </>
  );
}

/** The encounters with copies of an enemy template. The copies never keep it from being deleted. */
export function StashEnemyUses({ entry }: { entry: StashEntry }) {
  const { t } = useT();
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-text-faint">{t("stash.colWhere")}</h3>
      <p className="text-sm text-text-muted">{t("stash.enemyFromCombat")}</p>
      {entry.uses.length === 0 && <p className="text-sm text-text-faint">{t("stash.enemyNoCopies")}</p>}
      <ul className="flex flex-col gap-2">
        {entry.uses.map((u, i) => (
          <li key={i} className="flex items-start gap-3 rounded-lg border border-border bg-bg-base px-3 py-2.5">
            <Swords size={15} className="mt-0.5 shrink-0 text-accent-red" aria-hidden="true" />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5 text-sm">
              <Link href={`/sessions/${u.sessionId}`} className="font-medium text-text-base hover:text-accent-gold">
                {t("stash.enemyCopiesIn", { n: u.sessionNumber })}
                {u.sessionTitle && ` · ${u.sessionTitle}`}
              </Link>
              <span className="text-xs text-text-faint">
                {[u.scene ? t("stash.inScene", { name: u.scene }) : "", t(u.count === 1 ? "stash.enemyCopy" : "stash.enemyCopies", { count: u.count })].filter(Boolean).join(" · ")}
              </span>
            </div>
          </li>
        ))}
      </ul>
      {entry.uses.length > 0 && <p className="text-xs text-text-faint">{t("stash.enemyDeleteHint")}</p>}
    </section>
  );
}
