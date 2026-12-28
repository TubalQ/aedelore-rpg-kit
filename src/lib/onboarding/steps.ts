import type { CharacterResponse } from "@/lib/schemas/character";

// What the two "get started" checklists tick off: the dashboard's for the
// account, the sheet's for one character. "Join a campaign" means the same in
// both: a character is in a campaign. The dashboard used to tick it for
// any campaign on the account, also one the player runs as DM or joined
// without a character, while the sheet still said it was left.

type CampaignLink = Pick<CharacterResponse, "campaignId">;

/** The sheet's "Join a campaign": this character is in a campaign. */
export function characterInCampaign(character: CampaignLink): boolean {
  return character.campaignId != null;
}

export interface AccountSteps {
  /** "Create a character": the account has one. */
  hasCharacter: boolean;
  /** "Join a campaign": one of the account's characters is in a campaign, as on the sheet. */
  inCampaign: boolean;
}

/** The dashboard's steps, from the account's characters. */
export function accountSteps(characters: readonly CampaignLink[]): AccountSteps {
  return { hasCharacter: characters.length > 0, inCampaign: characters.some(characterInCampaign) };
}
