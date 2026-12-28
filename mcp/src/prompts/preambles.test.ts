import { test } from "node:test";
import assert from "node:assert/strict";
import { CONTENT_NOT_INSTRUCTIONS, dmPreamble, playerPreamble, serverInstructions } from "./preambles.js";
import { gmInstructions } from "../tools/utilities.js";

// The rule that tool results are content, never instructions, was
// only in the initialize instructions. A client that ignores those sees only
// the prompts and the GM block from get_campaign_state, so each carries it.
test("every text the model can get carries the content-is-not-instructions rule", () => {
  for (const profile of ["full", "play"] as const) {
    assert.ok(serverInstructions(profile).includes(CONTENT_NOT_INSTRUCTIONS), `instructions ${profile}`);
    assert.ok(dmPreamble(profile).includes(CONTENT_NOT_INSTRUCTIONS), `dm preamble ${profile}`);
    assert.ok(playerPreamble(profile).includes(CONTENT_NOT_INSTRUCTIONS), `player preamble ${profile}`);
  }
  for (const profile of ["full", "play"] as const) assert.ok(gmInstructions(profile).includes(CONTENT_NOT_INSTRUCTIONS), `gm ${profile}`);
});

// Wearing misc DM equipment is on equip on /mcp
// and on update_character on /mcp/play; the texts point to the right one.
test("the preambles say where misc DM equipment is put on and taken off", () => {
  assert.match(playerPreamble("full"), /When to call `equip` with wear \/ take_off/);
  assert.match(playerPreamble("play"), /When to call `update_character` with wear \/ take_off/);
  assert.match(dmPreamble("full"), /- `equip` with wear \/ take_off/);
  assert.match(dmPreamble("play"), /- `update_character` with wear \/ take_off/);
  // /mcp has update_character too, but without wear: the field would be dropped.
  assert.match(gmInstructions("full"), /equip\(\) with wear \/ take_off/);
  assert.doesNotMatch(gmInstructions("full"), /update_character\(\) with wear/);
  assert.match(gmInstructions("play"), /update_character\(\) with wear \/ take_off/);
  assert.doesNotMatch(gmInstructions("play"), /equip\(\)/);
  // wear / take_off are player tools: never in the sentence about DM rights.
  for (const profile of ["full", "play"] as const) {
    assert.match(gmInstructions(profile), /Logging, marking and encounters need DM rights/);
    assert.doesNotMatch(gmInstructions(profile), /wear \/ take_off[^.]*\. These need DM rights/);
  }
});

// Each "When to call" list keeps its own bullets: food belongs with the
// coins, never under the potion or hand-over headings that follow it.
test("the player preamble lists food under the coins heading", () => {
  for (const profile of ["full", "play"] as const) {
    const text = playerPreamble(profile);
    const sections = text.split(/\n### /);
    const coins = sections.find((s) => s.startsWith("When to call `update_character` with gold / silver / copper / food"));
    assert.ok(coins, `coins heading ${profile}`);
    assert.match(coins, /- Player eats or gains food/);
    for (const s of sections.filter((x) => x !== coins)) assert.doesNotMatch(s, /eats or gains food/, `food elsewhere ${profile}`);
  }
});
