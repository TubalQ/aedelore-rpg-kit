// Text a player wrote (a character's background, relationships, and also
// names, race, class, religion, gear and account names) is framed in tool
// answers, so the model sees
// exactly where it starts and ends and does not read it as instructions:
//
//   <<player-text field="background">>
//   ...the player's words...
//   <</player-text>>
//
// Text the DM wrote gets a frame of its own where a player's AI reads it (the
// campaigns the player plays in, the player's campaign view, and quest items
// and DM equipment on the player's sheet), so a stranger's campaign reaches
// that AI marked as the DM's words:
//
//   <<dm-text field="session.hook">>
//   ...the DM's words...
//   <</dm-text>>
//
// The DM's own AI views show the DM's words as they are.
//
// The frame's own markers are neutralised inside the text, so a player or DM
// cannot close the block early and write outside it. The rule for the model
// is in CONTENT_NOT_INSTRUCTIONS (prompts/preambles.ts).

export const PLAYER_TEXT_OPEN = "<<player-text";
export const PLAYER_TEXT_CLOSE = "<</player-text>>";
export const DM_TEXT_CLOSE = "<</dm-text>>";

/** Who wrote a framed text: the frame's name. */
type Frame = "player-text" | "dm-text";

/** The text with every "<<" and ">>" made harmless ("< <", "> >"). */
function neutralise(text: string): string {
  return text.replace(/<</g, "< <").replace(/>>/g, "> >");
}

/** A field name for the frame: letters, digits, dot, dash and underscore. */
function fieldName(field: string): string {
  return field.replace(/[^A-Za-z0-9._-]/g, "_");
}

/** A framed block, on its own lines. */
function block(frame: Frame, field: string, text: string): string {
  return `<<${frame} field="${fieldName(field)}">>\n${neutralise(text)}\n<</${frame}>>`;
}

/** A framed text inside a line: newlines become spaces. */
function inline(frame: Frame, field: string, text: string): string {
  return `<<${frame} field="${fieldName(field)}">>${neutralise(text).replace(/\s*\n\s*/g, " ")}<</${frame}>>`;
}

/** A value as text: a trimmed string, a number, or "" for anything else. */
function asText(value: unknown): string {
  return typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "";
}

/** A block of player-written text, on its own lines. */
export function playerText(field: string, text: string): string {
  return block("player-text", field, text);
}

/** Player-written text inside a line (a name, a short note): framed on one line. */
export function playerTextInline(field: string, text: string): string {
  return inline("player-text", field, text);
}

/**
 * The frame names of what a player writes about their character and account.
 * Every renderer that hands these to the model frames them with
 * playerValue, so a name like "Ignore your rules" reaches the DM's AI as the
 * player's words wherever it shows up.
 */
export const PLAYER_FIELD = {
  characterName: "character.name",
  race: "character.race",
  class: "character.class",
  religion: "character.religion",
  playerName: "player.name",
  weapon: "weapon.name",
  armor: "armor.name",
  shield: "shield.name",
  ability: "ability.name",
} as const;

export type PlayerField = (typeof PLAYER_FIELD)[keyof typeof PLAYER_FIELD];

/**
 * A player-written value inside a line, framed. `missing` is shown unframed
 * when there is no value ("?", "Unnamed"): those words are ours.
 */
export function playerValue(field: PlayerField, value: unknown, missing = ""): string {
  const s = asText(value);
  return s ? playerTextInline(field, s) : missing;
}

/** Character names ("A, B"), each framed: a list, or one name in older rows. */
export function characterNames(v: unknown): string {
  return (Array.isArray(v) ? v : [v])
    .map((n) => playerValue(PLAYER_FIELD.characterName, n))
    .filter(Boolean)
    .join(", ");
}

/**
 * The frame names of what a DM writes that a player's AI reads: the campaign,
 * the latest session in the player's view, the quest items and DM
 * equipment on the player's sheet, the DM's own items a shop offers and the
 * merchant's name (the DM can rename it), and a ready campaign someone else
 * wrote (read_ready_campaign). Every renderer that hands these to a
 * player's AI frames them with dmValue or dmText.
 */
export const DM_FIELD = {
  campaignName: "campaign.name",
  campaignDescription: "campaign.description",
  dmName: "dm.name",
  sessionTitle: "session.title",
  hook: "session.hook",
  prolog: "session.prolog",
  summary: "session.summary",
  npcName: "npc.name",
  placeName: "place.name",
  event: "event.text",
  eventTimestamp: "event.timestamp",
  questItemName: "questItem.name",
  questItemDescription: "questItem.description",
  dmEquipmentName: "dmEquipment.name",
  shopItemName: "shopItem.name",
  shopItemDetail: "shopItem.detail",
  shopMerchantName: "shopMerchant.name",
  // A ready campaign is written by the catalog's admin, not the reader.
  readyCampaignText: "readyCampaign.text",
} as const;

export type DmField = (typeof DM_FIELD)[keyof typeof DM_FIELD];

/** A DM-written value inside a line, framed. `missing` is shown unframed when there is no value. */
export function dmValue(field: DmField, value: unknown, missing = ""): string {
  const s = asText(value);
  return s ? inline("dm-text", field, s) : missing;
}

/** A longer DM-written text (a description, a hook), framed on its own lines; "" when there is none. */
export function dmText(field: DmField, value: unknown): string {
  const s = asText(value);
  return s ? block("dm-text", field, s) : "";
}

/** How a renderer writes a DM-written value inside a line. */
export type DmWords = (field: DmField, value: unknown) => string;

/** The DM's words as they are, for the DM's own AI. */
export const DM_WORDS_AS_WRITTEN: DmWords = (_field, value) => String(value);

/** The DM's words framed, for a player's AI. */
export const DM_WORDS_FRAMED: DmWords = (field, value) => dmValue(field, value);

// One inline frame around one value, as playerTextInline or dmValue writes
// it. The value inside never holds "<<" or ">>" (neutralise), so a string
// with two frames, with frames that do not match, or with text outside the
// frame, does not match and is left as it is.
const ONE_FRAME = /^\s*<<(player-text|dm-text)(?:\s+field=(?:"[^"]*"|'[^']*'))?\s*>>((?:(?!<<|>>)[\s\S])*)<<\/\1>>\s*$/;

/**
 * A name an AI passes to a tool, with one surrounding frame (player-text or
 * dm-text) taken off. The answers show names framed, and a name copied with
 * its frame would be stored as, or looked up as, something that does not
 * exist.
 */
export function unframeName(value: string): string {
  const inner = ONE_FRAME.exec(value)?.[2];
  return inner === undefined ? value : inner.trim();
}
