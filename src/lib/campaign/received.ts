import type { PlayerCampaignSummaryView } from "@/lib/db/queries/campaigns";
import { withoutDmCopySuffix } from "@/lib/stash/holdings";

/** A quest item in the player's summary; sessionNumber is null for one that came another way. */
export interface ReceivedItem {
  name: string;
  description: string;
  givenTo: string[] | undefined;
  sessionNumber: number | null;
}

/** Equipment in the player's summary, as for items. */
export interface ReceivedEquipment {
  name: string;
  type: string;
  rarity: string;
  givenTo: string[] | undefined;
  sessionNumber: number | null;
}

/** What the player's character received: from the sessions first, then what it holds that came another way. */
export function receivedLoot(data: PlayerCampaignSummaryView | undefined): { allItems: ReceivedItem[]; allEquipment: ReceivedEquipment[] } {
  if (!data) return { allItems: [], allEquipment: [] };
  // The server lists what each session handed to this character (givenToMe):
  // it knows the character's id, and the names alone would also match a
  // character that had the name before.
  const items = data.sessions.flatMap((s) =>
    s.received.items.map((it) => ({ name: it.name, description: it.description, givenTo: it.givenTo, sessionNumber: s.sessionNumber })),
  );
  // "Received" = given to this character. Merely-visible loot still shows in
  // the session cards below, but must not be mislabelled as received here.
  const equipment = data.sessions.flatMap((s) =>
    s.received.equipment.map((eq) => ({ name: eq.name, type: eq.type, rarity: eq.rarity, givenTo: eq.givenTo, sessionNumber: s.sessionNumber })),
  );
  // Also what the character holds that came another way (the stash, the DM's
  // panel): the list said "nothing received" while the sheet had it.
  const held = data.myCharacter?.held;
  const seenItems = new Set(items.map((it) => it.name));
  const seenEquipment = new Set(equipment.map((eq) => eq.name));
  const heldItems = (held?.items ?? [])
    .filter((it) => !seenItems.has(it.name))
    .map((it) => ({ name: it.name, description: it.description, givenTo: undefined, sessionNumber: null }));
  const heldEquipment = (held?.equipment ?? [])
    .filter((eq) => !seenEquipment.has(eq.name) && !seenEquipment.has(withoutDmCopySuffix(eq.name)))
    .map((eq) => ({ name: eq.name, type: eq.type, rarity: eq.rarity ?? "common", givenTo: undefined, sessionNumber: null }));
  return {
    allItems: [...items.map((it) => ({ ...it, sessionNumber: it.sessionNumber as number | null })), ...heldItems],
    allEquipment: [...equipment.map((eq) => ({ ...eq, sessionNumber: eq.sessionNumber as number | null })), ...heldEquipment],
  };
}
