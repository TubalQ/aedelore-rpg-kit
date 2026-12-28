import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";

// The campaign chat against a real database: who may read and write
// what (the DM never reaches the players' own conversations), sending
// (members only, no duplicates, the length check, unread counts, removal, the
// daily cap, the DM's whisper, blocks), the trigger's signal on its own
// channel, which never moves the live stream's table versions, and what
// account deletion and the trash purge do. Skipped unless TEST_DATABASE_URL
// is set.

const url = process.env.TEST_DATABASE_URL;
const DAY = 24 * 60 * 60 * 1000;

describe.skipIf(!url)("the campaign chat (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql, eq, and } = await import("drizzle-orm");
  const { users, campaigns, campaignPlayers, characters, chatMessages, chatReads, chatBlocks } = await import("@/lib/db/schema");
  const chat = await import("./chat");
  const { readCampaignLiveState } = await import("./campaign-live");
  const { purgeTrash } = await import("./trash-purge");
  const { anonymizeUser } = await import("./users");
  const { CHAT_DAILY_MAX, CHAT_GROUP, CHAT_MESSAGE_MAX } = await import("@/lib/schemas/chat");
  const postgres = (await import("postgres")).default;

  let release: () => Promise<void> = async () => {};
  let dm: string;
  let p1: string;
  let p2: string;
  let late: string;
  let stranger: string;
  let otherDm: string;
  let a: number;
  let b: number;

  const reset = () =>
    db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions, app_settings, chat_conversations RESTART IDENTITY CASCADE`);

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
  }, 600_000);

  beforeEach(async () => {
    await reset();
    [{ id: dm }, { id: p1 }, { id: p2 }, { id: late }, { id: stranger }, { id: otherDm }] = await db
      .insert(users)
      .values([
        { name: "Dana Real", displayName: "gm" },
        { name: "Pia Real", displayName: "pia" },
        { name: "Per Real" },
        { name: "Lo Real", displayName: "lo" },
        { name: "S" },
        { name: "O" },
      ])
      .returning({ id: users.id });
    [{ id: a }, { id: b }] = await db
      .insert(campaigns)
      .values([{ userId: dm, name: "A" }, { userId: otherDm, name: "B" }])
      .returning({ id: campaigns.id });
    await db.insert(campaignPlayers).values([{ campaignId: a, userId: p1 }, { campaignId: a, userId: p2 }, { campaignId: b, userId: p1 }]);
    await db.insert(characters).values([{ userId: p1, campaignId: a, name: "Aria", data: {} }]);
  });

  afterAll(async () => {
    await reset();
    await release();
  });

  const send = (who: string, to: string[] | typeof CHAT_GROUP, body = "hello", campaignId = a, clientId = randomUUID()) =>
    chat.sendChatMessage(campaignId, who, { to, body, clientId });
  const page = (who: string, withWho: string, campaignId = a) => chat.readChatPage(campaignId, who, withWho);
  const refused = (status: number, code: string) => ({ status, code });
  const unread = async (who: string, withWho: string): Promise<number | undefined> =>
    (await chat.readChatSummary(a, who))?.threads.find((t) => t.with === withWho)?.unread;

  describe("privacy", () => {
    it("never lets the DM read two players' conversation, by the list, by the page or by an id", async () => {
      const [{ id }] = (await send(p1, [p2], "work with me")).messages;
      // The DM's list: the group and the DM's own conversations, one per player.
      const summary = await chat.readChatSummary(a, dm);
      expect(summary?.threads.map((t) => t.with).sort()).toEqual([CHAT_GROUP, p1, p2].sort());
      expect(summary?.threads.every((t) => t.unread === 0 && t.lastId === null)).toBe(true);
      // "with p1" is the DM's own conversation with p1, which is empty.
      expect((await page(dm, p1)).messages).toEqual([]);
      expect((await page(dm, CHAT_GROUP)).messages).toEqual([]);
      // Nor can the DM remove it.
      expect(await chat.removeChatMessage(a, dm, id)).toBe(false);
      // The two of them read it.
      expect((await page(p2, p1)).messages.map((m) => m.body)).toEqual(["work with me"]);
      expect((await page(p1, p2)).messages.map((m) => m.body)).toEqual(["work with me"]);
    });

    it("answers not found to an outsider, another campaign's DM, a removed player and a former DM", async () => {
      await send(p1, CHAT_GROUP, "group news");
      await send(p1, [p2], "secret");
      for (const who of [stranger, otherDm]) {
        expect(await chat.readChatSummary(a, who)).toBeNull();
        await expect(page(who, CHAT_GROUP)).rejects.toMatchObject(refused(404, "campaignNotFound"));
        await expect(page(who, p1)).rejects.toMatchObject(refused(404, "campaignNotFound"));
        await expect(send(who, CHAT_GROUP)).rejects.toMatchObject(refused(404, "campaignNotFound"));
      }
      // p1 is in campaign B too: B's chat holds nothing of A's.
      expect((await page(p1, CHAT_GROUP, b)).messages).toEqual([]);

      await db.delete(campaignPlayers).where(and(eq(campaignPlayers.campaignId, a), eq(campaignPlayers.userId, p2)));
      expect(await chat.readChatSummary(a, p2)).toBeNull();
      await expect(page(p2, p1)).rejects.toMatchObject(refused(404, "campaignNotFound"));
      // The one left cannot reach the conversation with the removed player either.
      await expect(page(p1, p2)).rejects.toMatchObject(refused(404, "chatNotFound"));
      await expect(send(p1, [p2])).rejects.toMatchObject(refused(409, "chatRecipientGone"));

      // A hand-over: p1 becomes the DM and leaves the player list; the former DM is out.
      await db.update(campaigns).set({ userId: p1 }).where(eq(campaigns.id, a));
      await db.delete(campaignPlayers).where(and(eq(campaignPlayers.campaignId, a), eq(campaignPlayers.userId, p1)));
      expect(await chat.readChatSummary(a, dm)).toBeNull();
      await expect(page(dm, CHAT_GROUP)).rejects.toMatchObject(refused(404, "campaignNotFound"));
      expect((await chat.readChatSummary(a, p1))?.isDm).toBe(true);
    });

    it("closes the chat while the campaign is in the trash", async () => {
      await send(p1, CHAT_GROUP);
      await db.update(campaigns).set({ deletedAt: new Date() }).where(eq(campaigns.id, a));
      for (const who of [dm, p1]) {
        expect(await chat.readChatSummary(a, who)).toBeNull();
        await expect(page(who, CHAT_GROUP)).rejects.toMatchObject(refused(404, "campaignNotFound"));
        await expect(send(who, CHAT_GROUP)).rejects.toMatchObject(refused(404, "campaignNotFound"));
      }
    });

    it("shows a late member the group's history, but not the others' own conversations", async () => {
      await send(p1, CHAT_GROUP, "before you came");
      await send(p1, [p2], "between us");
      await db.insert(campaignPlayers).values({ campaignId: a, userId: late });
      expect((await page(late, CHAT_GROUP)).messages.map((m) => m.body)).toEqual(["before you came"]);
      expect(await unread(late, CHAT_GROUP)).toBe(1);
      expect((await page(late, p1)).messages).toEqual([]);
    });

    it("names people by character and display name, the DM as DM, never the account name", async () => {
      await send(p1, CHAT_GROUP);
      await send(dm, CHAT_GROUP);
      await send(p2, CHAT_GROUP);
      const summary = await chat.readChatSummary(a, p2);
      expect(summary?.people).toEqual([
        { id: dm, role: "dm", characterName: null, displayName: "gm" },
        { id: p1, role: "player", characterName: "Aria", displayName: "pia" },
      ]);
      const { senders } = await page(p2, CHAT_GROUP);
      expect(senders.find((s) => s.id === p2)).toEqual({ id: p2, role: "player", characterName: null, displayName: null });
      expect(JSON.stringify({ summary, senders })).not.toContain("Real");
    });
  });

  describe("sending", () => {
    it("refuses a recipient who is not in the campaign, and writing to oneself", async () => {
      await expect(send(p1, [stranger])).rejects.toMatchObject(refused(409, "chatRecipientGone"));
      await expect(send(p1, [p1])).rejects.toMatchObject(refused(400, "chatSelf"));
      expect(await db.select().from(chatMessages)).toEqual([]);
    });

    it("makes one message for the same clientId, however often it is sent", async () => {
      const clientId = randomUUID();
      const first = await send(p1, [p2], "once", a, clientId);
      const again = await send(p1, [p2], "once", a, clientId);
      expect(again).toEqual(first);
      expect(await db.select().from(chatMessages)).toHaveLength(1);
    });

    it("keeps the length in the database too", async () => {
      await send(p1, CHAT_GROUP, "x".repeat(CHAT_MESSAGE_MAX));
      const [{ conversationId }] = await db.select({ conversationId: chatMessages.conversationId }).from(chatMessages);
      for (const body of ["", "x".repeat(CHAT_MESSAGE_MAX + 1)]) {
        await expect(db.insert(chatMessages).values({ conversationId, senderId: p1, body, clientId: randomUUID() })).rejects.toMatchObject({
          cause: { code: "23514", constraint_name: "chat_messages_body_size" },
        });
      }
    });

    it("counts what is unread and never moves the read mark backwards or past the newest", async () => {
      const ids = [];
      for (const body of ["one", "two", "three"]) ids.push((await send(p1, CHAT_GROUP, body)).messages[0].id);
      expect(await unread(p2, CHAT_GROUP)).toBe(3);
      // One's own messages are never unread.
      expect(await unread(p1, CHAT_GROUP)).toBe(0);
      await chat.markChatRead(a, p2, CHAT_GROUP, ids[1]);
      expect(await unread(p2, CHAT_GROUP)).toBe(1);
      await chat.markChatRead(a, p2, CHAT_GROUP, ids[0]);
      expect(await unread(p2, CHAT_GROUP)).toBe(1);
      await chat.markChatRead(a, p2, CHAT_GROUP, ids[2] + 1000);
      const [mark] = await db.select().from(chatReads).where(eq(chatReads.userId, p2));
      expect(mark.lastReadId).toBe(ids[2]);
      await send(p1, CHAT_GROUP, "four");
      expect(await unread(p2, CHAT_GROUP)).toBe(1);
    });

    it("hides a removed message's text, and lets the sender and, in the group, the DM remove", async () => {
      const [{ id: own }] = (await send(p1, CHAT_GROUP, "oops")).messages;
      const [{ id: other }] = (await send(p2, CHAT_GROUP, "rude")).messages;
      const [{ id: direct }] = (await send(p2, [p1], "private")).messages;
      expect(await chat.removeChatMessage(a, p2, own)).toBe(false);
      expect(await chat.removeChatMessage(a, p1, own)).toBe(true);
      expect(await chat.removeChatMessage(a, dm, other)).toBe(true);
      expect(await chat.removeChatMessage(a, dm, direct)).toBe(false);
      // An id from another campaign's route is not found.
      expect(await chat.removeChatMessage(b, p1, direct)).toBe(false);
      const { messages } = await page(p2, CHAT_GROUP);
      expect(messages.map((m) => [m.body, m.removed])).toEqual([
        [null, true],
        [null, true],
      ]);
      expect(JSON.stringify(messages)).not.toMatch(/oops|rude/);
      // A removed message is not unread.
      expect(await unread(dm, CHAT_GROUP)).toBe(0);
    });

    it("stops an account at the daily cap", async () => {
      await send(p1, CHAT_GROUP);
      const [{ conversationId }] = await db.select({ conversationId: chatMessages.conversationId }).from(chatMessages);
      await db.execute(sql`
        INSERT INTO chat_messages (conversation_id, sender_id, body, client_id)
        SELECT ${conversationId}, ${p1}::uuid, 'spam', gen_random_uuid() FROM generate_series(1, ${CHAT_DAILY_MAX - 1})
      `);
      await expect(send(p1, CHAT_GROUP)).rejects.toMatchObject({ status: 429, code: "chatDailyLimit", params: { max: CHAT_DAILY_MAX } });
      // Others are not affected.
      await send(p2, CHAT_GROUP);
    });

    it("lets only the DM whisper to several, as one message in each player's conversation with the DM", async () => {
      const sent = await send(dm, [p1, p2], "you see this, but only you");
      expect(sent.messages.map((m) => m.with).sort()).toEqual([p1, p2].sort());
      for (const p of [p1, p2]) {
        expect((await page(p, dm)).messages.map((m) => [m.body, m.senderId])).toEqual([["you see this, but only you", dm]]);
        expect(await unread(p, dm)).toBe(1);
      }
      // Neither sees the other got it.
      expect((await page(p1, p2)).messages).toEqual([]);
      expect((await page(p1, CHAT_GROUP)).messages).toEqual([]);

      await expect(send(p1, [p2, dm])).rejects.toMatchObject(refused(403, "chatWhisperDmOnly"));
      // One recipient outside the campaign: nothing is sent to anyone.
      await expect(send(dm, [p1, stranger], "half")).rejects.toMatchObject(refused(409, "chatRecipientGone"));
      expect((await page(p1, dm)).messages).toHaveLength(1);
    });

    it("blocks direct messages both ways, hides the blocked person's messages from the blocker, and unblocks", async () => {
      await send(p1, CHAT_GROUP, "hi all");
      await chat.blockChatUser(a, p2, p1);
      await expect(send(p1, [p2])).rejects.toMatchObject(refused(403, "chatDirectUnavailable"));
      await expect(send(p2, [p1])).rejects.toMatchObject(refused(403, "chatYouBlocked"));
      // A block between two players is theirs: the DM still reaches both.
      await send(dm, [p1, p2], "the DM still reaches both");
      await send(p1, CHAT_GROUP, "still here");
      expect((await page(p2, CHAT_GROUP)).messages).toEqual([]);
      expect(await unread(p2, CHAT_GROUP)).toBe(0);
      expect((await page(dm, CHAT_GROUP)).messages.map((m) => m.body)).toEqual(["hi all", "still here"]);
      expect((await chat.readChatSummary(a, p2))?.blocked).toEqual([p1]);
      // The block is global: in campaign B too (p2 is not in B, so p1 cannot reach p2 there at all).
      expect((await db.select().from(chatBlocks)).length).toBe(1);

      await expect(chat.blockChatUser(a, p2, stranger)).rejects.toMatchObject(refused(404, "chatNotFound"));
      await expect(chat.blockChatUser(a, p2, p2)).rejects.toMatchObject(refused(400, "chatSelf"));
      await expect(chat.blockChatUser(a, stranger, p1)).rejects.toMatchObject(refused(404, "campaignNotFound"));

      await chat.unblockChatUser(a, p2, p1);
      expect((await page(p2, CHAT_GROUP)).messages.map((m) => m.body)).toEqual(["hi all", "still here"]);
      await send(p1, [p2], "friends again");
    });

    it("refuses a whisper to several whole when one of them has blocked the DM, without saying who", async () => {
      await chat.blockChatUser(a, p2, dm);
      await expect(send(dm, [p1, p2], "to both")).rejects.toMatchObject(refused(403, "chatWhisperUnavailable"));
      expect((await page(p1, dm)).messages).toEqual([]);
      await send(dm, [p1], "to one");
      expect((await page(p1, dm)).messages.map((m) => m.body)).toEqual(["to one"]);
      await expect(send(dm, [p2])).rejects.toMatchObject(refused(403, "chatDirectUnavailable"));
    });
  });

  describe("pausing", () => {
    const paused = refused(403, "chatPaused");

    it("hides the chat from the players while the DM has paused it, and nothing leaks", async () => {
      const [{ id: mine }] = (await send(p1, CHAT_GROUP, "before the pause")).messages;
      await send(p1, [p2], "between us");
      await chat.blockChatUser(a, p1, p2);
      await chat.setChatPaused(a, dm, true);

      for (const who of [p1, p2]) {
        expect(await chat.readChatSummary(a, who)).toEqual({ me: who, isDm: false, paused: true, people: [], threads: [], blocked: [] });
        await expect(page(who, CHAT_GROUP)).rejects.toMatchObject(paused);
        await expect(send(who, CHAT_GROUP)).rejects.toMatchObject(paused);
        await expect(chat.markChatRead(a, who, CHAT_GROUP, mine)).rejects.toMatchObject(paused);
      }
      await expect(page(p2, p1)).rejects.toMatchObject(paused);
      await expect(send(p2, [dm])).rejects.toMatchObject(paused);
      await expect(chat.removeChatMessage(a, p1, mine)).rejects.toMatchObject(paused);
      await expect(chat.blockChatUser(a, p2, p1)).rejects.toMatchObject(paused);
      await expect(chat.unblockChatUser(a, p1, p2)).rejects.toMatchObject(paused);
      // Refused, nothing done: the message stands and the block holds.
      expect((await db.select({ deletedAt: chatMessages.deletedAt }).from(chatMessages).where(eq(chatMessages.id, mine)))[0]?.deletedAt).toBeNull();
      expect(await db.select().from(chatBlocks)).toHaveLength(1);

      // Another campaign's chat is not paused for p1.
      expect((await chat.readChatSummary(b, p1))?.paused).toBe(false);
      await expect(send(p1, CHAT_GROUP, "in B", b)).resolves.toBeDefined();
      // An outsider is still told there is no such campaign, not that its chat is paused.
      await expect(page(stranger, CHAT_GROUP)).rejects.toMatchObject(refused(404, "campaignNotFound"));
    });

    it("lets the DM read and write in the group, direct and as a whisper while paused, and the players see it after", async () => {
      await chat.setChatPaused(a, dm, true);
      const summary = await chat.readChatSummary(a, dm);
      expect(summary).toMatchObject({ isDm: true, paused: true });
      expect(summary?.people.map((p) => p.id).sort()).toEqual([p1, p2].sort());

      await send(dm, CHAT_GROUP, "for everyone");
      await send(dm, [p1], "for you");
      expect((await send(dm, [p1, p2], "for you two")).messages).toHaveLength(2);
      expect((await page(dm, CHAT_GROUP)).messages.map((m) => m.body)).toEqual(["for everyone"]);
      expect((await page(dm, p1)).messages.map((m) => m.body)).toEqual(["for you", "for you two"]);

      const back = await chat.setChatPaused(a, dm, false);
      expect(back).toMatchObject({ isDm: true, paused: false });
      expect(await unread(p1, CHAT_GROUP)).toBe(1);
      expect(await unread(p1, dm)).toBe(2);
      expect(await unread(p2, dm)).toBe(1);
      expect((await page(p1, CHAT_GROUP)).messages.map((m) => m.body)).toEqual(["for everyone"]);
      await expect(send(p1, CHAT_GROUP, "we are back")).resolves.toBeDefined();
    });

    it("lets only the campaign's DM pause or resume it", async () => {
      for (const who of [p1, stranger, otherDm]) {
        await expect(chat.setChatPaused(a, who, true)).rejects.toMatchObject(refused(404, "notFoundOrNotDm"));
      }
      expect((await db.select({ paused: campaigns.chatPaused }).from(campaigns).where(eq(campaigns.id, a)))[0]?.paused).toBe(false);
      // A campaign in the trash cannot be paused either.
      await db.update(campaigns).set({ deletedAt: new Date() }).where(eq(campaigns.id, a));
      await expect(chat.setChatPaused(a, dm, true)).rejects.toMatchObject(refused(404, "notFoundOrNotDm"));
    });
  });

  describe("joining", () => {
    it("starts a new player with the group read: the history is there, the badge counts what comes after", async () => {
      const { joinCampaign } = await import("./campaigns");
      await send(dm, CHAT_GROUP, "before 1");
      await send(p1, CHAT_GROUP, "before 2");
      await db.update(campaigns).set({ shareCode: "JOIN146" }).where(eq(campaigns.id, a));

      expect(await joinCampaign("JOIN146", late)).toMatchObject({ campaignId: a });
      expect(await unread(late, CHAT_GROUP)).toBe(0);
      expect((await page(late, CHAT_GROUP))?.messages.map((m) => m.body)).toEqual(["before 1", "before 2"]);

      await send(p2, CHAT_GROUP, "after");
      expect(await unread(late, CHAT_GROUP)).toBe(1);
      // The others' marks are untouched.
      expect(await unread(p2, CHAT_GROUP)).toBe(2);
    });

    it("joins a campaign whose group has no messages yet without a mark, and keeps a later mark on a return", async () => {
      const { joinCampaign } = await import("./campaigns");
      await db.update(campaigns).set({ shareCode: "EMPTY146" }).where(eq(campaigns.id, a));
      expect(await joinCampaign("EMPTY146", late)).toMatchObject({ campaignId: a });
      expect(await db.select().from(chatReads).where(eq(chatReads.userId, late))).toEqual([]);
      await send(dm, CHAT_GROUP, "first");
      expect(await unread(late, CHAT_GROUP)).toBe(1);

      // Read, leave and come back after more was said: the mark moves up, never down.
      await db.delete(campaignPlayers).where(and(eq(campaignPlayers.campaignId, a), eq(campaignPlayers.userId, late)));
      await send(dm, CHAT_GROUP, "while away");
      expect(await joinCampaign("EMPTY146", late)).toMatchObject({ campaignId: a });
      expect(await unread(late, CHAT_GROUP)).toBe(0);
    });
  });

  describe("the signal and what it does not touch", () => {
    it("names the campaign, the conversation and its two people on its own channel, and moves no table version", async () => {
      const listener = postgres(url, { max: 1 });
      const signals: unknown[] = [];
      const changes: unknown[] = [];
      await listener.listen("aedelore_chat", (p) => signals.push(JSON.parse(p)));
      await listener.listen("aedelore_changes", (p) => changes.push(JSON.parse(p)));
      const settle = () => new Promise((r) => setTimeout(r, 200));
      try {
        const before = (await readCampaignLiveState(a, dm)).versions;
        await settle();
        changes.length = 0;

        await send(p1, CHAT_GROUP);
        const [{ id }] = (await send(p2, [p1])).messages;
        await chat.removeChatMessage(a, p2, id);
        await chat.markChatRead(a, p1, CHAT_GROUP, 1);
        await chat.blockChatUser(a, p1, p2);
        await settle();

        const [group] = await db.execute<{ id: number }>(sql`SELECT id FROM chat_conversations WHERE kind = 'group'`);
        const [direct] = await db.execute<{ id: number }>(sql`SELECT id FROM chat_conversations WHERE kind = 'direct'`);
        const pair = [p1, p2].sort();
        expect(signals).toEqual([
          { c: a, k: group.id, u: null },
          { c: a, k: direct.id, u: pair },
          { c: a, k: direct.id, u: pair },
        ]);
        expect(changes).toEqual([]);
        expect((await readCampaignLiveState(a, dm)).versions).toEqual(before);
      } finally {
        await listener.end();
      }
    });

    it("on account deletion takes the person's read marks and blocks, and keeps their messages without a name", async () => {
      const [{ id }] = (await send(p1, CHAT_GROUP, "remember me")).messages;
      await chat.markChatRead(a, p1, CHAT_GROUP, id);
      await chat.blockChatUser(a, p1, p2);
      await chat.blockChatUser(a, p2, p1);
      await anonymizeUser(p1);
      expect(await db.select().from(chatReads).where(eq(chatReads.userId, p1))).toEqual([]);
      expect(await db.select().from(chatBlocks)).toEqual([]);
      const { messages, senders } = await page(dm, CHAT_GROUP);
      expect(messages.map((m) => m.body)).toEqual(["remember me"]);
      expect(senders).toEqual([{ id: p1, role: "player", characterName: "Aria", displayName: null }]);
      // Nobody writes to a deleted account, and it is not offered.
      expect((await chat.readChatSummary(a, dm))?.people.map((p) => p.id)).toEqual([p2]);
      await expect(send(dm, [p1])).rejects.toMatchObject(refused(409, "chatRecipientGone"));
    });

    it("deletes a removed message for good after the trash period, and leaves the rest", async () => {
      const [{ id: gone }] = (await send(p1, CHAT_GROUP, "remove me")).messages;
      await send(p1, CHAT_GROUP, "keep me");
      await chat.removeChatMessage(a, p1, gone);
      expect((await purgeTrash(new Date())).chatMessages).toBe(0);
      expect((await purgeTrash(new Date(Date.now() + 31 * DAY))).chatMessages).toBe(1);
      expect((await db.select({ body: chatMessages.body }).from(chatMessages)).map((r) => r.body)).toEqual(["keep me"]);
    });
  });
});
