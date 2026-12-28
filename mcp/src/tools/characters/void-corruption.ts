import type { TokenRef } from "../../auth/token-ref.js";
import type { ApiClient } from "../../api/client.js";
import * as campaignsApi from "../../api/campaigns.js";
import * as charactersApi from "../../api/characters.js";
import type { VoidStage } from "../../game-data/types.js";
import type { ToolResult } from "../../types.js";
import { asRecord, text, textError } from "../helpers.js";
import { renderVoidCorruption, voidStep } from "./sheet.js";
import { PLAYER_FIELD, playerValue } from "../player-text.js";

/** The character's campaign, or an error to answer: the DM endpoint lives under it. */
function campaignOf(char: Record<string, unknown>, characterId: number): number | ToolResult {
  const campaignId = Number(char.campaignId);
  if (!Number.isInteger(campaignId) || campaignId <= 0) {
    return textError(`${playerValue(PLAYER_FIELD.characterName, char.name, `Character ${characterId}`)} is in no campaign. Only the campaign's DM changes Void corruption. Nothing was changed.`);
  }
  return campaignId;
}

/**
 * The DM sets a character's Void corruption step. The app's DM endpoint
 * (setVoidCorruption in /characters/control) decides: only the campaign's DM,
 * only from 0 to the number of stages, and from the stage where the DM takes
 * over never lower by steps (only release_void_corruption clears it). The
 * character is read first, for its campaign (the endpoint lives under it) and
 * its current step.
 */
export async function setVoidCorruption(
  client: ApiClient,
  token: TokenRef,
  characterId: number,
  level: number,
  stages: readonly VoidStage[],
): Promise<ToolResult> {
  if (stages.length === 0) {
    return textError("This game system has no Void corruption stages (void_corruption in get_game_data is empty), so there is no meter to set.");
  }
  if (level > stages.length) {
    return textError(`Void corruption goes from 0 to ${stages.length} (one step per stage: ${stages.map((s, i) => `${i + 1} ${s.labelEn?.trim() || s.name}`).join(", ")}). Nothing was changed.`);
  }
  const char = asRecord(await charactersApi.getCharacter(client, token, characterId));
  const campaignId = campaignOf(char, characterId);
  if (typeof campaignId !== "number") return campaignId;
  const current = voidStep(asRecord(char.data ?? {}).voidCorruption, stages);
  if (level < current && stages.slice(0, current).some((s) => s.gmTakesOver)) {
    return textError(
      `${playerValue(PLAYER_FIELD.characterName, char.name, `Character ${characterId}`)} is at step ${current}, where the DM has taken over: the step can no longer be lowered step by step. To free the character, release its Void corruption to 0 (update_character with release_void_corruption: true). Nothing was changed.`,
    );
  }
  const saved = asRecord(
    await campaignsApi.characterControl(client, token, campaignId, { action: "setVoidCorruption", characterId, level }),
  );
  const data = asRecord(saved.data ?? {});
  const step = voidStep(data.voidCorruption, stages);
  const lines = [`${playerValue(PLAYER_FIELD.characterName, char.name, `Character ${characterId}`)}: ${renderVoidCorruption(step, stages).join("\n")}`];
  lines.push(
    stages.slice(0, step).some((s) => s.gmTakesOver)
      ? "From now on you play this character. Tell the player, and log it in the session."
      : "The player sees the meter, the boon, the Void ability and the price on their sheet. Log what caused it in the session.",
  );
  return text(lines.join("\n"));
}

/**
 * The DM releases a character from the Void: the step back to 0 from any
 * stage, also the one where the DM takes over. The app's DM endpoint
 * (releaseVoidCorruption in /characters/control) checks that the caller is
 * the campaign's DM.
 */
export async function releaseVoidCorruption(
  client: ApiClient,
  token: TokenRef,
  characterId: number,
  stages: readonly VoidStage[],
): Promise<ToolResult> {
  if (stages.length === 0) {
    return textError("This game system has no Void corruption stages (void_corruption in get_game_data is empty), so there is nothing to release.");
  }
  const char = asRecord(await charactersApi.getCharacter(client, token, characterId));
  const name = playerValue(PLAYER_FIELD.characterName, char.name, `Character ${characterId}`);
  const campaignId = campaignOf(char, characterId);
  if (typeof campaignId !== "number") return campaignId;
  const before = voidStep(asRecord(char.data ?? {}).voidCorruption, stages);
  const wasTakenOver = stages.slice(0, before).some((s) => s.gmTakesOver);
  const saved = asRecord(await campaignsApi.characterControl(client, token, campaignId, { action: "releaseVoidCorruption", characterId }));
  const step = voidStep(asRecord(saved.data ?? {}).voidCorruption, stages);
  const lines = [`${name}: released from Void corruption (step ${before} to ${step}). ${renderVoidCorruption(step, stages).join("\n")}`];
  lines.push(
    wasTakenOver
      ? "The player plays the character again. Tell the player, and log in the session how the character was freed."
      : "The stage bonuses no longer count. Log in the session how the character was freed.",
  );
  return text(lines.join("\n"));
}
