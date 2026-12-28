import "@/systems/server-seed";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { activateLiveSystem } from "@/systems/load";
import { HttpError } from "@/lib/api/http-error";
import { parseCatalogFile } from "@/lib/campaign/catalog-file";
import { importCatalogFile, type CatalogFileImport, type CatalogFileRefusal } from "@/lib/db/queries/ready-campaigns";
import { CatalogLangSchema } from "@/lib/schemas/ready-campaign";

// The operator command catalog-import (scripts/admin.mjs):
// a campaign file becomes a draft ready campaign of an admin. admin.mjs is
// plain JavaScript in the app image, so this module and what it imports (the
// schemas, the query) are bundled for it at build time (npm run build:ops,
// scripts/catalog-import.bundle.mjs); the packages stay external and load
// from the image's node_modules. It reads DATABASE_URL, as the app does.

/** What the command did or would do, as lines for the operator; or why it changed nothing. */
export type CatalogImportOutcome = { ok: true; lines: string[] } | { ok: false; refusal: string; details?: string[] };

export type CatalogImportRequest = {
  /** The file's text. */
  text: string;
  /** The owner: a user id, an email or a username (email and username in any case), as the account command takes. */
  owner: string;
  lang: string;
  dryRun: boolean;
};

/** A user id, as admin.mjs takes one. */
const OWNER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** As admin.mjs: a lock the app holds is waited for this long, then the command gives up. */
const LOCK_TIMEOUT_MS = 10_000;

const OWNER_REFUSALS: Record<CatalogFileRefusal, (owner: string) => string> = {
  missing: (owner) => `no live account has the user id, email or username ${JSON.stringify(owner)}`,
  notAdmin: (owner) => `${JSON.stringify(owner)} is not an admin: only an admin's campaigns are in the catalog (make-admin first)`,
};

/** Thrown at the end of a dry run, to roll the transaction back. */
class DryRun extends Error {}

/** Thrown to roll back with a refusal. */
class Refused extends Error {}

function report(done: CatalogFileImport, name: string, lang: string, owner: string, ownerId: string, trashed: number, dryRun: boolean): string[] {
  const stash = Object.entries(done.stash)
    .filter(([, n]) => n > 0)
    .map(([kind, n]) => `${kind} ${n}`)
    .join(", ");
  return [
    `${dryRun ? "would make a campaign" : `made campaign ${done.campaignId}`} ${JSON.stringify(name)}, a draft ready campaign (${lang}) of ${owner} (${ownerId})`,
    `  sessions ${done.sessions}${done.sessions > 0 ? ` (numbered 1 to ${done.sessions}, planned)` : ""}; stash entries ${Object.values(done.stash).reduce((a, b) => a + b, 0)}${stash ? ` (${stash})` : ""}`,
    ...(trashed > 0 ? [`  sessions in the file's trash, left out: ${trashed}`] : []),
    done.dropped.length > 0
      ? `  references to stash ids not in the file, cleared: ${done.dropped.join(", ")}`
      : "  references to stash ids not in the file: none",
  ];
}

/** Runs the command in one transaction; a dry run rolls it back. Closes the database client when done. */
export async function runCatalogImport(req: CatalogImportRequest): Promise<CatalogImportOutcome> {
  try {
    const lang = CatalogLangSchema.safeParse(req.lang);
    if (!lang.success) return { ok: false, refusal: `--lang must be one of ${CatalogLangSchema.options.join(", ")}` };
    // Checked against the live game system, as a route checks a save (withApi).
    await activateLiveSystem();
    const parsed = parseCatalogFile(req.text);
    if (!parsed.ok) return { ok: false, refusal: "the file does not pass the app's checks; nothing changed", details: parsed.problems };
    const file = parsed.file;

    let lines: string[] = [];
    try {
      await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT set_config('lock_timeout', ${String(LOCK_TIMEOUT_MS)}, true)`);
        const by = OWNER_ID.test(req.owner) ? sql`id = ${req.owner}::uuid` : req.owner.includes("@") ? sql`lower(email) = lower(${req.owner})` : sql`lower(username) = lower(${req.owner})`;
        const owners = Array.from(await tx.execute<{ id: string; username: string | null }>(sql`
          SELECT id, username FROM users WHERE ${by} AND deleted_at IS NULL
        `));
        if (owners.length === 0) throw new Refused(OWNER_REFUSALS.missing(req.owner));
        if (owners.length > 1) throw new Refused(`${owners.length} live accounts match ${JSON.stringify(req.owner)} in different case; give the user id (the account command shows it)`);
        const [owner] = owners;
        const done = await importCatalogFile(tx, file, owner.id, lang.data);
        if ("refused" in done) throw new Refused(OWNER_REFUSALS[done.refused](owner.username ?? req.owner));
        lines = report(done, file.campaign.name, lang.data, owner.username ?? req.owner, owner.id, file.trashedSessions, req.dryRun);
        if (req.dryRun) throw new DryRun();
      });
    } catch (err) {
      if (err instanceof DryRun) return { ok: true, lines: [...lines, "dry run: rolled back, nothing changed"] };
      if (err instanceof Refused) return { ok: false, refusal: err.message };
      // A limit, the field size or the data budget: the app's own refusal.
      if (err instanceof HttpError) return { ok: false, refusal: err.message };
      throw err;
    }
    return { ok: true, lines: [...lines, "  check it, set the language and publish it in Publicerade kampanjer"] };
  } finally {
    await db.$client.end({ timeout: 5 });
  }
}
