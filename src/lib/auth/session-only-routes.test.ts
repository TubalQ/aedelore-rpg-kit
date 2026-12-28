import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// The proxy refuses a bearer token on these routes, and the
// routes themselves also take only the browser session, so they hold even if
// a request reached them past the proxy.

const who = vi.hoisted(() => ({
  session: null as { user: { id: string; isAdmin: boolean } } | null,
  bearer: null as { user: { id: string; isAdmin: false } } | null,
}));
vi.mock("@/lib/auth/api-auth", () => ({
  sessionAuth: async () => who.session,
  apiAuth: async () => who.session ?? who.bearer,
}));
const db = vi.hoisted(() => ({
  getLoginHistory: vi.fn(async () => [{ ip: "203.0.113.5" }]),
  permanentDeleteCampaign: vi.fn(async () => true),
  softDeleteCampaign: vi.fn(async () => true),
  permanentDeleteCharacter: vi.fn(async () => true),
  permanentDeleteSession: vi.fn(async () => true),
  // The campaign chat: the people at the table, never their AI.
  readChatSummary: vi.fn(async () => ({ me: "u1", isDm: false, paused: false, people: [], threads: [], blocked: [] })),
  readChatPage: vi.fn(async () => ({ messages: [], more: false, senders: [] })),
  sendChatMessage: vi.fn(async () => ({ messages: [{ id: 1, with: "group" }] })),
  removeChatMessage: vi.fn(async () => true),
  markChatRead: vi.fn(async () => undefined),
  blockChatUser: vi.fn(async () => undefined),
  unblockChatUser: vi.fn(async () => undefined),
  setChatPaused: vi.fn(async () => ({ me: "u1", isDm: true, paused: true, people: [], threads: [], blocked: [] })),
}));
// The routes also import modules that reach the database at call time (the
// restore limits): the client is never connected here.
vi.mock("@/lib/db/client", () => ({ db: {} }));
vi.mock("@/lib/db/queries/users", () => ({ getLoginHistory: db.getLoginHistory }));
vi.mock("@/lib/db/queries/campaigns", () => ({
  permanentDeleteCampaign: db.permanentDeleteCampaign,
  restoreCampaign: vi.fn(),
  softDeleteCampaign: db.softDeleteCampaign,
  getCampaignById: vi.fn(),
  updateCampaign: vi.fn(),
}));
vi.mock("@/lib/db/queries/characters", () => ({ permanentDeleteCharacter: db.permanentDeleteCharacter, restoreCharacter: vi.fn() }));
vi.mock("@/lib/db/queries/chat", () => ({
  readChatSummary: db.readChatSummary,
  readChatPage: db.readChatPage,
  sendChatMessage: db.sendChatMessage,
  removeChatMessage: db.removeChatMessage,
  markChatRead: db.markChatRead,
  blockChatUser: db.blockChatUser,
  unblockChatUser: db.unblockChatUser,
  setChatPaused: db.setChatPaused,
}));
vi.mock("@/lib/db/queries/sessions", () => ({ permanentDeleteSession: db.permanentDeleteSession, restoreSession: vi.fn() }));

const loginHistory = await import("@/app/api/account/login-history/route");
const trashCampaign = await import("@/app/api/trash/campaigns/[id]/route");
const trashCharacter = await import("@/app/api/trash/characters/[id]/route");
const trashSession = await import("@/app/api/trash/sessions/[id]/route");
const campaign = await import("@/app/api/campaigns/[id]/route");
const chatSummary = await import("@/app/api/campaigns/[id]/chat/route");
const chatMessages = await import("@/app/api/campaigns/[id]/chat/messages/route");
const chatMessage = await import("@/app/api/campaigns/[id]/chat/messages/[messageId]/route");
const chatRead = await import("@/app/api/campaigns/[id]/chat/read/route");
const chatBlocks = await import("@/app/api/campaigns/[id]/chat/blocks/route");
const chatBlock = await import("@/app/api/campaigns/[id]/chat/blocks/[userId]/route");

const ctx = { params: Promise.resolve({ id: "7" }) };
const req = (method: string): NextRequest => new NextRequest("http://localhost/api/x/7", { method });
const OTHER = "4f7d2a90-1c3e-4b6a-8d5f-0e9b7c6a5d43";
const withBody = (method: string, body: unknown, query = ""): NextRequest =>
  new NextRequest(`http://localhost/api/x/7${query}`, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const chatCtx = { params: Promise.resolve({ id: "7", messageId: "5", userId: OTHER }) };

const calls: Array<[string, () => Promise<Response>]> = [
  ["GET /api/account/login-history", () => loginHistory.GET(req("GET"), undefined)],
  ["DELETE /api/trash/campaigns/7", () => trashCampaign.DELETE(req("DELETE"), ctx)],
  ["DELETE /api/trash/characters/7", () => trashCharacter.DELETE(req("DELETE"), ctx)],
  ["DELETE /api/trash/sessions/7", () => trashSession.DELETE(req("DELETE"), ctx)],
  ["DELETE /api/campaigns/7", () => campaign.DELETE(req("DELETE"), ctx)],
  ["GET /api/campaigns/7/chat", () => chatSummary.GET(req("GET"), ctx)],
  ["PATCH /api/campaigns/7/chat", () => chatSummary.PATCH(withBody("PATCH", { paused: true }), ctx)],
  ["GET /api/campaigns/7/chat/messages", () => chatMessages.GET(new NextRequest("http://localhost/api/x/7?with=group"), ctx)],
  [
    "POST /api/campaigns/7/chat/messages",
    () => chatMessages.POST(withBody("POST", { to: "group", body: "hi", clientId: "8a1f0c2e-3b4d-4e5f-9a6b-7c8d9e0f1a2b" }), ctx),
  ],
  ["DELETE /api/campaigns/7/chat/messages/5", () => chatMessage.DELETE(req("DELETE"), chatCtx)],
  ["POST /api/campaigns/7/chat/read", () => chatRead.POST(withBody("POST", { with: "group", lastId: 5 }), ctx)],
  ["POST /api/campaigns/7/chat/blocks", () => chatBlocks.POST(withBody("POST", { userId: OTHER }), ctx)],
  ["DELETE /api/campaigns/7/chat/blocks/<id>", () => chatBlock.DELETE(req("DELETE"), chatCtx)],
];

beforeEach(() => {
  who.session = null;
  who.bearer = null;
  for (const fn of Object.values(db)) fn.mockClear();
});

describe("routes for the browser session only", () => {
  it.each(calls)("%s refuses a bearer token and touches nothing", async (_name, call) => {
    who.bearer = { user: { id: "u1", isAdmin: false } };
    expect((await call()).status).toBe(401);
    for (const fn of Object.values(db)) expect(fn).not.toHaveBeenCalled();
  });

  it.each(calls)("%s works for the browser session", async (_name, call) => {
    who.session = { user: { id: "u1", isAdmin: false } };
    expect((await call()).status).toBeLessThan(300);
  });
});
