import type { TokenRef } from "../auth/token-ref.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ApiClient } from "../api/client.js";
import { registerCharacterReadTools } from "./characters/read.js";
import { registerCharacterBuildTools } from "./characters/build.js";
import { registerCharacterEquipmentTools } from "./characters/equipment.js";
import { registerCharacterGameplayTools } from "./characters/gameplay.js";
import { registerCharacterRestTools } from "./characters/rest.js";
import { registerCharacterHandOverTools } from "./characters/hand-over.js";
import { registerCharacterStealTools } from "./characters/steal.js";
import { registerCharacterShopTools } from "./characters/shop.js";

// Player-facing character tools, split by concern under ./characters/.
// Every write goes through withCharacter (helpers.ts): serialised per
// character and sending only the keys the tool changed.
export function registerPlayerCharacterTools(server: McpServer, client: ApiClient, token: TokenRef): void {
  registerCharacterReadTools(server, client, token);
  registerCharacterBuildTools(server, client, token);
  registerCharacterEquipmentTools(server, client, token);
  registerCharacterGameplayTools(server, client, token);
  registerCharacterRestTools(server, client, token);
  registerCharacterHandOverTools(server, client, token);
  registerCharacterStealTools(server, client, token);
  registerCharacterShopTools(server, client, token);
}
