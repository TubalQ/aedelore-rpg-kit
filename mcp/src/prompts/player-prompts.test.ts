import { test } from "node:test";
import assert from "node:assert/strict";
import { PLAYER_PROMPTS } from "./player-prompts.js";
import { DM_PROMPTS } from "./dm-prompts.js";
import { playerPreamble } from "./preambles.js";


test("the build prompt sends the model to the game data for attributes and points", () => {
  const p = PLAYER_PROMPTS.find((x) => x.name === "player_build_character");
  assert.ok(p);
  const text = p.buildPrompt({ character_id: "1" }, "", "full");
  assert.match(text, /get_game_data[^\n]*"attributes"/);
  assert.match(text, /freePointsTotal/);
  assert.match(text, /maxPointsPerField/);
});

function allPromptTexts(): string[] {
  const args = { character_id: "1", budget: "10", playstyle: "support", type: "combat", hours: "3", count: "2" };
  return [...PLAYER_PROMPTS, ...DM_PROMPTS].flatMap((p) => (["full", "play"] as const).map((profile) => p.buildPrompt(args, "", profile)));
}

// the prompts never tell the AI to set arcana or HP for a rest itself.
test("the prompts send rests to the rest tool, not to update_character", () => {
  for (const text of allPromptTexts()) {
    assert.doesNotMatch(text, /\b2 on rest\b|rest\*\* -> call `update_character`|2 on a short rest|A long rest fills arcana/);
  }
  for (const profile of ["full", "play"] as const) {
    const companion = PLAYER_PROMPTS.find((x) => x.name === "player_play_session")?.buildPrompt({ character_id: "1" }, "", profile) ?? "";
    assert.match(companion, /\*\*Short or long rest\*\* -> call `rest` \(action short or long\)/);
    assert.match(companion, /a rest gives back what the rules say, applied by `rest`/);
    assert.match(companion, /use_potion/);
    for (const tool of ["shop", "hand_over", "steal"]) assert.match(companion, new RegExp(`\`${tool}\``));
    assert.match(playerPreamble(profile), /### When to call `rest`:\n- The character takes a short or a long rest -> `rest` action short or long/);
    assert.match(playerPreamble(profile), /### When to call `update_character` with use_potion \/ potions:/);
  }
});
