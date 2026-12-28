import { DmEquipmentSchema, type DmEquipment } from "@/lib/schemas/character";
import { StashEnemySchema, StashNpcSchema, type StashEnemy, type StashKind } from "@/lib/schemas/stash";
import type { ReadyCampaignStashEntry } from "@/lib/schemas/ready-campaign";

// What the reader of a ready campaign shows of its stash: each entry
// read with its kind's schema, so the view gets typed fields, not raw JSON.

/** One stash entry of a ready campaign as the reader shows it. */
export type ReadyStashCard = {
  id: number;
  kind: StashKind;
  name: string;
  role: string;
  description: string;
  equipment: DmEquipment | null;
  enemy: StashEnemy | null;
};

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** A stash entry's name, role, description and (for equipment and enemies) its stats. */
export function readyStashCard(entry: ReadyCampaignStashEntry): ReadyStashCard {
  const equipment = entry.kind === "equipment" ? DmEquipmentSchema.safeParse(entry.data) : null;
  const enemy = entry.kind === "enemy" ? StashEnemySchema.safeParse(entry.data) : null;
  const npc = entry.kind === "npc" ? StashNpcSchema.safeParse(entry.data) : null;
  const eq = equipment?.success ? equipment.data : null;
  const foe = enemy?.success ? enemy.data : null;
  return {
    id: entry.id,
    kind: entry.kind,
    name: text(entry.data.name),
    role: (npc?.success ? npc.data.role : "") || (foe?.role ?? ""),
    description: text(entry.data.description),
    equipment: eq,
    enemy: foe,
  };
}
