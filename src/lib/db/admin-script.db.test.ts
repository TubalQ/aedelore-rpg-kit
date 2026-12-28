import { createHash } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { activeSystem } from "@/systems";

// scripts/admin.mjs, the operator's commands for accounts and content, run
// against the throwaway database as it runs in the app image.
// Deleting an account and trashing a campaign must leave exactly what the app
// leaves, so those cases compare with the app's own functions.

const url = process.env.TEST_DATABASE_URL;
const SCRIPT = fileURLToPath(new URL("../../../scripts/admin.mjs", import.meta.url));
const ROOT = fileURLToPath(new URL("../../../", import.meta.url));

type Run = { status: number | null; stdout: string; stderr: string };

function admin(args: string[], env: Record<string, string> = {}): Promise<Run> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SCRIPT, ...args], {
      env: { ...process.env, DATABASE_URL: url, ...env },
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    child.on("error", reject);
    child.on("close", (status) => resolve({ status, stdout, stderr }));
  });
}

describe.skipIf(!url)("scripts/admin.mjs (database)", async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const { db } = await import("@/lib/db/client");
  const { sql, eq } = await import("drizzle-orm");
  const schema = await import("@/lib/db/schema");
  const { users, accounts, authSessions, loginHistory, frontendErrors, appSettings, campaigns, campaignPlayers, campaignItems, characters, gameSessions, wikiBooks, wikiPages, wikiTranslations, systemData, systemDataTranslations } = schema;
  const { anonymizeUser } = await import("@/lib/db/queries/users");
  const { restoreCampaign } = await import("@/lib/db/queries/campaigns");

  let release: () => Promise<void> = async () => {};
  const uploads = mkdtempSync(join(tmpdir(), "admin-uploads-"));

  beforeAll(async () => {
    const { lockTestDatabase } = await import("@/lib/db/test-database-lock");
    release = await lockTestDatabase(url);
  }, 600_000);
  const truncate = () =>
    db.execute(sql`TRUNCATE users, campaigns, characters, campaign_items, game_sessions, wiki_pages, wiki_chapters, wiki_books, frontend_errors, login_history RESTART IDENTITY CASCADE`);
  beforeEach(truncate);
  afterAll(async () => {
    await truncate();
    await release();
    rmSync(uploads, { recursive: true, force: true });
  });

  const newUser = async (values: Partial<typeof users.$inferInsert> = {}): Promise<string> => {
    const [{ id }] = await db.insert(users).values({ name: "Someone", ...values }).returning({ id: users.id });
    return id;
  };
  const isAdmin = async (id: string): Promise<boolean> =>
    (await db.select({ a: users.isAdmin }).from(users).where(eq(users.id, id)))[0].a;

  describe("make-admin and revoke-admin", () => {
    it("gives and takes admin by email in any case, and says when there is nothing to do", async () => {
      const id = await newUser({ email: "qa@example.invalid" });

      const made = await admin(["make-admin", "QA@Example.invalid"]);
      expect(made.status).toBe(0);
      expect(made.stdout).toContain(`account ${id} is an admin (admins now: 1)`);
      expect(await isAdmin(id)).toBe(true);

      const again = await admin(["make-admin", "qa@example.invalid"]);
      expect(again.status).toBe(0);
      expect(again.stdout).toContain("nothing to change");

      const revoked = await admin(["revoke-admin", "qa@example.invalid"]);
      expect(revoked.status).toBe(0);
      expect(await isAdmin(id)).toBe(false);
    });

    it("changes nothing in a dry run", async () => {
      const id = await newUser({ email: "dry@example.invalid" });
      const run = await admin(["make-admin", "dry@example.invalid", "--dry-run"]);
      expect(run.status).toBe(0);
      expect(run.stdout).toContain("dry run: rolled back, nothing changed");
      expect(await isAdmin(id)).toBe(false);
    });

    it("refuses an unknown or deleted account and a malformed email", async () => {
      await newUser({ email: "gone@example.invalid", deletedAt: new Date() });
      for (const arg of ["nobody@example.invalid", "gone@example.invalid", "not-an-email"]) {
        const run = await admin(["make-admin", arg]);
        expect(run.status, arg).toBe(1);
        expect(run.stderr, arg).toContain("!! refused:");
      }
    });

    it("refuses an email two live accounts share in different case", async () => {
      const a = await newUser({ email: "twin@example.invalid" });
      const b = await newUser({ email: "Twin@example.invalid" });
      const run = await admin(["make-admin", "twin@example.invalid"]);
      expect(run.status).toBe(1);
      expect(run.stderr).toContain("2 live accounts");
      expect([await isAdmin(a), await isAdmin(b)]).toEqual([false, false]);
    });
  });

  describe("anonymize-account", () => {
    // The same account and games twice: once deleted by the app, once by the script.
    async function scene(tag: string) {
      const dm = await newUser({ name: `DM ${tag}` });
      const me = await newUser({ name: "Mira", displayName: `mira-${tag}`, email: `mira-${tag}@example.invalid`, oidcSub: `sub-${tag}`, isAdmin: true });
      await db.insert(accounts).values({ userId: me, type: "oidc", provider: "keycloak", providerAccountId: `sub-${tag}` });
      await db.insert(authSessions).values({ sessionToken: `token-${tag}`, userId: me, expires: new Date(Date.now() + 86_400_000) });
      await db.insert(loginHistory).values({ userId: me, ipAddress: "192.0.2.1", success: true, method: "keycloak" });
      await db.insert(frontendErrors).values({ userId: me, message: "boom" });
      const [{ id: theirs }] = await db.insert(campaigns).values({ userId: dm, name: `Theirs ${tag}` }).returning({ id: campaigns.id });
      const [{ id: mine }] = await db.insert(campaigns).values({ userId: me, name: `Mine ${tag}` }).returning({ id: campaigns.id });
      await db.insert(campaignPlayers).values({ campaignId: theirs, userId: me });
      await db.insert(characters).values([
        { userId: me, name: "Hero", data: {}, campaignId: theirs },
        { userId: me, name: "Solo", data: {} },
      ]);
      return { me, theirs, mine };
    }
    async function state(s: { me: string; theirs: number; mine: number }) {
      const [u] = await db.select().from(users).where(eq(users.id, s.me));
      const chars = await db.select({ name: characters.name, campaign: characters.campaignId, deleted: characters.deletedAt }).from(characters).where(eq(characters.userId, s.me)).orderBy(characters.name);
      const [own] = await db.select({ deleted: campaigns.deletedAt }).from(campaigns).where(eq(campaigns.id, s.mine));
      const errors = await db.select({ userId: frontendErrors.userId }).from(frontendErrors).where(eq(frontendErrors.message, "boom"));
      return {
        person: [u.name, u.displayName, u.email, u.oidcSub, u.image, u.passwordHash, u.isAdmin, u.preferences],
        deleted: u.deletedAt !== null,
        accounts: (await db.select().from(accounts).where(eq(accounts.userId, s.me))).length,
        authSessions: (await db.select().from(authSessions).where(eq(authSessions.userId, s.me))).length,
        logins: (await db.select().from(loginHistory).where(eq(loginHistory.userId, s.me))).length,
        orphanErrors: errors.filter((e) => e.userId === null).length,
        memberships: (await db.select().from(campaignPlayers).where(eq(campaignPlayers.userId, s.me))).map((m) => m.campaignId === s.theirs),
        ownCampaignTrashed: own.deleted !== null,
        characters: chars.map((c) => [c.name, c.campaign === s.theirs ? "theirs" : c.campaign, c.deleted !== null]),
        sameMoment: chars.filter((c) => c.deleted).every((c) => c.deleted?.getTime() === own.deleted?.getTime() && own.deleted?.getTime() === u.deletedAt?.getTime()),
      };
    }

    it("leaves exactly what the account deletion in the app leaves", async () => {
      const byApp = await scene("app");
      await anonymizeUser(byApp.me);
      const appState = await state(byApp);

      const byScript = await scene("script");
      const run = await admin(["anonymize-account", byScript.me]);
      expect(run.status).toBe(0);
      expect(run.stdout).toContain(`account ${byScript.me} is deleted (anonymized)`);
      expect(run.stdout).toContain(`own campaigns to the trash: ${byScript.mine}`);
      expect(run.stdout).toContain("the login at keycloak remains");
      // Errors are counted over both scenes: two orphaned by now.
      expect({ ...(await state(byScript)), orphanErrors: 0 }).toEqual({ ...appState, orphanErrors: 0 });
      expect((await state(byScript)).orphanErrors).toBe(2);
      expect(appState).toMatchObject({
        person: [null, null, null, null, null, null, false, {}],
        deleted: true,
        accounts: 0,
        authSessions: 0,
        logins: 0,
        memberships: [true],
        ownCampaignTrashed: true,
        characters: [["Hero", "theirs", false], ["Solo", null, true]],
        sameMoment: true,
      });
    });

    it("refuses an account deleted already, and a dry run changes nothing", async () => {
      const s = await scene("dry");
      const dry = await admin(["anonymize-account", s.me, "--dry-run"]);
      expect(dry.status).toBe(0);
      expect(dry.stdout).toContain("dry run: rolled back");
      expect((await state(s)).deleted).toBe(false);

      await admin(["anonymize-account", s.me]);
      const again = await admin(["anonymize-account", s.me]);
      expect(again.status).toBe(1);
      expect(again.stderr).toContain("deleted already");
      expect((await admin(["anonymize-account", "not-a-uuid"])).status).toBe(1);
    });
  });

  describe("trash-campaign", () => {
    it("trashes the campaign with its live sessions as the DM does, so the DM's restore brings them back", async () => {
      const dm = await newUser();
      const [{ id }] = await db.insert(campaigns).values({ userId: dm, name: "Grim" }).returning({ id: campaigns.id });
      const earlier = new Date(Date.now() - 86_400_000);
      await db.insert(gameSessions).values([
        { campaignId: id, userId: dm, sessionNumber: 1, data: {} },
        { campaignId: id, userId: dm, sessionNumber: 2, data: {}, deletedAt: earlier },
      ]);

      const run = await admin(["trash-campaign", String(id)]);
      expect(run.status).toBe(0);
      expect(run.stdout).toContain(`campaign ${id} "Grim" (DM ${dm}) is in the trash with 1 session(s)`);
      const [c] = await db.select().from(campaigns).where(eq(campaigns.id, id));
      const sessions = await db.select().from(gameSessions).where(eq(gameSessions.campaignId, id)).orderBy(gameSessions.sessionNumber);
      expect(c.deletedAt).not.toBeNull();
      expect(sessions[0].deletedAt?.getTime()).toBe(c.deletedAt?.getTime());
      expect(sessions[1].deletedAt?.getTime()).toBe(earlier.getTime());

      expect(await restoreCampaign(id, dm)).not.toBeNull();
      const back = await db.select({ deleted: gameSessions.deletedAt }).from(gameSessions).where(eq(gameSessions.campaignId, id)).orderBy(gameSessions.sessionNumber);
      expect(back.map((s) => s.deleted === null)).toEqual([true, false]);
    });

    it("refuses a campaign in the trash already, an unknown one and a bad id", async () => {
      const dm = await newUser();
      const [{ id }] = await db.insert(campaigns).values({ userId: dm, name: "Gone", deletedAt: new Date() }).returning({ id: campaigns.id });
      for (const arg of [String(id), "999999", "-1", "1e3"]) {
        const run = await admin(["trash-campaign", arg]);
        expect(run.status, arg).toBe(1);
        expect(run.stderr, arg).toContain("!! refused:");
      }
    });
  });

  describe("campaign-to-catalog", () => {
    const campaignOf = async (userId: string, values: Partial<typeof campaigns.$inferInsert> = {}): Promise<number> =>
      (await db.insert(campaigns).values({ userId, name: "Codex - The Ring", ...values }).returning({ id: campaigns.id }))[0].id;

    it("makes an admin's campaign without players a draft ready campaign, its sessions planned", async () => {
      const dm = await newUser({ isAdmin: true });
      const id = await campaignOf(dm, { shareCode: "CODEX001", shopSize: "small" });
      await db.insert(gameSessions).values([
        { campaignId: id, userId: dm, sessionNumber: 1, data: {}, status: "locked", started: true },
        { campaignId: id, userId: dm, sessionNumber: 2, data: {} },
      ]);
      const run = await admin(["campaign-to-catalog", String(id)]);
      expect(run.status).toBe(0);
      expect(run.stdout).toContain(`campaign ${id} "Codex - The Ring" (DM ${dm}) is a draft ready campaign (sv) with 2 session(s)`);
      const [c] = await db.select().from(campaigns).where(eq(campaigns.id, id));
      expect(c).toMatchObject({ catalogStatus: "draft", catalogLang: "sv", shareCode: null, shopSize: null });
      const sessions = await db.select({ status: gameSessions.status, started: gameSessions.started }).from(gameSessions).where(eq(gameSessions.campaignId, id));
      expect(sessions).toEqual([{ status: "active", started: false }, { status: "active", started: false }]);
    });

    it("changes nothing in a dry run", async () => {
      const dm = await newUser({ isAdmin: true });
      const id = await campaignOf(dm);
      const run = await admin(["campaign-to-catalog", String(id), "--dry-run"]);
      expect(run.status).toBe(0);
      expect(run.stdout).toContain("is a draft ready campaign");
      expect((await db.select({ s: campaigns.catalogStatus }).from(campaigns).where(eq(campaigns.id, id)))[0].s).toBeNull();
    });

    it("refuses a campaign with players or characters, of a DM who is no admin, in the trash or moved already", async () => {
      const dm = await newUser({ isAdmin: true });
      const player = await newUser();
      const withPlayer = await campaignOf(dm);
      await db.insert(campaignPlayers).values({ campaignId: withPlayer, userId: player });
      const withCharacter = await campaignOf(dm);
      await db.insert(characters).values({ userId: dm, campaignId: withCharacter, name: "Guide", data: {} });
      const notAdmin = await campaignOf(player);
      const trashed = await campaignOf(dm, { deletedAt: new Date() });
      const moved = await campaignOf(dm, { catalogStatus: "draft", catalogLang: "en" });
      const expected: [number, string][] = [
        [withPlayer, "has players"],
        [withCharacter, "has characters"],
        [notAdmin, "is not a live admin"],
        [trashed, "is in the trash"],
        [moved, "is a ready campaign already"],
        [999999, "no campaign has the id"],
      ];
      for (const [id, reason] of expected) {
        const run = await admin(["campaign-to-catalog", String(id)]);
        expect(run.status, reason).toBe(1);
        expect(run.stderr, reason).toContain(reason);
      }
      const statuses = await db.select({ id: campaigns.id, s: campaigns.catalogStatus }).from(campaigns).where(sql`${campaigns.id} <> ${moved}`);
      expect(statuses.every((c) => c.s === null)).toBe(true);
    });
  });

  describe("catalog-import", () => {
    // The command runs the app's TypeScript as the image does: bundled (npm run build:ops).
    beforeAll(() => {
      execFileSync("npm", ["run", "--silent", "build:ops"], { cwd: ROOT, stdio: "pipe" });
    }, 120_000);
    const files = mkdtempSync(join(tmpdir(), "admin-catalog-"));
    afterAll(() => rmSync(files, { recursive: true, force: true }));
    const FIXTURE = readFileSync(join(ROOT, "src/lib/campaign/fixtures/catalog-file.json"), "utf8");
    const fileWith = (name: string, change: (file: { stash: Record<string, unknown>[] }) => void = () => {}): string => {
      const file = JSON.parse(FIXTURE);
      change(file);
      const path = join(files, name);
      writeFileSync(path, JSON.stringify(file));
      return path;
    };
    const campaignCount = async (): Promise<number> => (await db.select({ id: campaigns.id }).from(campaigns)).length;
    const anAdmin = () => newUser({ name: "Mira", displayName: "mira-gm", isAdmin: true });

    it("makes the file a draft ready campaign of the admin: new stash ids, the sessions renumbered and planned, pointing at them", async () => {
      const owner = await anAdmin();
      const run = await admin(["catalog-import", fileWith("ok.json"), "--owner", "MIRA-GM", "--lang", "en"]);
      expect(run.status, run.stderr).toBe(0);
      const id = Number(/made campaign (\d+) /.exec(run.stdout)?.[1]);
      expect(run.stdout).toContain(`made campaign ${id} "Fyren vid Kallvik", a draft ready campaign (en) of mira-gm (${owner})`);
      expect(run.stdout).toContain("sessions 2 (numbered 1 to 2, planned); stash entries 4 (quest 1, npc 1, enemy 1, place 1)");
      expect(run.stdout).toContain("sessions in the file's trash, left out: 1");
      expect(run.stdout).toContain("references to stash ids not in the file, cleared: 404");

      const [c] = await db.select().from(campaigns).where(eq(campaigns.id, id));
      expect(c).toMatchObject({ userId: owner, name: "Fyren vid Kallvik", description: "Ett kort äventyr om en släckt fyr.", catalogStatus: "draft", catalogLang: "en", shareCode: null, shopSize: null, deletedAt: null });

      const stash = await db.select().from(campaignItems).where(eq(campaignItems.campaignId, id)).orderBy(campaignItems.sortOrder);
      expect(stash.map((e) => [e.kind, e.data.name, e.sortOrder])).toEqual([
        ["npc", "Vaktaren Ebbe", 0],
        ["place", "Fyren", 1],
        ["enemy", "Sjörövare", 2],
        ["quest", "Fyrnyckeln", 3],
      ]);
      const [npc, place, enemy, quest] = stash.map((e) => e.id);
      expect([npc, place, enemy, quest].some((n) => [101, 102, 103, 104].includes(n))).toBe(false);

      const sessions = await db.select().from(gameSessions).where(eq(gameSessions.campaignId, id)).orderBy(gameSessions.sessionNumber);
      expect(sessions.map((s) => [s.sessionNumber, s.title, s.location, s.gameLocation, s.date, s.status, s.started, s.userId])).toEqual([
        [1, "Ankomsten", null, null, null, "active", false, owner],
        [2, "Fyren", "Kallvik", "Hemma hos Mira", null, "active", false, owner],
      ]);
      type Row = Record<string, unknown>;
      const [first, second] = sessions.map((s) => s.data as Record<string, Row[]>);
      expect(first.npcs.map((n) => [n.stashId, n.status, n.visibleTo])).toEqual([
        [npc, "unused", "dm"],
        [null, "unused", "all"],
      ]);
      expect(first.items[0]).toMatchObject({ stashId: quest, found: false, givenTo: [], plannedLocationRef: { id: place, name: "Fyren" } });
      expect(second.places[0]).toMatchObject({ stashId: place, visited: false });
      expect(second.encounters[0]).toMatchObject({ status: "planned", locationRef: { id: place, name: "Fyren" } });
      expect((second.encounters[0].enemies as Row[])[0]).toMatchObject({ templateId: enemy, status: "fighting", hp: 14 });
      expect(second.eventLog).toEqual([]);
      expect(second.sessionNotes).toEqual({ summary: "", wentWell: "", improve: "", followUp: "" });
    });

    it("changes nothing in a dry run, and says what it would make", async () => {
      await anAdmin();
      const run = await admin(["catalog-import", fileWith("dry.json"), "--owner", "mira-gm", "--dry-run"]);
      expect(run.status, run.stderr).toBe(0);
      expect(run.stdout).toMatch(/would make a campaign "Fyren vid Kallvik", a draft ready campaign \(sv\)/);
      expect(run.stdout).toContain("dry run: rolled back, nothing changed");
      expect(await campaignCount()).toBe(0);
      expect((await db.select({ id: campaignItems.id }).from(campaignItems)).length).toBe(0);
    });

    it("finds the owner by user id or by email in any case, as the account command does", async () => {
      const owner = await newUser({ name: "Mira", email: "Mira.GM@example.org", isAdmin: true });
      const byEmail = await admin(["catalog-import", fileWith("email.json"), "--owner", "mira.gm@EXAMPLE.org", "--dry-run"]);
      expect(byEmail.status, byEmail.stderr).toBe(0);
      expect(byEmail.stdout).toContain(`(${owner})`);
      const byId = await admin(["catalog-import", fileWith("id.json"), "--owner", owner, "--dry-run"]);
      expect(byId.status, byId.stderr).toBe(0);
      expect(byId.stdout).toContain(`(${owner})`);
      expect(await campaignCount()).toBe(0);
    });

    it("refuses an owner who is no admin or no live account, and changes nothing", async () => {
      await newUser({ displayName: "player" });
      await newUser({ displayName: "gone-gm", isAdmin: true, deletedAt: new Date() });
      const path = fileWith("owner.json");
      for (const [owner, reason] of [
        ["player", '"player" is not an admin'],
        ["gone-gm", "no live account has the user id, email or username"],
        ["nobody", "no live account has the user id, email or username"],
        ["nobody@example.org", "no live account has the user id, email or username"],
        ["00000000-0000-4000-8000-000000000000", "no live account has the user id, email or username"],
      ]) {
        const run = await admin(["catalog-import", path, "--owner", owner]);
        expect(run.status, owner).toBe(1);
        expect(run.stderr, owner).toContain(reason);
      }
      expect(await campaignCount()).toBe(0);
    });

    it("refuses an invalid file as a whole, naming the problems, and changes nothing", async () => {
      await anAdmin();
      const path = fileWith("bad.json", (file) => {
        file.stash[0].kind = "dragon";
      });
      const run = await admin(["catalog-import", path, "--owner", "mira-gm"]);
      expect(run.status).toBe(1);
      expect(run.stderr).toContain("!! refused: the file does not pass the app's checks; nothing changed");
      expect(run.stderr).toMatch(/stash\[0\]\.kind: /);
      writeFileSync(join(files, "broken.json"), "{ not json");
      const broken = await admin(["catalog-import", join(files, "broken.json"), "--owner", "mira-gm"]);
      expect(broken.status).toBe(1);
      expect(broken.stderr).toContain("the file is not valid JSON");
      expect(await campaignCount()).toBe(0);
    });

    it("keeps to the session limit and the owner's data budget, as an import does", async () => {
      await anAdmin();
      const path = fileWith("limits.json");
      await db.delete(appSettings);
      try {
        await db.insert(appSettings).values({ id: 1, data: { limits: { sessionsPerCampaign: 1 } } });
        const sessions = await admin(["catalog-import", path, "--owner", "mira-gm"]);
        expect(sessions.status).toBe(1);
        expect(sessions.stderr).toContain("!! refused: The campaign has the most sessions it may have (1)");
        await db.update(appSettings).set({ data: { limits: { accountMb: 0 } } }).where(eq(appSettings.id, 1));
        const budget = await admin(["catalog-import", path, "--owner", "mira-gm"]);
        expect(budget.status).toBe(1);
        expect(budget.stderr).toContain("!! refused: This would make the account's data larger than it may be (at most 0 MB");
      } finally {
        await db.delete(appSettings);
      }
      expect(await campaignCount()).toBe(0);
    });

    it("refuses a missing --owner, a bad --lang and an unknown option", async () => {
      const path = fileWith("usage.json");
      expect((await admin(["catalog-import", path])).status).toBe(2);
      expect((await admin(["catalog-import", path, "--owner"])).status).toBe(2);
      expect((await admin(["catalog-import", path, "--owner", "a", "--colour", "red"])).status).toBe(2);
      const lang = await admin(["catalog-import", path, "--owner", "a", "--lang", "de"]);
      expect(lang.status).toBe(1);
      expect(lang.stderr).toContain("--lang must be one of sv, en");
    });
  });

  describe("delete-empty-account", () => {
    it("removes an account that owns nothing, with its sign-in rows", async () => {
      const id = await newUser({ email: "empty@example.invalid" });
      await db.insert(accounts).values({ userId: id, type: "oidc", provider: "keycloak", providerAccountId: "empty" });
      await db.insert(loginHistory).values({ userId: id, ipAddress: "192.0.2.9", success: true, method: "keycloak" });
      await db.insert(frontendErrors).values({ userId: id, message: "kept" });

      const dry = await admin(["delete-empty-account", id, "--dry-run"]);
      expect(dry.status).toBe(0);
      expect(await db.select().from(users).where(eq(users.id, id))).toHaveLength(1);

      const run = await admin(["delete-empty-account", id]);
      expect(run.status).toBe(0);
      expect(run.stdout).toContain("with sign-in links 1, sign-in sessions 0, login history 1");
      expect(await db.select().from(users).where(eq(users.id, id))).toEqual([]);
      expect(await db.select().from(loginHistory)).toEqual([]);
      const [kept] = await db.select().from(frontendErrors).where(eq(frontendErrors.message, "kept"));
      expect(kept.userId).toBeNull();
    });

    it("refuses an account with a character, a campaign, a membership or a session, in any state", async () => {
      const other = await newUser();
      const [{ id: theirs }] = await db.insert(campaigns).values({ userId: other, name: "Theirs" }).returning({ id: campaigns.id });
      const cases: [string, (id: string) => Promise<unknown>][] = [
        ["characters 1", (id) => db.insert(characters).values({ userId: id, name: "Old", data: {}, deletedAt: new Date() })],
        ["campaigns 1", (id) => db.insert(campaigns).values({ userId: id, name: "Trashed", deletedAt: new Date() })],
        ["memberships 1", (id) => db.insert(campaignPlayers).values({ campaignId: theirs, userId: id })],
        ["sessions 1", (id) => db.insert(gameSessions).values({ campaignId: theirs, userId: id, sessionNumber: 9, data: {} })],
      ];
      for (const [shown, add] of cases) {
        const id = await newUser();
        await add(id);
        const run = await admin(["delete-empty-account", id]);
        expect(run.status, shown).toBe(1);
        expect(run.stderr, shown).toContain(shown);
        expect(await db.select().from(users).where(eq(users.id, id)), shown).toHaveLength(1);
      }
      const dmOfItems = await newUser();
      const [{ id: camp }] = await db.insert(campaigns).values({ userId: dmOfItems, name: "Stash" }).returning({ id: campaigns.id });
      await db.insert(campaignItems).values({ campaignId: camp, kind: "equipment", data: { name: "Rope" } });
      const run = await admin(["delete-empty-account", dmOfItems]);
      expect(run.stderr).toContain("campaign items 1");
    });
  });

  describe("account", () => {
    it("shows the account's id, state and holdings and changes nothing", async () => {
      const id = await newUser({ email: "show@example.invalid", isAdmin: true });
      await db.insert(characters).values({ userId: id, name: "One", data: {} });
      const byEmail = await admin(["account", "show@example.invalid"]);
      expect(byEmail.status).toBe(0);
      expect(byEmail.stdout).toContain(`account ${id}: live`);
      expect(byEmail.stdout).toContain("admin yes, sign-in none");
      expect(byEmail.stdout).toContain("characters 1, campaigns 0, memberships 0, campaign items 0, sessions 0");
      expect(byEmail.stdout).not.toContain("show@example.invalid");
      expect((await admin(["account", id])).stdout).toContain(`account ${id}: live`);
    });

    it("finds an account that has no email by its username, so it can be removed without SQL", async () => {
      const id = await newUser({ displayName: "NoMail-Tester", email: null });
      const shown = await admin(["account", "nomail-tester"]);
      expect(shown.status).toBe(0);
      expect(shown.stdout).toContain(`account ${id}: live`);
      expect(shown.stdout).toContain("sign-in none");
      expect(shown.stdout).not.toContain("NoMail-Tester");
      expect((await admin(["account", "nobody-by-that-name"])).status).toBe(1);

      expect((await admin(["delete-empty-account", id])).status).toBe(0);
      expect(await db.select({ id: users.id }).from(users).where(eq(users.id, id))).toEqual([]);
    });
  });

  describe("remove-upload", () => {
    const env = { UPLOADS_DIR: uploads };
    const file = (rel: string): string => {
      const full = join(uploads, rel);
      mkdirSync(join(full, ".."), { recursive: true });
      writeFileSync(full, "webp");
      return full;
    };

    it("removes a portrait no row uses, given as the address the app shows", async () => {
      const full = file("images/character/2026-12/char-1-abc.webp");
      const dry = await admin(["remove-upload", "/api/media/images/character/2026-12/char-1-abc.webp", "--dry-run"], env);
      expect(dry.status).toBe(0);
      expect(dry.stdout).toContain("would be removed");
      expect(existsSync(full)).toBe(true);

      const run = await admin(["remove-upload", "/api/media/images/character/2026-12/char-1-abc.webp"], env);
      expect(run.status).toBe(0);
      expect(run.stdout).toContain("images/character/2026-12/char-1-abc.webp (4 bytes) is removed");
      expect(existsSync(full)).toBe(false);
    });

    it("refuses a file that a row uses, also a character in the trash or a wiki page", async () => {
      const portrait = file("images/character/2026-12/char-2-def.webp");
      const owner = await newUser();
      await db.insert(characters).values({ userId: owner, name: "Trashed", data: { avatarImage: "/uploads/images/character/2026-12/char-2-def.webp" }, deletedAt: new Date() });
      const run = await admin(["remove-upload", "images/character/2026-12/char-2-def.webp"], env);
      expect(run.status).toBe(1);
      expect(run.stderr).toContain("is still used by characters (1 row)");
      expect(existsSync(portrait)).toBe(true);

      const picture = file("wiki/wiki-1-ghi.webp");
      const [{ id: bookId }] = await db.insert(wikiBooks).values({ slug: "b", title: "B" }).returning({ id: wikiBooks.id });
      await db.insert(wikiPages).values({ bookId, slug: "p", title: "P", content: '<img src="/api/media/wiki/wiki-1-ghi.webp">' });
      const wiki = await admin(["remove-upload", "wiki/wiki-1-ghi.webp"], env);
      expect(wiki.status).toBe(1);
      expect(wiki.stderr).toContain("wiki_pages (1 row)");
      expect(existsSync(picture)).toBe(true);
    });

    it("refuses paths outside the portraits and wiki images, missing files and links", async () => {
      file("images/gallery/2025-09/art.webp");
      const outside = join(uploads, "..", `outside-${process.pid}.webp`);
      writeFileSync(outside, "x");
      mkdirSync(join(uploads, "wiki"), { recursive: true });
      symlinkSync(outside, join(uploads, "wiki", "link.webp"));
      try {
        for (const [arg, says] of [
          ["images/gallery/2025-09/art.webp", "only uploaded portraits and wiki images"],
          ["wiki/../../etc/passwd", "give a file's path"],
          ["images/character/../../../x.webp", "give a file's path"],
          ["/etc/passwd", "give a file's path"],
          ["wiki/nothing-here.webp", "there is no file"],
          ["wiki/link.webp", "is not a plain file"],
        ]) {
          const run = await admin(["remove-upload", arg], env);
          expect(run.status, arg).toBe(1);
          expect(run.stderr, arg).toContain(says);
        }
        expect(existsSync(outside)).toBe(true);
      } finally {
        rmSync(outside, { force: true });
      }
    });
  });

  describe("import-translations", () => {
    beforeAll(() => {
      execFileSync("npm", ["run", "--silent", "build:ops"], { cwd: ROOT, stdio: "pipe" });
    }, 120_000);
    const files = mkdtempSync(join(tmpdir(), "admin-translations-"));
    const noGameData = () => db.execute(sql`TRUNCATE system_data, system_data_translations`);
    beforeEach(noGameData);
    afterEach(noGameData);
    afterAll(() => rmSync(files, { recursive: true, force: true }));
    const file = (wiki: unknown, locale = "es"): string => {
      const path = join(files, "translations.json");
      writeFileSync(path, JSON.stringify({ locale, wiki }));
      return path;
    };
    const wolf = async (): Promise<number> => {
      const [{ id: bookId }] = await db.insert(wikiBooks).values({ slug: "bestiary", title: "Bestiary" }).returning({ id: wikiBooks.id });
      return (await db.insert(wikiPages).values({ bookId, slug: "wolf", title: "Wolf", content: "<p>Wolves.</p>" }).returning({ id: wikiPages.id }))[0].id;
    };
    const rows = () => db.select({ pageId: wikiTranslations.pageId, title: wikiTranslations.title, content: wikiTranslations.content, summary: wikiTranslations.summary }).from(wikiTranslations);
    const source = createHash("sha256").update("Wolf\n<p>Wolves.</p>").digest("hex");
    const texts = { "bestiary/wolf": { title: "Lobo", content: "<p>Los lobos.</p>", source } };

    it("shows in a dry run what it would do, then does it, says what is missing, and can run again", async () => {
      const id = await wolf();
      const dry = await admin(["import-translations", file(texts), "--dry-run"]);
      expect(dry.status, dry.stderr).toBe(0);
      expect(dry.stdout).toContain("would import the wiki's texts in es: 1 new, 0 changed, 0 as they were");
      expect(dry.stdout).toContain("dry run: rolled back, nothing changed");
      expect(await rows()).toEqual([]);

      const run = await admin(["import-translations", file(texts)]);
      expect(run.status, run.stderr).toBe(0);
      expect(run.stdout).toContain("imported the wiki's texts in es: 1 new");
      expect(run.stdout).toContain("1 of 2 books, chapters and pages are in es");
      expect(run.stdout).toContain("missing (shown in English): bestiary\n");
      expect(await rows()).toEqual([{ pageId: id, title: "Lobo", content: "<p>Los lobos.</p>", summary: "Los lobos." }]);

      const again = await admin(["import-translations", file(texts)]);
      expect(again.stdout).toContain("0 new, 0 changed, 1 as they were");
    });

    const dataFile = (data: unknown): string => {
      const path = join(files, "translations.json");
      writeFileSync(path, JSON.stringify({ locale: "es", data }));
      return path;
    };
    const stored = () => db.select({ kind: systemDataTranslations.kind, locale: systemDataTranslations.locale, texts: systemDataTranslations.texts }).from(systemDataTranslations);

    it("puts the game data's texts in place, adds to what is there, and says what is missing", async () => {
      const dry = await admin(["import-translations", dataFile({ races: { Dwarf: "Enano" } }), "--dry-run"]);
      expect(dry.stdout, dry.stderr).toContain("would import the game data's texts in es: 1 new, 0 changed, 0 as they were");
      expect(await stored()).toEqual([]);

      const run = await admin(["import-translations", dataFile({ races: { Dwarf: "Enano" } })]);
      expect(run.status, run.stderr).toBe(0);
      expect(run.stdout).toMatch(/races: 1 of \d+ texts are in es\n[> ]*missing \(shown in English\): "Human"/);
      expect(run.stdout).toMatch(/creatures: 0 of \d+ texts/);

      const more = await admin(["import-translations", dataFile({ races: { Dwarf: "Enana", Human: "Humano" }, classes: {} })]);
      expect(more.stdout).toContain("1 new, 1 changed, 0 as they were");
      expect(await stored()).toEqual([{ kind: "races", locale: "es", texts: { Dwarf: "Enana", Human: "Humano" } }]);
      const again = await admin(["import-translations", dataFile({ races: { Dwarf: "Enana", Human: "Humano" } })]);
      expect(again.stdout).toContain("0 new, 0 changed, 2 as they were");
    });

    it("refuses an unknown kind, an English text the live data does not have, and an empty text, and then writes nothing", async () => {
      await wolf();
      const kind = await admin(["import-translations", dataFile({ monsters: { Wolf: "Lobo" } })]);
      expect(kind.status).toBe(1);
      expect(kind.stderr).toContain("data > monsters: there is no such kind of game data");
      const empty = await admin(["import-translations", dataFile({ races: { Dwarf: " " } })]);
      expect(empty.stderr).toContain("is empty");
      expect((await admin(["import-translations", dataFile({ races: {} })])).stderr).toContain("the file holds no texts");

      // The live data is the stored one: a label an admin has changed has no translation any more.
      const races = structuredClone(activeSystem.races) as { data: Record<string, { labelEn?: string }> };
      races.data.Dwarf.labelEn = "Dwarf of the Deep";
      await db.insert(systemData).values({ system: activeSystem.id, kind: "races", data: races });
      const path = join(files, "translations.json");
      writeFileSync(path, JSON.stringify({ locale: "es", wiki: texts, data: { races: { Dwarf: "Enano", Human: "Humano" } } }));
      const old = await admin(["import-translations", path]);
      expect(old.status).toBe(1);
      expect(old.stderr).toContain('races > "Dwarf": the game data has no such English text to translate');
      expect(old.stderr).not.toContain('"Human"');
      expect(await stored()).toEqual([]);
      expect(await rows()).toEqual([]);
    });

    it("refuses the whole file, listing every problem, and takes no other argument", async () => {
      await wolf();
      const bad = await admin(["import-translations", file({ ...texts, "bestiary/nothing": { title: "Nada", source }, nowhere: { title: "Nada", source } })]);
      expect(bad.status).toBe(1);
      expect(bad.stderr).toContain("bestiary/nothing: there is no live book, chapter or page at this address");
      expect(bad.stderr).toContain("nowhere: there is no live");
      const language = await admin(["import-translations", file(texts, "sv")]);
      expect(language.status).toBe(1);
      expect(language.stderr).toContain("locale: must be one of es");
      expect((await admin(["import-translations", join(files, "none.json")])).stderr).toContain("there is no file");
      expect((await admin(["import-translations", file(texts), "x"])).status).toBe(2);
      expect(await rows()).toEqual([]);
    });
  });

  describe("wiki-image", () => {
    const env = { UPLOADS_DIR: uploads };
    const wikiDir = join(uploads, "wiki");
    const stored = (): string[] => (existsSync(wikiDir) ? readdirSync(wikiDir).filter((f) => /^wiki-\d+-[0-9a-f]{8}\.webp$/.test(f)) : []);
    const OLD_PAGE =
      '<p><a href="/uploads/images/gallery/2025-09/harbor.webp" target="_blank" rel="noopener"><img src="/uploads/images/gallery/2025-09/scaled-1680-/harbor.webp" alt="Harbor.webp"></a></p>\n<h2>The Quay</h2><p>A harbor. <img src="/uploads/images/gallery/2025-09/other.webp" alt="x"></p>';

    let folder = "";
    beforeEach(async () => {
      rmSync(wikiDir, { recursive: true, force: true });
      folder = mkdtempSync(join(tmpdir(), "admin-wiki-image-"));
      const sharp = (await import("sharp")).default;
      writeFileSync(join(folder, "harbor-v3.png"), await sharp({ create: { width: 3000, height: 2000, channels: 3, background: "#6a7b8c" } }).png().toBuffer());
      writeFileSync(join(folder, "gnomes-v3.png"), await sharp({ create: { width: 300, height: 200, channels: 3, background: "#8c7b6a" } }).png().toBuffer());
      writeFileSync(join(folder, "notes.png"), "not a picture");
    });
    afterEach(() => rmSync(folder, { recursive: true, force: true }));
    const manifest = (pages: unknown[]): void => writeFileSync(join(folder, "manifest.json"), JSON.stringify({ pages }));
    const book = async (slug: string): Promise<number> =>
      (await db.insert(wikiBooks).values({ slug, title: slug }).returning({ id: wikiBooks.id }))[0].id;
    const page = async (bookId: number, slug: string, content: string): Promise<number> =>
      (await db.insert(wikiPages).values({ bookId, slug, title: slug, content }).returning({ id: wikiPages.id }))[0].id;
    const contentOf = async (id: number): Promise<string> =>
      (await db.select({ c: wikiPages.content }).from(wikiPages).where(eq(wikiPages.id, id)))[0].c ?? "";

    it("swaps the picture and its link for a new WebP, as the editor stores one, and keeps the rest of the page", async () => {
      const world = await book("atlas");
      const id = await page(world, "harbor", OLD_PAGE);
      manifest([{ book: "atlas", page: "harbor", image: "harbor-v3.png", alt: 'Harbor, "the" bay & walls', replace: "harbor.webp" }]);

      const dry = await admin(["wiki-image", folder, "--dry-run"], env);
      expect(dry.status, dry.stderr).toBe(0);
      expect(dry.stdout).toContain("atlas/harbor");
      expect(dry.stdout).toContain("1 picture(s) and 1 link(s) swapped");
      expect(dry.stdout).toContain("dry run");
      expect(await contentOf(id)).toBe(OLD_PAGE);
      expect(stored()).toEqual([]);

      const run = await admin(["wiki-image", folder], env);
      expect(run.status, run.stderr).toBe(0);
      const [file] = stored();
      expect(file).toBeDefined();
      const url = `/api/media/wiki/${file}`;
      const content = await contentOf(id);
      expect(content).toBe(
        `<p><a href="${url}" target="_blank" rel="noopener"><img src="${url}" alt="Harbor, &quot;the&quot; bay &amp; walls"></a></p>\n<h2>The Quay</h2><p>A harbor. <img src="/uploads/images/gallery/2025-09/other.webp" alt="x"></p>`,
      );
      expect(run.stdout).toContain("was /uploads/images/gallery/2025-09/harbor.webp");
      expect(run.stdout).toContain("was /uploads/images/gallery/2025-09/scaled-1680-/harbor.webp");
      const sharp = (await import("sharp")).default;
      const meta = await sharp(readFileSync(join(wikiDir, file))).metadata();
      expect(meta.format).toBe("webp");
      expect(Math.max(meta.width ?? 0, meta.height ?? 0)).toBe(2400);
    });

    it("with full, shows the ordinary picture and links to a full-size copy", async () => {
      const world = await book("atlas");
      const id = await page(world, "harbor", OLD_PAGE);
      manifest([{ book: "atlas", page: "harbor", image: "harbor-v3.png", alt: "Harbor", replace: "harbor.webp", full: true }]);

      const run = await admin(["wiki-image", folder], env);
      expect(run.status, run.stderr).toBe(0);
      expect(run.stdout).toContain("links go to the full-size copy");
      const sharp = (await import("sharp")).default;
      const files = stored();
      expect(files).toHaveLength(2);
      const side = async (f: string): Promise<number> => {
        const meta = await sharp(readFileSync(join(wikiDir, f))).metadata();
        return Math.max(meta.width ?? 0, meta.height ?? 0);
      };
      const content = await contentOf(id);
      const src = /<img src="\/api\/media\/wiki\/([^"]+)"/.exec(content)?.[1] ?? "";
      const href = /<a href="\/api\/media\/wiki\/([^"]+)"/.exec(content)?.[1] ?? "";
      expect(files).toContain(src);
      expect(files).toContain(href);
      expect(src).not.toBe(href);
      expect(await side(src)).toBe(2400);
      expect(await side(href)).toBe(3000);
    });

    it("refuses a full that is not true or false", async () => {
      const world = await book("atlas");
      await page(world, "harbor", OLD_PAGE);
      manifest([{ book: "atlas", page: "harbor", image: "harbor-v3.png", alt: "Harbor", replace: "harbor.webp", full: "yes" }]);
      const run = await admin(["wiki-image", folder], env);
      expect(run.status).not.toBe(0);
      expect(run.stderr).toContain("full must be true or false");
      expect(stored()).toEqual([]);
    });

    it("puts a picture first on a page that has none, and refuses that on a page with one", async () => {
      const races = await book("peoples");
      const id = await page(races, "gnomes", "<h2>Gnomes</h2><p>Between two worlds.</p>");
      manifest([{ book: "peoples", page: "gnomes", image: "gnomes-v3.png", alt: "Gnomes" }]);
      const run = await admin(["wiki-image", folder], env);
      expect(run.status, run.stderr).toBe(0);
      const [file] = stored();
      const url = `/api/media/wiki/${file}`;
      expect(await contentOf(id)).toBe(
        `<p><a href="${url}" target="_blank" rel="noopener"><img src="${url}" alt="Gnomes"></a></p>\n<h2>Gnomes</h2><p>Between two worlds.</p>`,
      );

      const again = await admin(["wiki-image", folder], env);
      expect(again.status).toBe(1);
      expect(again.stderr).toContain("has a picture already");
      expect(stored()).toHaveLength(1);
    });

    it("swaps the picture in a further language's version too, which stays up to date with the English", async () => {
      const { wikiSourceHash } = await import("@/lib/db/queries/wiki-translations");
      const world = await book("atlas");
      const id = await page(world, "harbor", OLD_PAGE);
      const es = '<p>Un puerto. <img src="/uploads/images/gallery/2025-09/harbor.webp" alt="El puerto"></p>';
      await db.insert(wikiTranslations).values({ kind: "page", pageId: id, locale: "es", title: "El puerto", content: es, sourceHash: wikiSourceHash("harbor", OLD_PAGE) });
      manifest([{ book: "atlas", page: "harbor", image: "harbor-v3.png", alt: "Harbor", replace: "harbor.webp" }]);
      const run = await admin(["wiki-image", folder], env);
      expect(run.status, run.stderr).toBe(0);
      expect(run.stdout).toContain("version in es: 1 picture(s) and 0 link(s) swapped");
      const [row] = await db.select().from(wikiTranslations);
      expect(row.content).toBe(`<p>Un puerto. <img src="/api/media/wiki/${stored()[0]}" alt="El puerto"></p>`);
      expect(row.sourceHash).toBe(wikiSourceHash("harbor", await contentOf(id)));
    });

    it("keeps a further language's version when the picture is in a spoiler block", async () => {
      const world = await book("atlas");
      const secret = (words: string): string => `<div class="spoiler"><p>${words} <img src="/uploads/images/gallery/2025-09/harbor.webp" alt="x"></p></div>`;
      const id = await page(world, "harbor", secret("A harbor."));
      await db.insert(wikiTranslations).values({ kind: "page", pageId: id, locale: "es", title: "El puerto", content: secret("Un puerto."), sourceHash: "x" });
      manifest([{ book: "atlas", page: "harbor", image: "harbor-v3.png", alt: "Harbor", replace: "harbor.webp" }]);
      const run = await admin(["wiki-image", folder], env);
      expect(run.status, run.stderr).toBe(0);
      expect((await db.select().from(wikiTranslations)).map((t) => t.content)).toEqual([expect.stringContaining(`Un puerto. <img src="/api/media/wiki/${stored()[0]}"`)]);
    });

    it("swaps the picture in the Swedish version too, and adds a new one to both versions", async () => {
      const world = await book("atlas");
      const svPage = '<p>En hamn. <img src="/uploads/images/gallery/2025-09/harbor.webp" alt="Hamnen"></p>';
      const id = (await db.insert(wikiPages).values({ bookId: world, slug: "harbor", title: "harbor", content: OLD_PAGE, titleSv: "Hamnen", contentSv: svPage }).returning({ id: wikiPages.id }))[0].id;
      manifest([{ book: "atlas", page: "harbor", image: "harbor-v3.png", alt: "Harbor", replace: "harbor.webp" }]);
      const run = await admin(["wiki-image", folder], env);
      expect(run.status, run.stderr).toBe(0);
      const url = `/api/media/wiki/${stored()[0]}`;
      const [row] = await db.select({ sv: wikiPages.contentSv }).from(wikiPages).where(eq(wikiPages.id, id));
      // The Swedish version keeps its own alt text: the manifest's alt is English.
      expect(row.sv).toBe(`<p>En hamn. <img src="${url}" alt="Hamnen"></p>`);
      expect(run.stdout).toContain("Swedish version: 1 picture(s) and 0 link(s) swapped");

      // With altSv the Swedish version gets that, and the English one still gets alt.
      manifest([{ book: "atlas", page: "harbor", image: "harbor-v3.png", alt: "Harbor view", altSv: "Hamnens utsikt", replace: stored()[0] }]);
      const again = await admin(["wiki-image", folder], env);
      expect(again.status, again.stderr).toBe(0);
      const [swapped] = await db.select({ en: wikiPages.content, sv: wikiPages.contentSv }).from(wikiPages).where(eq(wikiPages.id, id));
      expect(swapped.sv).toMatch(/^<p>En hamn\. <img src="\/api\/media\/wiki\/[^"]+" alt="Hamnens utsikt"><\/p>$/);
      expect(swapped.en).toContain('alt="Harbor view"');
      expect(swapped.en).not.toContain("Hamnen");

      // A new picture goes first in both versions; a Swedish version with a picture refuses it.
      const races = await book("peoples");
      const both = (await db.insert(wikiPages).values({ bookId: races, slug: "gnomes", title: "gnomes", content: "<p>Between.</p>", titleSv: "Gnomer", contentSv: "<p>Mellan.</p>" }).returning({ id: wikiPages.id }))[0].id;
      await db.insert(wikiPages).values({ bookId: races, slug: "elves", title: "elves", content: "<p>No picture.</p>", titleSv: "Alver", contentSv: svPage });
      manifest([{ book: "peoples", page: "gnomes", image: "gnomes-v3.png", alt: "Gnomes" }]);
      expect((await admin(["wiki-image", folder], env)).status).toBe(0);
      const [added] = await db.select({ en: wikiPages.content, sv: wikiPages.contentSv }).from(wikiPages).where(eq(wikiPages.id, both));
      const newUrl = added.en?.match(/src="([^"]+)"/)?.[1];
      expect(added.sv).toBe(`<p><a href="${newUrl}" target="_blank" rel="noopener"><img src="${newUrl}" alt="Gnomes"></a></p>\n<p>Mellan.</p>`);
      manifest([{ book: "peoples", page: "elves", image: "gnomes-v3.png", alt: "Elves" }]);
      const refused = await admin(["wiki-image", folder], env);
      expect(refused.status).toBe(1);
      expect(refused.stderr).toContain("peoples/elves (Swedish version) has a picture already");
    });

    it("changes no page and leaves no file when one page in the manifest is refused", async () => {
      const world = await book("atlas");
      const id = await page(world, "harbor", OLD_PAGE);
      await page(world, "millbrook", "<p>No picture here.</p>");
      for (const [pages, says] of [
        [[{ book: "atlas", page: "harbor", image: "harbor-v3.png", alt: "Harbor", replace: "harbor.webp" }, { book: "atlas", page: "nowhere", image: "harbor-v3.png", alt: "X", replace: "x.webp" }], "there is no live page atlas/nowhere"],
        [[{ book: "atlas", page: "harbor", image: "harbor-v3.png", alt: "Harbor", replace: "harbor.webp" }, { book: "atlas", page: "millbrook", image: "harbor-v3.png", alt: "R", replace: "millbrook.webp" }], "shows no uploaded picture named millbrook.webp"],
      ] as const) {
        manifest([...pages]);
        const run = await admin(["wiki-image", folder], env);
        expect(run.status).toBe(1);
        expect(run.stderr).toContain(says);
        expect(await contentOf(id)).toBe(OLD_PAGE);
        expect(stored()).toEqual([]);
      }
    });

    it("removes the files it wrote when a page fails to change after they are written", async () => {
      const world = await book("atlas");
      const id = await page(world, "harbor", OLD_PAGE);
      const second = await page(world, "millbrook", '<img src="/uploads/images/gallery/2025-09/millbrook.webp" alt="R">');
      await db.execute(sql.raw(`
        CREATE FUNCTION admin_test_refuse() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN IF NEW.id = ${second} THEN RAISE EXCEPTION 'refused by the test'; END IF; RETURN NEW; END $$;
        CREATE TRIGGER admin_test_refuse BEFORE UPDATE ON wiki_pages FOR EACH ROW EXECUTE FUNCTION admin_test_refuse();
      `));
      try {
        manifest([
          { book: "atlas", page: "harbor", image: "harbor-v3.png", alt: "Harbor", replace: "harbor.webp" },
          { book: "atlas", page: "millbrook", image: "gnomes-v3.png", alt: "Millbrook", replace: "millbrook.webp" },
        ]);
        const run = await admin(["wiki-image", folder], env);
        expect(run.status).toBe(1);
        expect(run.stderr).toContain("refused by the test");
        expect(await contentOf(id)).toBe(OLD_PAGE);
        expect(stored()).toEqual([]);
      } finally {
        await db.execute(sql.raw("DROP TRIGGER admin_test_refuse ON wiki_pages; DROP FUNCTION admin_test_refuse();"));
      }
    });

    it("refuses a bad manifest and files that are not pictures in the folder", async () => {
      const world = await book("atlas");
      await page(world, "harbor", OLD_PAGE);
      const ok = { book: "atlas", page: "harbor", image: "harbor-v3.png", alt: "Harbor", replace: "harbor.webp" };
      symlinkSync(join(folder, "harbor-v3.png"), join(folder, "link.png"));
      for (const [pages, says] of [
        [[{ ...ok, image: "../harbor-v3.png" }], "image must be a picture's file name"],
        [[{ ...ok, image: "notes.png" }], "notes.png is not a picture"],
        [[{ ...ok, image: "missing.png" }], "there is no picture missing.png"],
        [[{ ...ok, image: "link.png" }], "link.png is not a plain file"],
        [[{ ...ok, replace: "../../x.webp" }], "replace must be the current picture's file name"],
        [[{ ...ok, alt: "" }], "alt must be a description"],
        [[{ ...ok, alt: "two\nlines" }], "alt must be a description"],
        [[{ ...ok, book: "The World" }], "book is not a book's address"],
        [[{ ...ok, extra: 1 }], "unknown fields: extra"],
        [[ok, ok], "is in the manifest twice"],
        [[], "at least one page"],
      ] as const) {
        manifest([...pages]);
        const run = await admin(["wiki-image", folder], env);
        expect(run.status, JSON.stringify(pages)).toBe(1);
        expect(run.stderr, JSON.stringify(pages)).toContain(says);
      }
      rmSync(join(folder, "manifest.json"));
      const none = await admin(["wiki-image", folder], env);
      expect(none.status).toBe(1);
      expect(none.stderr).toContain("there is no manifest.json");
      expect(stored()).toEqual([]);
    });
  });

  describe("keycloak-delete-account", () => {
    beforeEach(() => db.execute(sql`TRUNCATE app_settings`));

    it("turns the setting on and off as /settings-admin does, keeping the other settings", async () => {
      const { getSettings, setSettings } = await import("@/lib/db/queries/app-settings");
      expect((await admin(["keycloak-delete-account", "on"])).status).toBe(0);
      expect((await getSettings()).keycloakDeleteAccount).toBe(true);
      // Stored as an object, as the app stores it, not as a jsonb string that only Drizzle would read.
      const [stored] = Array.from(await db.execute(sql`SELECT jsonb_typeof(data) AS t, data->>'keycloakDeleteAccount' AS v FROM app_settings`)) as { t: string; v: string }[];
      expect(stored).toEqual({ t: "object", v: "true" });

      await setSettings({ contactEmail: "contact@example.invalid" });
      const again = await admin(["keycloak-delete-account", "on"]);
      expect(again.status).toBe(0);
      expect(again.stdout).toContain("on already; nothing to change");

      const off = await admin(["keycloak-delete-account", "off"]);
      expect(off.status).toBe(0);
      expect(off.stdout).toContain("keycloakDeleteAccount is off");
      const after = await getSettings();
      expect(after.keycloakDeleteAccount).toBe(false);
      expect(after.contactEmail).toBe("contact@example.invalid");
    });

    it("says off is the default with no settings row, and a dry run changes nothing", async () => {
      const { getSettings } = await import("@/lib/db/queries/app-settings");
      expect((await admin(["keycloak-delete-account", "off"])).stdout).toContain("off already; nothing to change");
      const dry = await admin(["keycloak-delete-account", "on", "--dry-run"]);
      expect(dry.status).toBe(0);
      expect(dry.stdout).toContain("dry run: rolled back, nothing changed");
      expect((await getSettings()).keycloakDeleteAccount).toBe(false);
      const [{ n }] = Array.from(await db.execute(sql`SELECT count(*)::int AS n FROM app_settings`)) as { n: number }[];
      expect(n).toBe(0);
    });

    it("refuses anything but on or off", async () => {
      const r = await admin(["keycloak-delete-account", "yes"]);
      expect(r.status).toBe(1);
      expect(r.stderr).toContain("give on or off");
    });
  });

  it("refuses an unknown command and a missing argument with a usage error", async () => {
    expect((await admin(["drop-everything", "x"])).status).toBe(2);
    expect((await admin(["make-admin"])).status).toBe(2);
    expect((await admin(["make-admin", "a@b.c", "extra"])).status).toBe(2);
  });
});
