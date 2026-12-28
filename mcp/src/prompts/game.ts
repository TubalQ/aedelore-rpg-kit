/**
 * The game this MCP server plays: its name and the few lines of the prompts
 * that describe it. Everything else in the prompts is about the platform and
 * holds for any game, so a game of its own changes only this file. The values
 * below describe the example system; write your own game's here.
 */
export const GAME = {
  /** The game's name, as the prompts and the sign-in page show it. */
  name: "Example Fantasy",
  /** The server's name in the MCP handshake. */
  serverName: "Example Fantasy",
  /** What the game is, after "running <name>," in the DM preamble and the server instructions. */
  pitch: "a fantasy tabletop RPG with its own world, races, classes, religions, lore, and rules",
  /** The same for the player preamble. */
  playerPitch: "a fantasy tabletop RPG with its own world, races, classes, religions, and lore",
  /** A few names from the game's headline canon, which the prompts ask the AI not to reach for every time. */
  headlineCanon: "its oldest powers and greatest threats",
  /** The DM preamble's rule on tone: its heading and its text. */
  toneHeading: "TONE",
  toneRule:
    "Follow the tone the DM sets. Choices carry weight, NPCs have agendas, and the world does not bend to player whims.",
  /** The tone in the player preamble's last rule and at the end of the server instructions. */
  playerTone: "adventurous fantasy",
  serverTone: "fantasy, in the tone the table has chosen",
} as const;

/** The name in capitals, for the preambles' headings. */
export const GAME_TITLE = GAME.name.toUpperCase();
