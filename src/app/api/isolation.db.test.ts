import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { sql, type SQL } from "drizzle-orm";
import { PUBLIC_ROUTES, apiRoutes, isAdminRoute, type ApiRoute } from "./route-inventory";
import type { ApiErrorCode } from "@/lib/api/error-codes";

// The isolation net: two groups on one database, and every route
// asked by people who have no business there. For each route that names a
// group's resource (in its path or its body), a signed-in stranger and the
// DM of the other group get 401, 403 or 404, their answer carries none of
// the group's data, and no row changes. Routes for the DM alone also refuse
// the group's own player. Each probe has a control: the caller who may do it
// gets through, so a refusal is the check at work and not a request the
// route could not read. A probe "through their own campaign" lets the other
// DM name their own campaign with this group's character, entry, player or
// session in it, which a check on the campaign alone would let through. A
// probe with "another group's id in the body" lets the other group's player
// act on their own character with group A's id in the body; that refusal is
// the route's own coded answer (refusedAs), as for any id it cannot use.
//
// Every method of every route is in MATRIX or in PUBLIC_ROUTES
// (route-inventory.ts), so a new route fails here until someone says who may
// call it. Routes that act only on the caller's own account or rows ("own")
// and the signed-in game data ("global") are called by the same outsiders:
// the group's rows stay as they were and nothing of the group is in the answer.
// Outside the admin areas a refusal has a code, which the page shows in the
// player's language (rule 4).

const who = vi.hoisted(() => ({ user: null as { id: string; isAdmin: boolean } | null }));
vi.mock("@/lib/auth/api-auth", () => ({
  sessionAuth: async () => (who.user ? { user: who.user } : null),
  apiAuth: async () => (who.user ? { user: who.user } : null),
}));
// The matrix asks only who may open the live stream: no LISTEN connection.
vi.mock(import("@/lib/realtime/changes"), async (importOriginal) => ({
  ...(await importOriginal()),
  subscribeCampaign: async () => () => {},
}));

type Actor = "stranger" | "otherDm" | "otherPlayer" | "dm" | "player" | "player2" | "admin";

/** Signed in, with no relation to group A. */
const OUTSIDERS = ["stranger", "otherDm"] as const;
/** For what only the campaign's DM may do: the group's own player is refused too. */
const NOT_DM = ["stranger", "otherDm", "player"] as const;

interface Req {
  params?: Record<string, string | string[]>;
  body?: unknown;
  /** "?bookId=1" */
  query?: string;
}

interface Group {
  /** Written into the group's names and titles, so that a leak shows in an answer. */
  mark: string;
  dm: string;
  player: string;
  /** A member without a character. */
  player2: string;
  /** Removed from the campaign by the DM. */
  excluded: string;
  campaign: number;
  trashedCampaign: number;
  shareCode: string;
  /** The player's character in the campaign, holding stashQuest and stashEquipment. */
  character: number;
  /** The DM's own character in the campaign. */
  dmCharacter: number;
  /** The player's character in no campaign. */
  freeCharacter: number;
  trashedCharacter: number;
  session: number;
  trashedSession: number;
  stashQuest: number;
  stashEquipment: number;
  /** A quest entry nobody holds and no session uses. */
  stashFree: number;
  /** The player's message in the campaign chat's group. */
  chatGroupMessage: number;
  /** The player's message to player2, which only the two of them see. */
  chatDirectMessage: number;
}

interface Seed {
  a: Group;
  b: Group;
  stranger: string;
  admin: string;
  book: number;
  chapter: number;
  page: number;
  trashedBook: number;
  trashedChapter: number;
  trashedPage: number;
  /** The admin's ordinary campaign without players, which can become a ready campaign. */
  adminCampaign: number;
  /** The admin's ready campaigns: a draft and a published one. */
  readyDraft: number;
  readyPublished: number;
}

interface Probe {
  /** A few words for the test's name. */
  what: string;
  request: (s: Seed) => Req;
  /** Each of these gets 401, 403 or 404 (or `refusedAs`), sees nothing of group A, and changes nothing. */
  refused: readonly Actor[];
  /**
   * The refusal, when it comes after the check of the caller's own resource:
   * a foreign id in the body gets the route's own coded answer instead of
   * 401, 403 or 404.
   */
  refusedAs?: { status: number; code: ApiErrorCode };
  /** The control: this caller gets through (a 2xx, or the given status, which only comes past the check). */
  allowed: { as: Actor; request?: (s: Seed) => Req; status?: number };
}

/** A route that names a group's resource ("group"), or the wiki's and the rules' editing ("admin"). */
interface Guarded {
  scope: "group" | "admin";
  probes: Probe[];
}

/** A route that acts only on the caller's own account or rows ("own"), or reads the rules ("global"). */
interface Open {
  scope: "own" | "global";
  why: string;
  request?: (s: Seed) => Req;
}

type Entry = Guarded | Open;

const isOpen = (entry: Entry): entry is Open => entry.scope === "own" || entry.scope === "global";

const REFUSED = [401, 403, 404];

/** The code of an error answer, if it has one. */
function codeOf(text: string): string | undefined {
  try {
    const body: unknown = JSON.parse(text);
    const code = body && typeof body === "object" ? (body as { code?: unknown }).code : undefined;
    return typeof code === "string" ? code : undefined;
  } catch {
    return undefined;
  }
}

const url = process.env.TEST_DATABASE_URL;

const id = (n: number): string => String(n);
const inCampaign = (g: Group, extra: Record<string, string> = {}): Req["params"] => ({ id: id(g.campaign), ...extra });

/** One probe on a resource of group A, refused for `refused` and done by `as`. */
function probe(what: string, request: (s: Seed) => Req, refused: readonly Actor[], as: Actor, status?: number): Probe {
  return { what, request, refused, allowed: { as, status } };
}

/**
 * The other DM, through their own campaign, with group A's resource in the
 * request; the control is the same request with their own group's resource.
 */
function throughOwnCampaign(what: string, request: (container: Group, target: Group) => Req, status?: number): Probe {
  return {
    what: `${what}, through their own campaign`,
    request: (s) => request(s.b, s.a),
    refused: ["otherDm"],
    allowed: { as: "otherDm", request: (s) => request(s.b, s.b), status },
  };
}

/**
 * The other group's player acts on their own character, with group A's id in
 * the body; the control is the same request with their own group's id.
 */
function foreignInBody(
  what: string,
  request: (own: Group, target: Group) => Req,
  refusedAs: { status: number; code: ApiErrorCode },
  status?: number,
): Probe {
  return {
    what: `${what}, another group's id in the body`,
    request: (s) => request(s.b, s.a),
    refused: ["otherPlayer"],
    refusedAs,
    allowed: { as: "otherPlayer", request: (s) => request(s.b, s.b), status },
  };
}

/** The DM actions of POST /api/campaigns/[id]/characters/control, each with the group whose character it names. */
function controlActions(firstAttribute: () => string): Record<string, (g: Group) => Record<string, unknown>> {
  return {
    giveXp: (g) => ({ action: "giveXp", characterId: g.character, amount: 5 }),
    resetXp: (g) => ({ action: "resetXp", characterId: g.character }),
    giveItem: (g) => ({ action: "giveItem", characterId: g.character, item: { name: `${g.mark} map`, description: "" } }),
    removeItem: (g) => ({ action: "removeItem", characterId: g.character, itemName: `${g.mark} letter`, stashId: g.stashQuest }),
    giveEquipment: (g) => ({ action: "giveEquipment", characterId: g.character, equipment: { name: `${g.mark} cloak`, type: "misc" } }),
    removeEquipment: (g) => ({ action: "removeEquipment", characterId: g.character, equipmentName: `${g.mark} blade`, stashId: g.stashEquipment }),
    setLocks: (g) => ({ action: "setLocks", characterId: g.character, raceClassLocked: true }),
    updateHp: (g) => ({ action: "updateHp", characterId: g.character, delta: -1 }),
    setVoidCorruption: (g) => ({ action: "setVoidCorruption", characterId: g.character, delta: 1 }),
    releaseVoidCorruption: (g) => ({ action: "releaseVoidCorruption", characterId: g.character }),
    resetSteal: (g) => ({ action: "resetSteal", characterId: g.character }),
    adjustStats: (g) => ({ action: "adjustStats", characterId: g.character, attributes: { [firstAttribute()]: 1 } }),
    updateEquipmentHp: (g) => ({ action: "updateEquipmentHp", characterId: g.character, equipmentIndex: 0, stashId: g.stashEquipment, name: `${g.mark} blade`, hp: 3 }),
    detachOwn: (g) => ({ action: "detachOwn", characterId: g.dmCharacter }),
  };
}

function buildMatrix(names: { attribute: () => string; race: () => string; characterClass: () => string }): Record<string, Entry> {
  const control = [
    ...Object.entries(controlActions(names.attribute)).flatMap(([action, body]): Probe[] => [
      probe(action, (s) => ({ params: inCampaign(s.a), body: body(s.a) }), NOT_DM, "dm"),
      throughOwnCampaign(action, (container, target) => ({ params: inCampaign(container), body: body(target) })),
    ]),
    // Names no character, only the campaign.
    probe("releaseLongRest", (s) => ({ params: inCampaign(s.a), body: { action: "releaseLongRest" } }), NOT_DM, "dm"),
  ];
  const stashEntry = (s: Seed): Req["params"] => inCampaign(s.a, { stashId: id(s.a.stashFree) });
  const ownStashEntry = (container: Group, target: Group): Req["params"] => inCampaign(container, { stashId: id(target.stashFree) });

  return {
    // ─── Campaigns ─────────────────────────────────────────────
    "GET /api/campaigns/[id]": { scope: "group", probes: [probe("the campaign", (s) => ({ params: inCampaign(s.a) }), NOT_DM, "dm")] },
    "PUT /api/campaigns/[id]": {
      scope: "group",
      probes: [probe("rename", (s) => ({ params: inCampaign(s.a), body: { name: `${s.a.mark} renamed` } }), NOT_DM, "dm")],
    },
    "DELETE /api/campaigns/[id]": { scope: "group", probes: [probe("to the trash", (s) => ({ params: inCampaign(s.a) }), NOT_DM, "dm")] },
    "GET /api/campaigns/[id]/box": { scope: "group", probes: [probe("the box", (s) => ({ params: inCampaign(s.a) }), NOT_DM, "dm")] },
    "POST /api/campaigns/[id]/box": {
      scope: "group",
      probes: [
        probe("add", (s) => ({ params: inCampaign(s.a), body: { action: "add", item: { kind: "quest", quest: { name: `${s.a.mark} clue`, description: "" } } } }), NOT_DM, "dm"),
        throughOwnCampaign("remove an entry", (c, t) => ({ params: inCampaign(c), body: { action: "remove", id: t.stashFree } })),
        throughOwnCampaign("hand out to a character", (c, t) => ({ params: inCampaign(c), body: { action: "handout", id: c.stashFree, characterId: t.character } })),
      ],
    },
    "POST /api/campaigns/[id]/characters/control": { scope: "group", probes: control },
    "GET /api/campaigns/[id]/characters": { scope: "group", probes: [probe("the party with the sheets", (s) => ({ params: inCampaign(s.a) }), NOT_DM, "dm")] },
    // The DM's log of the steal rolls.
    "GET /api/campaigns/[id]/thefts": { scope: "group", probes: [probe("the thefts", (s) => ({ params: inCampaign(s.a) }), NOT_DM, "dm")] },
    // The DM clears it.
    "DELETE /api/campaigns/[id]/thefts": { scope: "group", probes: [probe("clear the thefts", (s) => ({ params: inCampaign(s.a) }), NOT_DM, "dm")] },
    // The shop: its state for the DM and the players, opened and closed
    // by the DM, the DM's log.
    "GET /api/campaigns/[id]/shop": { scope: "group", probes: [probe("the shop's state", (s) => ({ params: inCampaign(s.a) }), OUTSIDERS, "player")] },
    "POST /api/campaigns/[id]/shop": { scope: "group", probes: [probe("close the shop", (s) => ({ params: inCampaign(s.a), body: { action: "close" } }), NOT_DM, "dm")] },
    "GET /api/campaigns/[id]/shop/log": { scope: "group", probes: [probe("the shop log", (s) => ({ params: inCampaign(s.a) }), NOT_DM, "dm")] },
    "DELETE /api/campaigns/[id]/shop/log": { scope: "group", probes: [probe("clear the shop log", (s) => ({ params: inCampaign(s.a) }), NOT_DM, "dm")] },
    // ─── The campaign chat: the browser session, members only ─────
    "GET /api/campaigns/[id]/chat": { scope: "group", probes: [probe("the chat's conversations", (s) => ({ params: inCampaign(s.a) }), OUTSIDERS, "player")] },
    // The DM's pause; the control turns it on, so the chat stays open for the probes after.
    "PATCH /api/campaigns/[id]/chat": { scope: "group", probes: [probe("pause or resume the chat", (s) => ({ params: inCampaign(s.a), body: { paused: false } }), NOT_DM, "dm")] },
    "GET /api/campaigns/[id]/chat/messages": {
      scope: "group",
      probes: [
        probe("the group's messages", (s) => ({ params: inCampaign(s.a), query: "?with=group" }), OUTSIDERS, "player"),
        probe("two players' conversation", (s) => ({ params: inCampaign(s.a), query: `?with=${s.a.player2}` }), OUTSIDERS, "player"),
        throughOwnCampaign("a conversation with a player", (c, t) => ({ params: inCampaign(c), query: `?with=${t.player}` })),
      ],
    },
    "POST /api/campaigns/[id]/chat/messages": {
      scope: "group",
      probes: [
        probe("write to the group", (s) => ({ params: inCampaign(s.a), body: { to: "group", body: `${s.a.mark} hi`, clientId: randomUUID() } }), OUTSIDERS, "player"),
        {
          what: "write to a player, through their own campaign",
          request: (s) => ({ params: inCampaign(s.b), body: { to: [s.a.player], body: "hi", clientId: randomUUID() } }),
          refused: ["otherDm"],
          refusedAs: { status: 409, code: "chatRecipientGone" },
          allowed: { as: "otherDm", request: (s) => ({ params: inCampaign(s.b), body: { to: [s.b.player], body: "hi", clientId: randomUUID() } }) },
        },
      ],
    },
    "DELETE /api/campaigns/[id]/chat/messages/[messageId]": {
      scope: "group",
      probes: [
        probe("remove two players' message", (s) => ({ params: inCampaign(s.a, { messageId: id(s.a.chatDirectMessage) }) }), [...OUTSIDERS, "dm", "player2"], "player"),
        probe("remove a message in the group", (s) => ({ params: inCampaign(s.a, { messageId: id(s.a.chatGroupMessage) }) }), [...OUTSIDERS, "player2"], "dm"),
        throughOwnCampaign("remove a message", (c, t) => ({ params: inCampaign(c, { messageId: id(t.chatGroupMessage) }) })),
      ],
    },
    "POST /api/campaigns/[id]/chat/read": {
      scope: "group",
      probes: [probe("mark the group read", (s) => ({ params: inCampaign(s.a), body: { with: "group", lastId: s.a.chatGroupMessage } }), OUTSIDERS, "player2")],
    },
    "POST /api/campaigns/[id]/chat/blocks": {
      scope: "group",
      probes: [
        probe("block a member", (s) => ({ params: inCampaign(s.a), body: { userId: s.a.player } }), OUTSIDERS, "player2"),
        throughOwnCampaign("block a member", (c, t) => ({ params: inCampaign(c), body: { userId: t.player } })),
      ],
    },
    "DELETE /api/campaigns/[id]/chat/blocks/[userId]": {
      scope: "group",
      probes: [probe("lift a block", (s) => ({ params: inCampaign(s.a, { userId: s.a.player }) }), OUTSIDERS, "player2")],
    },
    "GET /api/campaigns/[id]/events": { scope: "group", probes: [probe("the live stream", (s) => ({ params: inCampaign(s.a) }), OUTSIDERS, "player")] },
    "GET /api/campaigns/[id]/excluded": { scope: "group", probes: [probe("the excluded", (s) => ({ params: inCampaign(s.a) }), NOT_DM, "dm")] },
    "DELETE /api/campaigns/[id]/excluded/[playerId]": {
      scope: "group",
      probes: [
        probe("lift an exclusion", (s) => ({ params: inCampaign(s.a, { playerId: s.a.excluded }) }), NOT_DM, "dm"),
        throughOwnCampaign("lift an exclusion", (c, t) => ({ params: inCampaign(c, { playerId: t.excluded }) })),
      ],
    },
    "DELETE /api/campaigns/[id]/leave": { scope: "group", probes: [probe("leave", (s) => ({ params: inCampaign(s.a) }), OUTSIDERS, "player")] },
    "GET /api/campaigns/[id]/players": { scope: "group", probes: [probe("the players", (s) => ({ params: inCampaign(s.a) }), OUTSIDERS, "dm")] },
    "DELETE /api/campaigns/[id]/players/[playerId]": {
      scope: "group",
      probes: [
        probe("remove a player", (s) => ({ params: inCampaign(s.a, { playerId: s.a.player }) }), NOT_DM, "dm"),
        throughOwnCampaign("remove a player", (c, t) => ({ params: inCampaign(c, { playerId: t.player }) })),
        probe("remove a player and make a new code", (s) => ({ params: inCampaign(s.a, { playerId: s.a.player }), query: "?newCode=1" }), NOT_DM, "dm"),
        throughOwnCampaign("remove a player and make a new code", (c, t) => ({ params: inCampaign(c, { playerId: t.player }), query: "?newCode=1" })),
      ],
    },
    "GET /api/campaigns/[id]/player-view": {
      scope: "group",
      probes: [
        probe("the player view", (s) => ({ params: inCampaign(s.a) }), OUTSIDERS, "player"),
        probe("the player's page's view", (s) => ({ params: inCampaign(s.a), query: "?view=summary" }), OUTSIDERS, "player"),
      ],
    },
    "GET /api/campaigns/[id]/player-view/sessions/[sessionId]": {
      scope: "group",
      probes: [
        probe("a session as the player sees it", (s) => ({ params: inCampaign(s.a, { sessionId: id(s.a.session) }) }), OUTSIDERS, "player"),
        throughOwnCampaign("a session as the player sees it", (c, t) => ({ params: inCampaign(c, { sessionId: id(t.session) }) })),
      ],
    },
    "GET /api/campaigns/[id]/sessions": { scope: "group", probes: [probe("the sessions with the DM's prep", (s) => ({ params: inCampaign(s.a) }), NOT_DM, "dm")] },
    "POST /api/campaigns/[id]/sessions": {
      scope: "group",
      probes: [probe("a new session", (s) => ({ params: inCampaign(s.a), body: { title: `${s.a.mark} next` } }), NOT_DM, "dm")],
    },
    "POST /api/campaigns/[id]/share": { scope: "group", probes: [probe("a new share code", (s) => ({ params: inCampaign(s.a) }), NOT_DM, "dm")] },
    "PATCH /api/campaigns/[id]/share": {
      scope: "group",
      probes: [
        probe("a new code, members kept", (s) => ({ params: inCampaign(s.a), body: { action: "rotate" } }), NOT_DM, "dm"),
        probe("close the invitations, members kept", (s) => ({ params: inCampaign(s.a), body: { action: "close" } }), NOT_DM, "dm"),
      ],
    },
    "DELETE /api/campaigns/[id]/share": { scope: "group", probes: [probe("revoke the share code", (s) => ({ params: inCampaign(s.a) }), NOT_DM, "dm")] },
    // The group's campaign has an open offer to its player (seedGroup), so the
    // DM gets past the check to "already offered" (409).
    "POST /api/campaigns/[id]/transfer": {
      scope: "group",
      probes: [
        probe("offer the campaign to a member", (s) => ({ params: inCampaign(s.a), body: { userId: s.a.player2 } }), NOT_DM, "dm", 409),
        throughOwnCampaign("offer the campaign to a member", (c, t) => ({ params: inCampaign(c), body: { userId: t.player2 } }), 409),
      ],
    },
    "DELETE /api/campaigns/[id]/transfer": {
      scope: "group",
      probes: [
        probe("withdraw the offer", (s) => ({ params: inCampaign(s.a) }), [...OUTSIDERS, "player2"], "dm"),
        probe("decline the offer", (s) => ({ params: inCampaign(s.a) }), [...OUTSIDERS, "player2"], "player"),
      ],
    },
    "POST /api/campaigns/[id]/transfer/accept": {
      scope: "group",
      probes: [probe("take the campaign over", (s) => ({ params: inCampaign(s.a) }), [...OUTSIDERS, "dm", "player2"], "player")],
    },
    "GET /api/campaigns/[id]/stash": { scope: "group", probes: [probe("the stash", (s) => ({ params: inCampaign(s.a) }), NOT_DM, "dm")] },
    "POST /api/campaigns/[id]/stash": {
      scope: "group",
      probes: [probe("a new entry", (s) => ({ params: inCampaign(s.a), body: { kind: "quest", data: { name: `${s.a.mark} clue`, description: "" } } }), NOT_DM, "dm")],
    },
    "GET /api/campaigns/[id]/stash/[stashId]": {
      scope: "group",
      probes: [
        probe("an entry", (s) => ({ params: stashEntry(s) }), NOT_DM, "dm"),
        throughOwnCampaign("an entry", (c, t) => ({ params: ownStashEntry(c, t) })),
      ],
    },
    "PUT /api/campaigns/[id]/stash/[stashId]": {
      scope: "group",
      probes: [
        probe("edit an entry", (s) => ({ params: stashEntry(s), body: { data: { name: `${s.a.mark} spare key`, description: "bent" } } }), NOT_DM, "dm"),
        throughOwnCampaign("edit an entry", (c, t) => ({ params: ownStashEntry(c, t), body: { data: { name: `${t.mark} spare key`, description: "bent" } } })),
      ],
    },
    "DELETE /api/campaigns/[id]/stash/[stashId]": {
      scope: "group",
      probes: [
        probe("delete an entry", (s) => ({ params: stashEntry(s) }), NOT_DM, "dm"),
        throughOwnCampaign("delete an entry", (c, t) => ({ params: ownStashEntry(c, t) })),
      ],
    },
    "POST /api/campaigns/[id]/stash/[stashId]/give": {
      scope: "group",
      probes: [
        probe("give an entry", (s) => ({ params: stashEntry(s), body: { characterId: s.a.character } }), NOT_DM, "dm"),
        throughOwnCampaign("give to a character", (c, t) => ({ params: ownStashEntry(c, c), body: { characterId: t.character } })),
      ],
    },
    "POST /api/campaigns/[id]/stash/[stashId]/place": {
      scope: "group",
      probes: [
        probe("place an entry", (s) => ({ params: stashEntry(s), body: { sessionId: s.a.session } }), NOT_DM, "dm", 201),
        throughOwnCampaign("place in a session", (c, t) => ({ params: ownStashEntry(c, c), body: { sessionId: t.session } }), 201),
      ],
    },
    "PATCH /api/campaigns/[id]/stash/[stashId]/shop": {
      scope: "group",
      probes: [
        probe("price an item for the custom shop", (s) => ({ params: inCampaign(s.a, { stashId: id(s.a.stashEquipment) }), body: { stock: 2 } }), NOT_DM, "dm"),
        throughOwnCampaign("price an item for the custom shop", (c, t) => ({ params: inCampaign(c, { stashId: id(t.stashEquipment) }), body: { stock: 2 } })),
      ],
    },
    "POST /api/campaigns/join": {
      scope: "own",
      why: "the share code is the invitation; the character must be the caller's own and free",
      request: (s) => ({ body: { shareCode: s.a.shareCode, characterId: s.b.freeCharacter } }),
    },
    "GET /api/campaigns": { scope: "own", why: "the caller's own campaigns and the ones they play in" },
    "POST /api/campaigns": { scope: "own", why: "a new campaign of the caller's", request: () => ({ body: { name: "Mine" } }) },

    // ─── Characters ────────────────────────────────────────────
    "GET /api/characters": { scope: "own", why: "the caller's own characters" },
    "POST /api/characters": {
      scope: "group",
      probes: [probe("a new character in the campaign", (s) => ({ body: { name: `${s.a.mark} twin`, campaignId: s.a.campaign } }), OUTSIDERS, "player2", 201)],
    },
    "POST /api/characters/avatar": { scope: "own", why: "a new portrait file of the caller's; names no resource" },
    "GET /api/characters/[id]": { scope: "group", probes: [probe("the sheet", (s) => ({ params: { id: id(s.a.character) } }), OUTSIDERS, "player")] },
    "PUT /api/characters/[id]": {
      scope: "group",
      probes: [
        probe("edit the sheet", (s) => ({ params: { id: id(s.a.character) }, body: { data: { background: `${s.a.mark} past` } } }), OUTSIDERS, "player"),
        {
          what: "move one's own character into the campaign without being in it",
          request: (s) => ({ params: { id: id(s.b.freeCharacter) }, body: { campaignId: s.a.campaign } }),
          refused: ["otherPlayer"],
          allowed: { as: "otherPlayer", request: (s) => ({ params: { id: id(s.b.freeCharacter) }, body: { data: { background: "mine" } } }) },
        },
      ],
    },
    "DELETE /api/characters/[id]": {
      scope: "group",
      probes: [probe("to the trash", (s) => ({ params: { id: id(s.a.character) } }), [...OUTSIDERS, "dm"], "player")],
    },
    "POST /api/characters/[id]/lock": {
      scope: "group",
      probes: [probe("lock a step", (s) => ({ params: { id: id(s.a.character) }, body: { step: "attributes", locked: true } }), OUTSIDERS, "player")],
    },
    // Only the owner gives, and only to another character of the same
    // campaign: the control gives the letter to the DM's own character there.
    // A recipient in another campaign is the route's 400 giveTargetInvalid
    // (foreignInBody), and its row is neither read nor locked.
    "POST /api/characters/[id]/give": {
      scope: "group",
      probes: [
        probe(
          "give a quest item to another character",
          (s) => ({ params: { id: id(s.a.character) }, body: { toCharacterId: s.a.dmCharacter, item: { kind: "quest", name: `${s.a.mark} letter`, stashId: s.a.stashQuest } } }),
          [...OUTSIDERS, "dm"],
          "player",
        ),
        foreignInBody(
          "give a quest item",
          (o, t) => ({ params: { id: id(o.character) }, body: { toCharacterId: t.dmCharacter, item: { kind: "quest", name: `${o.mark} letter`, stashId: o.stashQuest } } }),
          { status: 400, code: "giveTargetInvalid" },
        ),
      ],
    },
    "POST /api/characters/[id]/race-class": {
      scope: "group",
      probes: [probe("race and class", (s) => ({ params: { id: id(s.a.character) }, body: { race: names.race(), class: names.characterClass() } }), OUTSIDERS, "player")],
    },
    // A rest: the owner and the campaign's DM only.
    "POST /api/characters/[id]/rest": {
      scope: "group",
      probes: [probe("a short rest", (s) => ({ params: { id: id(s.a.character) }, body: { kind: "short" } }), OUTSIDERS, "player")],
    },
    // Drinking a potion: the owner and the campaign's DM only. A potion the
    // game does not list gets that far (409) once the caller may use it.
    "POST /api/characters/[id]/potion": {
      scope: "group",
      probes: [probe("use a potion", (s) => ({ params: { id: id(s.a.character) }, body: { potionId: "no-such-potion" } }), OUTSIDERS, "player", 409)],
    },
    // Stealing: the owner only, not even the campaign's DM.
    "GET /api/characters/[id]/steal": {
      scope: "group",
      probes: [probe("the steal view", (s) => ({ params: { id: id(s.a.character) } }), [...OUTSIDERS, "dm"], "player")],
    },
    "POST /api/characters/[id]/steal": {
      scope: "group",
      probes: [
        probe("mark the tries as read", (s) => ({ params: { id: id(s.a.character) }, body: { action: "seen" } }), [...OUTSIDERS, "dm"], "player"),
        probe("close the dialog", (s) => ({ params: { id: id(s.a.character) }, body: { action: "close" } }), [...OUTSIDERS, "dm"], "player"),
      ],
    },
    // The shop: the owner only. The shop is closed, so the owner gets that far (409).
    "POST /api/characters/[id]/shop": {
      scope: "group",
      probes: [
        probe("a repair", (s) => ({ params: { id: id(s.a.character) }, body: { action: "repair", slots: ["head"], expected: 0 } }), [...OUTSIDERS, "dm"], "player", 409),
        probe("a sale", (s) => ({ params: { id: id(s.a.character) }, body: { action: "sell", rowId: "aaaaaaaaaaaa", quantity: 1, expected: 0 } }), [...OUTSIDERS, "dm"], "player", 409),
      ],
    },
    // The shop's quote: the owner only, as a purchase; the shop is closed, so the owner reads { size: null }.
    "GET /api/characters/[id]/shop": {
      scope: "group",
      probes: [probe("the shop quote", (s) => ({ params: { id: id(s.a.character) } }), [...OUTSIDERS, "dm"], "player")],
    },
    "POST /api/characters/[id]/xp": {
      scope: "group",
      probes: [probe("spend XP", (s) => ({ params: { id: id(s.a.character) }, body: { attributes: { [names.attribute()]: 1 } } }), [...OUTSIDERS, "dm"], "player")],
    },

    // ─── Sessions ──────────────────────────────────────────────
    "GET /api/sessions/[id]": { scope: "group", probes: [probe("the session", (s) => ({ params: { id: id(s.a.session) } }), NOT_DM, "dm")] },
    "PUT /api/sessions/[id]": {
      scope: "group",
      probes: [probe("edit the session", (s) => ({ params: { id: id(s.a.session) }, body: { title: `${s.a.mark} retitled` } }), NOT_DM, "dm")],
    },
    "DELETE /api/sessions/[id]": { scope: "group", probes: [probe("to the trash", (s) => ({ params: { id: id(s.a.session) } }), NOT_DM, "dm")] },
    "POST /api/sessions/[id]/lock": { scope: "group", probes: [probe("lock", (s) => ({ params: { id: id(s.a.session) } }), NOT_DM, "dm")] },
    "DELETE /api/sessions/[id]/lock": { scope: "group", probes: [probe("unlock", (s) => ({ params: { id: id(s.a.session) } }), NOT_DM, "dm")] },
    "POST /api/sessions/[id]/start": { scope: "group", probes: [probe("start", (s) => ({ params: { id: id(s.a.session) } }), NOT_DM, "dm")] },
    "GET /api/sessions/[id]/table": { scope: "group", probes: [probe("the table view", (s) => ({ params: { id: id(s.a.session) } }), NOT_DM, "dm")] },

    // ─── Trash ─────────────────────────────────────────────────
    "GET /api/trash": { scope: "own", why: "the caller's own trash (the wiki's only for an admin)" },
    "POST /api/trash/campaigns/[id]": { scope: "group", probes: [probe("restore", (s) => ({ params: { id: id(s.a.trashedCampaign) } }), NOT_DM, "dm")] },
    "DELETE /api/trash/campaigns/[id]": { scope: "group", probes: [probe("delete for good", (s) => ({ params: { id: id(s.a.trashedCampaign) } }), NOT_DM, "dm", 204)] },
    "POST /api/trash/characters/[id]": {
      scope: "group",
      probes: [probe("restore", (s) => ({ params: { id: id(s.a.trashedCharacter) } }), [...OUTSIDERS, "dm"], "player")],
    },
    "DELETE /api/trash/characters/[id]": {
      scope: "group",
      probes: [probe("delete for good", (s) => ({ params: { id: id(s.a.trashedCharacter) } }), [...OUTSIDERS, "dm"], "player", 204)],
    },
    "POST /api/trash/sessions/[id]": { scope: "group", probes: [probe("restore", (s) => ({ params: { id: id(s.a.trashedSession) } }), NOT_DM, "dm")] },
    "DELETE /api/trash/sessions/[id]": { scope: "group", probes: [probe("delete for good", (s) => ({ params: { id: id(s.a.trashedSession) } }), NOT_DM, "dm", 204)] },
    "POST /api/trash/wiki-books/[id]": { scope: "admin", probes: [probe("restore", (s) => ({ params: { id: id(s.trashedBook) } }), OUTSIDERS, "admin")] },
    "DELETE /api/trash/wiki-books/[id]": { scope: "admin", probes: [probe("delete for good", (s) => ({ params: { id: id(s.trashedBook) } }), OUTSIDERS, "admin", 204)] },
    "POST /api/trash/wiki-chapters/[id]": { scope: "admin", probes: [probe("restore", (s) => ({ params: { id: id(s.trashedChapter) } }), OUTSIDERS, "admin")] },
    "DELETE /api/trash/wiki-chapters/[id]": { scope: "admin", probes: [probe("delete for good", (s) => ({ params: { id: id(s.trashedChapter) } }), OUTSIDERS, "admin", 204)] },
    "POST /api/trash/wiki-pages/[id]": { scope: "admin", probes: [probe("restore", (s) => ({ params: { id: id(s.trashedPage) } }), OUTSIDERS, "admin")] },
    "DELETE /api/trash/wiki-pages/[id]": { scope: "admin", probes: [probe("delete for good", (s) => ({ params: { id: id(s.trashedPage) } }), OUTSIDERS, "admin", 204)] },

    // ─── The wiki's editing (admin) ────────────────────────────
    "POST /api/wiki/admin/books": { scope: "admin", probes: [probe("a new book", () => ({ body: { title: "New", slug: "new-book" } }), OUTSIDERS, "admin", 201)] },
    "GET /api/wiki/admin/books/[id]": { scope: "admin", probes: [probe("a book", (s) => ({ params: { id: id(s.book) } }), OUTSIDERS, "admin")] },
    "PATCH /api/wiki/admin/books/[id]": { scope: "admin", probes: [probe("edit a book", (s) => ({ params: { id: id(s.book) }, body: { title: "Lore, revised" } }), OUTSIDERS, "admin")] },
    "DELETE /api/wiki/admin/books/[id]": { scope: "admin", probes: [probe("a book to the trash", (s) => ({ params: { id: id(s.book) } }), OUTSIDERS, "admin", 204)] },
    "GET /api/wiki/admin/chapters": { scope: "admin", probes: [probe("a book's chapters", (s) => ({ query: `?bookId=${s.book}` }), OUTSIDERS, "admin")] },
    "POST /api/wiki/admin/chapters": {
      scope: "admin",
      probes: [probe("a new chapter", (s) => ({ body: { bookId: s.book, title: "New", slug: "new-chapter" } }), OUTSIDERS, "admin", 201)],
    },
    "GET /api/wiki/admin/chapters/[id]": { scope: "admin", probes: [probe("a chapter", (s) => ({ params: { id: id(s.chapter) } }), OUTSIDERS, "admin")] },
    "PATCH /api/wiki/admin/chapters/[id]": { scope: "admin", probes: [probe("edit a chapter", (s) => ({ params: { id: id(s.chapter) }, body: { title: "Beginnings, revised" } }), OUTSIDERS, "admin")] },
    "DELETE /api/wiki/admin/chapters/[id]": { scope: "admin", probes: [probe("a chapter to the trash", (s) => ({ params: { id: id(s.chapter) } }), OUTSIDERS, "admin", 204)] },
    "POST /api/wiki/admin/import": {
      scope: "admin",
      probes: [probe("import pages", (s) => ({ body: { bookId: s.book, pages: [{ title: "Imported", slug: "imported" }] } }), OUTSIDERS, "admin", 201)],
    },
    "GET /api/wiki/admin/pages": { scope: "admin", probes: [probe("a book's pages", (s) => ({ query: `?bookId=${s.book}` }), OUTSIDERS, "admin")] },
    "POST /api/wiki/admin/pages": {
      scope: "admin",
      probes: [probe("a new page", (s) => ({ body: { bookId: s.book, title: "New", slug: "new-page" } }), OUTSIDERS, "admin", 201)],
    },
    "GET /api/wiki/admin/pages/[id]": { scope: "admin", probes: [probe("a page", (s) => ({ params: { id: id(s.page) } }), OUTSIDERS, "admin")] },
    "PATCH /api/wiki/admin/pages/[id]": { scope: "admin", probes: [probe("edit a page", (s) => ({ params: { id: id(s.page) }, body: { title: "First steps, revised" } }), OUTSIDERS, "admin")] },
    "DELETE /api/wiki/admin/pages/[id]": { scope: "admin", probes: [probe("a page to the trash", (s) => ({ params: { id: id(s.page) } }), OUTSIDERS, "admin", 204)] },
    // The admin gets past the check to a request that is no image (400): no file is written.
    "POST /api/wiki/admin/upload": { scope: "admin", probes: [probe("an upload", () => ({}), OUTSIDERS, "admin", 400)] },

    // ─── Rules, settings and texts (admin) ─────────────────────
    "GET /api/system-admin/[kind]": { scope: "admin", probes: [probe("a kind", () => ({ params: { kind: "races" } }), OUTSIDERS, "admin")] },
    // The admin gets past the check to data the kind's schema refuses (400): the rules stay.
    "PUT /api/system-admin/[kind]": { scope: "admin", probes: [probe("write a kind", () => ({ params: { kind: "races" }, body: { data: {} } }), OUTSIDERS, "admin", 400)] },
    "GET /api/system-admin/[kind]/history": { scope: "admin", probes: [probe("a kind's earlier versions", () => ({ params: { kind: "races" } }), OUTSIDERS, "admin")] },
    // The admin gets past the check to a request that names no version (400): the rules stay.
    "POST /api/system-admin/[kind]/restore": { scope: "admin", probes: [probe("restore a version", () => ({ params: { kind: "races" }, body: {} }), OUTSIDERS, "admin", 400)] },
    "GET /api/system-admin/sources": { scope: "admin", probes: [probe("where each kind comes from", () => ({}), OUTSIDERS, "admin")] },
    "GET /api/app-settings": { scope: "admin", probes: [probe("the settings", () => ({}), OUTSIDERS, "admin")] },
    "GET /api/app-settings/book-downloads": { scope: "admin", probes: [probe("the settings", () => ({}), OUTSIDERS, "admin")] },
    "PUT /api/app-settings": { scope: "admin", probes: [probe("write the settings", () => ({ body: { analyticsId: null } }), OUTSIDERS, "admin")] },
    "GET /api/ui-text": { scope: "admin", probes: [probe("the texts", () => ({}), OUTSIDERS, "admin")] },
    "PUT /api/ui-text": { scope: "admin", probes: [probe("write the texts", () => ({ body: { sv: {} } }), OUTSIDERS, "admin")] },

    // ─── Ready campaigns ────────────────────────────────
    // Färdiga kampanjer: the published catalog is the same for every
    // signed-in user, and an import is a new campaign of the caller's own; a
    // draft is not found for anyone (ready-campaigns.db.test.ts).
    "GET /api/ready-campaigns": { scope: "global", why: "the published ready campaigns, the same for every signed-in user" },
    "GET /api/ready-campaigns/[id]": {
      scope: "global",
      why: "a published ready campaign, the same for every signed-in user; the id names no group's campaign",
      request: (s) => ({ params: { id: id(s.readyPublished) } }),
    },
    "POST /api/ready-campaigns/[id]/import": {
      scope: "global",
      why: "a copy of a published ready campaign as a new campaign of the caller's own",
      request: (s) => ({ params: { id: id(s.readyPublished) } }),
    },
    // Publicerade kampanjer: the admin's own catalog.
    "GET /api/published-campaigns": { scope: "admin", probes: [probe("the catalog", () => ({}), OUTSIDERS, "admin")] },
    "POST /api/published-campaigns": {
      scope: "admin",
      probes: [probe("move a campaign into the catalog", (s) => ({ body: { campaignId: s.adminCampaign, lang: "en" } }), OUTSIDERS, "admin", 201)],
    },
    "PATCH /api/published-campaigns/[id]": {
      scope: "admin",
      probes: [probe("publish a draft", (s) => ({ params: { id: id(s.readyDraft) }, body: { status: "published" } }), OUTSIDERS, "admin")],
    },

    // ─── The caller's own account ──────────────────────────────
    "POST /api/account/delete": { scope: "own", why: "anonymizes the caller's own account" },
    "GET /api/account/display-name": { scope: "own", why: "the caller's own display name" },
    "PUT /api/account/display-name": { scope: "own", why: "the caller's own display name", request: () => ({ body: { displayName: "Outsider" } }) },
    "GET /api/account/login-history": { scope: "own", why: "the caller's own sign-ins" },
    "GET /api/account/password": { scope: "own", why: "whether the caller's own account has a password" },
    "PUT /api/account/password": { scope: "own", why: "the caller's own password", request: () => ({ body: { current: "a", next: "b" } }) },
    "GET /api/account/preferences": { scope: "own", why: "the caller's own preferences" },
    "PATCH /api/account/preferences": { scope: "own", why: "the caller's own preferences", request: () => ({ body: { locale: "en" } }) },

    // ─── Game data for the signed-in ───────────────────────────
    "GET /api/creatures": { scope: "global", why: "the bestiary of the active system, the same for everyone" },
    "GET /api/creatures/[slug]/enemy": {
      scope: "global",
      why: "an enemy template made from the bestiary; the slug names a creature of the rules, not a group's",
      request: () => ({ params: { slug: "no-such-creature" } }),
    },
  };
}

type Handler = (req: NextRequest, ctx: { params: Promise<Record<string, string | string[]>> }) => Promise<Response>;

function isHandler(value: unknown): value is Handler {
  return typeof value === "function";
}

/** The path a request with these segment values has. */
function pathOf(route: ApiRoute, params: Record<string, string | string[]>): string {
  return route.route.replace(/\[(?:\.\.\.)?([^\]]+)\]/g, (_whole, name: string) => {
    const value = params[name];
    if (value === undefined) throw new Error(`${route.key}: no value for [${name}]`);
    return Array.isArray(value) ? value.join("/") : value;
  });
}

const TABLES = [
  "users",
  "campaigns",
  "campaign_players",
  "campaign_bans",
  "campaign_transfers",
  "characters",
  "game_sessions",
  "campaign_items",
  "wiki_books",
  "wiki_chapters",
  "wiki_pages",
  "wiki_page_aliases",
  "system_data",
  "app_settings",
  "ui_text",
  "chat_conversations",
  "chat_messages",
  "chat_reads",
  "chat_blocks",
] as const;
type Table = (typeof TABLES)[number];
type Snapshot = Record<string, string[]>;

/** The differences between two snapshots, one line per row that went or came. */
function changes(before: Snapshot, after: Snapshot): string[] {
  return TABLES.flatMap((table) => {
    const was = new Set(before[table]);
    const now = new Set(after[table]);
    return [
      ...[...was].filter((row) => !now.has(row)).map((row) => `${table} - ${row}`),
      ...[...now].filter((row) => !was.has(row)).map((row) => `${table} + ${row}`),
    ];
  });
}

describe.skipIf(!url)("isolation between groups (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const schema = await import("@/lib/db/schema");
  const { SessionDataSchema } = await import("@/lib/schemas/session");
  const { activateLiveSystem } = await import("@/systems/load");
  const { ATTRIBUTE_NAMES } = await import("@/lib/domain/attributes");
  const { RACE_NAMES } = await import("@/lib/domain/races");
  const { CHOOSABLE_CLASS_NAMES } = await import("@/lib/domain/classes");

  const first = (list: readonly string[], what: string): string => {
    const name = list[0];
    if (!name) throw new Error(`the active system has no ${what}`);
    return name;
  };
  const MATRIX = buildMatrix({
    attribute: () => first(ATTRIBUTE_NAMES, "attributes"),
    race: () => first(RACE_NAMES, "races"),
    characterClass: () => first(CHOOSABLE_CLASS_NAMES, "classes"),
  });
  const routes = apiRoutes();
  const byKey = new Map(routes.map((r) => [r.key, r]));

  const handlers = new Map<string, Handler>();
  async function handlerOf(route: ApiRoute): Promise<Handler> {
    const known = handlers.get(route.key);
    if (known) return known;
    const mod: Record<string, unknown> = await import(/* @vite-ignore */ route.file);
    const handler = mod[route.method];
    if (!isHandler(handler)) throw new Error(`${route.key}: ${route.method} is not a function`);
    handlers.set(route.key, handler);
    return handler;
  }

  function userOf(actor: Actor, s: Seed): string {
    switch (actor) {
      case "stranger": return s.stranger;
      case "otherDm": return s.b.dm;
      case "otherPlayer": return s.b.player;
      case "dm": return s.a.dm;
      case "player": return s.a.player;
      case "player2": return s.a.player2;
      case "admin": return s.admin;
    }
  }

  async function call(route: ApiRoute, actor: Actor, req: Req, s: Seed): Promise<{ status: number; text: string }> {
    const handler = await handlerOf(route);
    const params = req.params ?? {};
    const abort = new AbortController();
    const request = new NextRequest(`http://localhost${pathOf(route, params)}${req.query ?? ""}`, {
      method: route.method,
      signal: abort.signal,
      ...(req.body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(req.body) }),
    });
    who.user = { id: userOf(actor, s), isAdmin: actor === "admin" };
    try {
      const res = await handler(request, { params: Promise.resolve(params) });
      // A live stream never ends by itself: its status is the answer.
      if (res.headers.get("content-type")?.startsWith("text/event-stream")) {
        await res.body?.cancel();
        return { status: res.status, text: "" };
      }
      return { status: res.status, text: await res.text() };
    } finally {
      who.user = null;
      abort.abort();
    }
  }

  // ─── The two groups ──────────────────────────────────────────

  async function seedGroup(tag: string): Promise<Group> {
    const mark = `Secret-${tag}`;
    const people = await db
      .insert(schema.users)
      .values([{ name: `${mark} DM` }, { name: `${mark} player` }, { name: `${mark} newcomer` }, { name: `${mark} excluded` }])
      .returning({ id: schema.users.id });
    const [dm, player, player2, excluded] = people.map((p) => p.id);
    const shareCode = `SHARE${tag}01`;
    const [{ id: campaign }, { id: trashedCampaign }] = await db
      .insert(schema.campaigns)
      .values([
        { userId: dm, name: `${mark} campaign`, description: `${mark} plot`, shareCode },
        { userId: dm, name: `${mark} old campaign`, deletedAt: new Date() },
      ])
      .returning({ id: schema.campaigns.id });
    await db.insert(schema.campaignPlayers).values([{ campaignId: campaign, userId: player }, { campaignId: campaign, userId: player2 }]);
    await db.insert(schema.campaignBans).values({ campaignId: campaign, userId: excluded });
    // An open offer to hand the campaign over to the player.
    await db.insert(schema.campaignTransfers).values({ campaignId: campaign, userId: player });
    const [{ id: stashQuest }, { id: stashEquipment }, { id: stashFree }] = await db
      .insert(schema.campaignItems)
      .values([
        { campaignId: campaign, kind: "quest", data: { name: `${mark} letter`, description: "" } },
        { campaignId: campaign, kind: "equipment", data: { name: `${mark} blade`, type: "weapon", hp: 5, maxHp: 10 } },
        { campaignId: campaign, kind: "quest", data: { name: `${mark} spare key`, description: "" } },
      ])
      .returning({ id: schema.campaignItems.id });
    const held = {
      hp: 10,
      maxHp: 10,
      voidCorruption: 1,
      questItems: [{ name: `${mark} letter`, description: "", stashId: stashQuest }],
      dmEquipment: [{ name: `${mark} blade`, type: "weapon", hp: 5, maxHp: 10, stashId: stashEquipment }],
    };
    const [{ id: character }, { id: dmCharacter }, { id: freeCharacter }, { id: trashedCharacter }] = await db
      .insert(schema.characters)
      .values([
        { userId: player, campaignId: campaign, name: `${mark} hero`, xp: 100, data: held },
        { userId: dm, campaignId: campaign, name: `${mark} guide`, data: {} },
        { userId: player, campaignId: null, name: `${mark} wanderer`, data: {} },
        { userId: player, campaignId: null, name: `${mark} fallen`, data: {}, deletedAt: new Date() },
      ])
      .returning({ id: schema.characters.id });
    const data = SessionDataSchema.parse({});
    const [{ id: session }, { id: trashedSession }] = await db
      .insert(schema.gameSessions)
      .values([
        { campaignId: campaign, userId: dm, sessionNumber: 1, title: `${mark} prep`, data },
        { campaignId: campaign, userId: dm, sessionNumber: 2, title: `${mark} scrapped`, data, deletedAt: new Date() },
      ])
      .returning({ id: schema.gameSessions.id });
    // The chat: the player writes to the group and to player2.
    const [low, high] = [player, player2].sort();
    const [{ id: groupChat }, { id: directChat }] = await db
      .insert(schema.chatConversations)
      .values([
        { campaignId: campaign, kind: "group" },
        { campaignId: campaign, kind: "direct", userLow: low, userHigh: high },
      ])
      .returning({ id: schema.chatConversations.id });
    const [{ id: chatGroupMessage }, { id: chatDirectMessage }] = await db
      .insert(schema.chatMessages)
      .values([
        { conversationId: groupChat, senderId: player, body: `${mark} to all`, clientId: randomUUID() },
        { conversationId: directChat, senderId: player, body: `${mark} only you`, clientId: randomUUID() },
      ])
      .returning({ id: schema.chatMessages.id });
    return {
      mark, dm, player, player2, excluded, campaign, trashedCampaign, shareCode,
      character, dmCharacter, freeCharacter, trashedCharacter, session, trashedSession, stashQuest, stashEquipment, stashFree,
      chatGroupMessage, chatDirectMessage,
    };
  }

  async function reset(): Promise<void> {
    await db.execute(sql`
      TRUNCATE users, accounts, auth_sessions, login_history, frontend_errors, campaigns, campaign_players, campaign_bans,
        campaign_transfers, characters, campaign_items, game_sessions, wiki_books, wiki_chapters, wiki_pages, wiki_page_aliases,
        system_data, app_settings, ui_text RESTART IDENTITY CASCADE
    `);
  }

  async function seedAll(): Promise<Seed> {
    await reset();
    const a = await seedGroup("A");
    const b = await seedGroup("B");
    const [{ id: stranger }, { id: admin }] = await db
      .insert(schema.users)
      .values([{ name: "Stranger" }, { name: "Admin", isAdmin: true }])
      .returning({ id: schema.users.id });
    const [{ id: book }, { id: trashedBook }] = await db
      .insert(schema.wikiBooks)
      .values([{ slug: "lore", title: "Lore" }, { slug: "old-lore", title: "Old lore", deletedAt: new Date() }])
      .returning({ id: schema.wikiBooks.id });
    const [{ id: chapter }, { id: trashedChapter }] = await db
      .insert(schema.wikiChapters)
      .values([{ bookId: book, slug: "beginnings", title: "Beginnings" }, { bookId: book, slug: "cut", title: "Cut", deletedAt: new Date() }])
      .returning({ id: schema.wikiChapters.id });
    const [{ id: page }, { id: trashedPage }] = await db
      .insert(schema.wikiPages)
      .values([
        { bookId: book, chapterId: chapter, slug: "first-steps", title: "First steps", content: "<p>Hello</p>" },
        { bookId: book, slug: "draft", title: "Draft", content: "<p>Old</p>", deletedAt: new Date() },
      ])
      .returning({ id: schema.wikiPages.id });
    const [{ id: adminCampaign }, { id: readyDraft }, { id: readyPublished }] = await db
      .insert(schema.campaigns)
      .values([
        { userId: admin, name: "Admin prep" },
        { userId: admin, name: "Ready draft", catalogStatus: "draft", catalogLang: "sv" },
        { userId: admin, name: "Ready to run", description: "A published one", catalogStatus: "published", catalogLang: "en" },
      ])
      .returning({ id: schema.campaigns.id });
    await db.insert(schema.gameSessions).values({ campaignId: readyPublished, userId: admin, sessionNumber: 1, title: "Opening", data: SessionDataSchema.parse({}) });
    return { a, b, stranger, admin, book, chapter, page, trashedBook, trashedChapter, trashedPage, adminCampaign, readyDraft, readyPublished };
  }

  /** Each table's rows as text; with `only`, the rows of that group and the shared ones (wiki, rules, settings). */
  async function snapshot(only?: Group): Promise<Snapshot> {
    const list = (values: (string | number)[]): SQL => sql.join(values.map((v) => sql`${v}`), sql`, `);
    const filter = (table: Table): SQL => {
      if (!only) return sql``;
      const people = list([only.dm, only.player, only.player2, only.excluded]);
      const owned = list([only.campaign, only.trashedCampaign]);
      switch (table) {
        case "users": return sql`WHERE x.id IN (${people})`;
        case "campaigns": return sql`WHERE x.id IN (${owned}) OR x.user_id IN (${people})`;
        case "campaign_players":
        case "campaign_bans":
        case "campaign_transfers":
        case "characters": return sql`WHERE x.campaign_id IN (${owned}) OR x.user_id IN (${people})`;
        case "game_sessions":
        case "campaign_items":
        case "chat_conversations": return sql`WHERE x.campaign_id IN (${owned})`;
        case "chat_messages":
        case "chat_reads": return sql`WHERE x.conversation_id IN (SELECT c.id FROM chat_conversations c WHERE c.campaign_id IN (${owned}))`;
        case "chat_blocks": return sql`WHERE x.blocker_id IN (${people}) OR x.blocked_id IN (${people})`;
        default: return sql``;
      }
    };
    const parts = TABLES.map((table) => sql`${table}::text, (SELECT coalesce(jsonb_agg(to_jsonb(x)::text ORDER BY to_jsonb(x)::text), '[]'::jsonb) FROM ${sql.raw(table)} x ${filter(table)})`);
    const [row] = await db.execute<{ snap: Snapshot }>(sql`SELECT jsonb_build_object(${sql.join(parts, sql`, `)}) AS snap`);
    return row.snap;
  }

  let release: () => Promise<void> = async () => {};
  let seed: Seed;
  let dirty = true;
  const fresh = async (): Promise<Seed> => {
    if (dirty) {
      seed = await seedAll();
      dirty = false;
    }
    return seed;
  };

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
    await reset();
    await activateLiveSystem();
  }, 600_000);

  afterAll(async () => {
    await reset();
    await release();
  });

  // ─── The matrix itself ───────────────────────────────────────

  it("has an entry for every route and method, and only for those", () => {
    const missing = routes.filter((r) => !Object.hasOwn(PUBLIC_ROUTES, r.key) && !Object.hasOwn(MATRIX, r.key)).map((r) => r.key);
    expect(missing).toEqual([]);
    expect(Object.keys(MATRIX).filter((key) => !byKey.has(key))).toEqual([]);
    expect(Object.keys(MATRIX).filter((key) => Object.hasOwn(PUBLIC_ROUTES, key))).toEqual([]);
  });

  it("checks every route that names a group's resource in its path", () => {
    // A route with a [segment] is "own" only by mistake: it names something
    // that may be someone else's. The bestiary's slug is the one "global" case.
    const wrong = Object.entries(MATRIX)
      .filter(([key, entry]) => key.includes("[") && entry.scope === "own")
      .map(([key]) => key);
    expect(wrong).toEqual([]);
    const empty = Object.entries(MATRIX)
      .filter(([, entry]) => !isOpen(entry) && entry.probes.every((p) => p.refused.length === 0))
      .map(([key]) => key);
    expect(empty).toEqual([]);
  });

  // ─── The probes ──────────────────────────────────────────────

  const probes = Object.entries(MATRIX).flatMap(([key, entry]): [string, string, Probe][] =>
    isOpen(entry) ? [] : entry.probes.map((p): [string, string, Probe] => [`${key}: ${p.what}`, key, p]),
  );

  it.each(probes)("%s", async (_name, key, p) => {
    const route = byKey.get(key);
    if (!route) throw new Error(`no route ${key}`);
    const s = await fresh();
    const before = await snapshot();
    const answers: { as: Actor; status: number; leaks: boolean; code?: string }[] = [];
    try {
      for (const actor of p.refused) {
        const res = await call(route, actor, p.request(s), s);
        answers.push({ as: actor, status: res.status, leaks: res.text.includes(s.a.mark), code: codeOf(res.text) });
      }
    } finally {
      dirty = changes(before, await snapshot()).length > 0;
    }
    const refusedRight = (a: { status: number; code?: string }): boolean =>
      p.refusedAs ? a.status === p.refusedAs.status && a.code === p.refusedAs.code : REFUSED.includes(a.status);
    expect(answers.filter((a) => !refusedRight(a) || a.leaks)).toEqual([]);
    if (!isAdminRoute(route)) expect(answers.filter((a) => a.code === undefined)).toEqual([]);
    expect(changes(before, await snapshot())).toEqual([]);

    // The control, last: it may change rows, and the next probe gets a fresh seed then.
    const control = await call(route, p.allowed.as, (p.allowed.request ?? p.request)(s), s);
    dirty = changes(before, await snapshot()).length > 0;
    const passed = p.allowed.status === undefined ? control.status >= 200 && control.status < 300 : control.status === p.allowed.status;
    expect(passed, `${p.allowed.as} got ${control.status}: ${control.text.slice(0, 300)}`).toBe(true);
  }, 60_000);

  const open = Object.entries(MATRIX).flatMap(([key, entry]): [string, string, Open][] =>
    isOpen(entry) ? [[`${key} (${entry.scope}: ${entry.why})`, key, entry]] : [],
  );

  it.each(open)("%s keeps group A out of it", async (_name, key, entry) => {
    const route = byKey.get(key);
    if (!route) throw new Error(`no route ${key}`);
    const s = await fresh();
    const before = await snapshot(s.a);
    const answers: { as: Actor; status: number; leaks: boolean }[] = [];
    try {
      for (const actor of OUTSIDERS) {
        const res = await call(route, actor, entry.request?.(s) ?? {}, s);
        answers.push({ as: actor, status: res.status, leaks: res.text.includes(s.a.mark) });
      }
    } finally {
      // The callers' own rows may have changed.
      dirty = true;
    }
    expect(answers.filter((a) => a.status >= 500 || a.leaks)).toEqual([]);
    expect(changes(before, await snapshot(s.a))).toEqual([]);
  }, 60_000);
});
