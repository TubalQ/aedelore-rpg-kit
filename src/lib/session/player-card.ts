import type { SessionItem } from "@/lib/schemas/session";

// How the player's session card reads one session's player view: the lists
// with the fields it shows, and which of its three tiers have anything in them.

export interface PlayerSessionContent {
  npcs: { name: string; role: string; description: string; disposition: string }[];
  places: { name: string; description: string; ownDescription?: string }[];
  encounters: { name: string; location: string; status: string }[];
  items: Pick<SessionItem, "name" | "description" | "givenTo">[];
  equipment: { name: string; type: string; description: string; rarity: string }[];
  readAloud: { title: string; text: string }[];
  eventLog: { text: string; timestamp: string }[];
  turningPoints: { description: string; consequence: string }[];
  summary: string;
  followUp: string;
  hook: string;
  prolog: string;
  hasStory: boolean;
  hasScene: boolean;
  hasRewards: boolean;
  hasGains: boolean;
}

export function playerSessionContent(d: Record<string, unknown>): PlayerSessionContent {
  const npcs = (d.npcs ?? []) as PlayerSessionContent["npcs"];
  const places = (d.places ?? []) as PlayerSessionContent["places"];
  const encounters = (d.encounters ?? []) as PlayerSessionContent["encounters"];
  const items = (d.items ?? []) as PlayerSessionContent["items"];
  const equipment = (d.equipment ?? []) as PlayerSessionContent["equipment"];
  const readAloud = (d.readAloud ?? []) as PlayerSessionContent["readAloud"];
  const eventLog = (d.eventLog ?? []) as PlayerSessionContent["eventLog"];
  const turningPoints = (d.turningPoints ?? []) as PlayerSessionContent["turningPoints"];
  const summary = (d.sessionNotes as Record<string, string> | undefined)?.summary ?? "";
  const followUp = (d.sessionNotes as Record<string, string> | undefined)?.followUp ?? "";
  const hook = (d.hook ?? "") as string;
  const prolog = (d.prolog ?? "") as string;

  const hasStory = Boolean(summary) || readAloud.length > 0 || Boolean(hook) || Boolean(prolog);
  const hasScene = places.length > 0 || npcs.length > 0 || encounters.length > 0;
  const hasRewards = items.length > 0 || equipment.length > 0;
  const hasGains = hasRewards || turningPoints.length > 0 || Boolean(followUp) || eventLog.length > 0;

  return {
    npcs, places, encounters, items, equipment, readAloud, eventLog, turningPoints,
    summary, followUp, hook, prolog, hasStory, hasScene, hasRewards, hasGains,
  };
}

// Free-text disposition → a friend/neutral/hostile dot colour. Matches sv + en
// keywords players' DMs actually type ("Vänlig", "hostile", "Hjälpsam", ...).
export function dispositionDot(disposition: string): string {
  const s = (disposition || "").toLowerCase();
  if (/hostil|enemy|fiende|fientlig|aggress|hotfull|misstänk/.test(s)) return "bg-accent-red";
  if (/friend|vänlig|allier|\bally\b|hjälpsam|god vän/.test(s)) return "bg-accent-green";
  return "bg-text-faint";
}

// Rarity → name colour. Common (or blank) stays neutral. Enchanted, the step
// between common and rare in RARITIES, is coloured as uncommon.
export function rarityClass(rarity: string): string {
  const s = (rarity || "").toLowerCase();
  if (/legend|artifact|epic|mytisk/.test(s)) return "text-accent-gold";
  if (/rare|sällsynt/.test(s)) return "text-accent-blue";
  if (/uncommon|ovanlig|enchant|förtrollad/.test(s)) return "text-accent-green";
  return "text-text-base";
}

export const isCommon = (r: string): boolean => !r || /^common$|^vanlig/i.test(r.trim());
