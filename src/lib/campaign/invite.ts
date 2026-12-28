/** The page where a player joins a campaign with its share code. */
export const JOIN_PATH = "/campaigns/join";

/** The join page with the code, and a character to bring, filled in. */
export function joinPath(code?: string, characterId?: number): string {
  const query = new URLSearchParams();
  if (code) query.set("code", code);
  if (characterId !== undefined) query.set("character", String(characterId));
  const search = query.toString();
  return search ? `${JOIN_PATH}?${search}` : JOIN_PATH;
}

/**
 * "Create character" on the join page: the wizard comes back to the
 * join page with the code kept. Before, it came back to an empty form and the
 * new character was left outside the campaign.
 */
export function createCharacterFromJoin(code: string): string {
  return `/characters/new?returnTo=${encodeURIComponent(joinPath(code.trim()))}`;
}

/** What a copy button puts on the clipboard: the invite link, which pre-fills the code on the join page, or the bare code. */
export function inviteText(which: "link" | "code", origin: string, shareCode: string): string {
  return which === "link" ? `${origin}${joinPath(shareCode)}` : shareCode;
}
