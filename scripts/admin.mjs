#!/usr/bin/env node
// The operator's commands for accounts and content, for what the app has no
// page for. Run in the app's image against one database:
//
//   node scripts/admin.mjs <command> <argument> [--dry-run]
//
//   account <email|user-id|username> shows an account's id, state and what it owns; changes nothing
//   make-admin <email>              gives a live account admin (game system and wiki editors)
//   revoke-admin <email>            takes admin away again
//   anonymize-account <user-id>     deletes an account exactly as Settings does (anonymizes it)
//   trash-campaign <campaign-id>    puts a campaign in the trash exactly as its DM does
//   campaign-to-catalog <campaign-id> makes an admin's campaign without players a draft
//                                   ready campaign (Publicerade kampanjer), as its overview does
//   delete-empty-account <user-id>  removes an account that owns nothing, sign-in rows included
//   remove-upload <path>            removes an uploaded portrait or wiki image that no row uses
//   wiki-image <folder>             puts new pictures on wiki pages, as the wiki editor's upload
//                                   and Image button do, from <folder>/manifest.json (see wikiImage)
//   catalog-import <file.json> --owner <user-id|email|username> [--lang sv|en|es]
//                                   makes a campaign file (an exported campaign) a new draft ready
//                                   campaign of an admin (see catalogImport)
//   import-translations <file.json> puts the wiki's and the game data's texts in a further language (es)
//                                   in place (see importTranslations)
//   keycloak-delete-account <on|off> turns the app setting keycloakDeleteAccount on or off
//                                   (what /settings-admin does, for an operator with no admin
//                                   session in that environment)
//
// Reads DATABASE_URL; remove-upload and wiki-image work in UPLOADS_DIR
// (default public/uploads, as the app). Each command is one transaction that checks
// what it finds before it changes anything and says what it changed. With
// --dry-run the command runs and is rolled back: it prints what it would do
// and changes nothing. The SQL for deleting an account and trashing a
// campaign is the app's own (src/lib/db/shared-ops.mjs).
//
// Exits 0 when done or when there was nothing to change, 1 when the command
// refused or failed, 2 on a usage error.

import { lstat, mkdir, readFile, realpath, unlink, writeFile } from "node:fs/promises";
import { join, posix, sep } from "node:path";
import postgres from "postgres";
import {
  CATALOG_DEFAULT_LANG,
  REMOVABLE_UPLOAD_DIRS,
  anonymizeAccount,
  moveCampaignToCatalog,
  trashCampaign,
  uploadReferences,
} from "../src/lib/db/shared-ops.mjs";
import {
  ACCEPTED_FORMATS,
  MAX_INPUT_PIXELS,
  WIKI_FULL_IMAGE_DIMENSION,
  WIKI_FULL_INPUT_PIXELS,
  WIKI_IMAGE_DIMENSION,
  WIKI_IMAGE_DIR,
  encodeWebp,
  wikiImageName,
  wikiImageUrl,
} from "../src/lib/uploads/webp.mjs";
import sharp from "sharp";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+$/;

// As scripts/migrate.mjs: a command that waits for a lock a player's save
// holds gives up after a few seconds instead of queueing the app behind it.
const LOCK_TIMEOUT_MS = 10_000;
const STATEMENT_TIMEOUT_MS = 60_000;
const IDLE_IN_TRANSACTION_TIMEOUT_MS = 60_000;

/** The command was refused: nothing was changed. */
class Refusal extends Error {}
/** Thrown at the end of a dry run, to roll the transaction back. */
class DryRun extends Error {}

const USAGE = `usage: node scripts/admin.mjs <command> <argument> [--dry-run]
  account <email|user-id|username>
  make-admin <email>
  revoke-admin <email>
  anonymize-account <user-id>
  trash-campaign <campaign-id>
  campaign-to-catalog <campaign-id>
  delete-empty-account <user-id>
  remove-upload <path under the uploads folder>
  wiki-image <folder with manifest.json and the pictures>
  catalog-import <file.json> --owner <user-id|email|username> [--lang sv|en|es]
  import-translations <file.json>
  keycloak-delete-account <on|off>`;

function usage(message) {
  console.error(`!! ${message}\n${USAGE}`);
  process.exit(2);
}

const say = (line) => console.log(`>> ${line}`);

function email(arg) {
  if (!EMAIL.test(arg)) throw new Refusal("that is not an email address");
  return arg;
}

function userId(arg) {
  if (!UUID.test(arg)) throw new Refusal("a user id is a uuid (see the account command)");
  return arg.toLowerCase();
}

function campaignId(arg) {
  if (!/^[1-9][0-9]{0,9}$/.test(arg) || Number(arg) > 2_147_483_647) throw new Refusal("a campaign id is a positive whole number");
  return Number(arg);
}

/** The one live account with the email (any case), locked for the transaction. */
async function liveAccountByEmail(tx, address) {
  const rows = await tx`
    SELECT id, is_admin FROM users WHERE lower(email) = lower(${address}) AND deleted_at IS NULL FOR UPDATE
  `;
  if (rows.length === 0) throw new Refusal("no live account has that email");
  if (rows.length > 1) throw new Refusal(`${rows.length} live accounts have that email in different case; the account command lists them`);
  return rows[0];
}

/** The account with the id, locked for the transaction. */
async function accountById(tx, id) {
  const [row] = await tx`SELECT id, email, is_admin, deleted_at FROM users WHERE id = ${id} FOR UPDATE`;
  if (!row) throw new Refusal(`no account has the id ${id}`);
  return row;
}

/** Fails the transaction unless the statement changed exactly `expected` rows. */
function changed(result, expected, what) {
  if (result.count !== expected) {
    throw new Error(`${what} changed ${result.count} rows, expected ${expected}; rolled back, nothing changed`);
  }
}

async function adminCount(tx) {
  const [{ n }] = await tx`SELECT count(*)::int AS n FROM users WHERE is_admin AND deleted_at IS NULL`;
  return n;
}

/** What an account owns and takes part in, in any state (trashed included). */
async function holdings(tx, id) {
  const [row] = await tx`
    SELECT
      (SELECT count(*)::int FROM characters WHERE user_id = ${id}) AS characters,
      (SELECT count(*)::int FROM campaigns WHERE user_id = ${id}) AS campaigns,
      (SELECT count(*)::int FROM campaign_players WHERE user_id = ${id}) AS memberships,
      (SELECT count(*)::int FROM campaign_items i JOIN campaigns c ON c.id = i.campaign_id WHERE c.user_id = ${id}) AS campaign_items,
      (SELECT count(*)::int FROM game_sessions WHERE user_id = ${id}) AS sessions
  `;
  return row;
}

const describe = (counts) =>
  Object.entries(counts)
    .map(([k, v]) => `${k.replace("_", " ")} ${v}`)
    .join(", ");

/** Why moveCampaignToCatalog moved nothing, as the operator reads it. */
const CATALOG_REFUSALS = {
  missing: (id) => `no campaign has the id ${id}`,
  trashed: (id) => `campaign ${id} is in the trash`,
  already: (id) => `campaign ${id} is a ready campaign already`,
  notAdmin: (id) => `the DM of campaign ${id} is not a live admin: make-admin first, or pick an admin's campaign`,
  players: (id) => `campaign ${id} has players: a ready campaign is never played, so only a campaign without players can become one`,
  characters: (id) => `campaign ${id} has characters in it: only a campaign without characters can become a ready campaign`,
};

const COMMANDS = {
  async account(tx, arg) {
    // An account that signed up with a username can have no email, so
    // anything that is neither a uuid nor an email is taken as a username.
    const where = UUID.test(arg)
      ? tx`id = ${arg.toLowerCase()}`
      : arg.includes("@")
        ? tx`lower(email) = lower(${email(arg)})`
        : tx`lower(username) = lower(${arg})`;
    const rows = await tx`
      SELECT id, is_admin, created_at::text AS created_at, deleted_at::text AS deleted_at,
        (SELECT coalesce(string_agg(DISTINCT provider, ', '), '') FROM accounts a WHERE a."userId" = users.id) AS sign_in
      FROM users WHERE ${where} ORDER BY created_at
    `;
    if (rows.length === 0) throw new Refusal("no account matches");
    for (const r of rows) {
      const state = r.deleted_at ? `deleted ${r.deleted_at}` : "live";
      say(`account ${r.id}: ${state}, created ${r.created_at}, admin ${r.is_admin ? "yes" : "no"}, sign-in ${r.sign_in || "none"}`);
      say(`  ${describe(await holdings(tx, r.id))}`);
    }
    return false;
  },

  async "make-admin"(tx, arg) {
    const user = await liveAccountByEmail(tx, email(arg));
    if (user.is_admin) {
      say(`account ${user.id} is an admin already; nothing to change`);
      return false;
    }
    changed(await tx`UPDATE users SET is_admin = true WHERE id = ${user.id} AND NOT is_admin`, 1, "make-admin");
    say(`account ${user.id} is an admin (admins now: ${await adminCount(tx)})`);
    return true;
  },

  async "revoke-admin"(tx, arg) {
    const user = await liveAccountByEmail(tx, email(arg));
    if (!user.is_admin) {
      say(`account ${user.id} is no admin; nothing to change`);
      return false;
    }
    changed(await tx`UPDATE users SET is_admin = false WHERE id = ${user.id} AND is_admin`, 1, "revoke-admin");
    say(`account ${user.id} is no longer an admin (admins now: ${await adminCount(tx)})`);
    return true;
  },

  async "keycloak-delete-account"(tx, arg) {
    if (arg !== "on" && arg !== "off") throw new Refusal("give on or off");
    const want = arg === "on";
    // The settings row, locked; a missing row or key is the default, off
    // (getSettings in src/lib/db/queries/app-settings.ts).
    const [row] = await tx`SELECT data FROM app_settings WHERE id = 1 FOR UPDATE`;
    if ((row?.data?.keycloakDeleteAccount === true) === want) {
      say(`keycloakDeleteAccount is ${arg} already; nothing to change`);
      return false;
    }
    // The same one-statement merge as the app's setSettings: the other keys
    // stay. tx.json sends an object; a JSON string cast to jsonb would be
    // stored as a jsonb string, not an object.
    const patch = tx.json({ keycloakDeleteAccount: want });
    changed(
      await tx`
        INSERT INTO app_settings (id, data) VALUES (1, ${patch})
        ON CONFLICT (id) DO UPDATE SET data = app_settings.data || ${patch}, updated_at = now()
      `,
      1,
      "keycloak-delete-account",
    );
    say(`keycloakDeleteAccount is ${arg}: ${want
      ? "deleting an account goes on to Keycloak's delete step"
      : "deleting an account ends on /account-deleted, which says the sign-in remains"}`);
    return true;
  },

  async "anonymize-account"(tx, arg) {
    const user = await accountById(tx, userId(arg));
    if (user.deleted_at) throw new Refusal(`account ${user.id} is deleted already`);
    const done = await anonymizeAccount(tx, user.id);
    const [after] = await tx`SELECT email, deleted_at FROM users WHERE id = ${user.id}`;
    if (!after.deleted_at || after.email !== null) throw new Error("the account was not anonymized; rolled back, nothing changed");
    say(`account ${user.id} is deleted (anonymized)`);
    say(`  own campaigns to the trash: ${done.campaigns.length ? done.campaigns.join(", ") : "none"}`);
    say(`  characters to the trash: ${done.characters}; memberships removed: ${done.memberships}`);
    if (done.providers.length) {
      say(`  the login at ${done.providers.join(", ")} remains: disable or delete it there too`);
    }
    return true;
  },

  async "trash-campaign"(tx, arg) {
    const id = campaignId(arg);
    const [campaign] = await tx`SELECT id, deleted_at FROM campaigns WHERE id = ${id} FOR UPDATE`;
    if (!campaign) throw new Refusal(`no campaign has the id ${id}`);
    if (campaign.deleted_at) throw new Refusal(`campaign ${id} is in the trash already`);
    const done = await trashCampaign(tx, id, null);
    if (!done) throw new Error(`campaign ${id} did not go to the trash; rolled back, nothing changed`);
    say(`campaign ${id} ${JSON.stringify(done.name)} (DM ${done.userId}) is in the trash with ${done.sessions} session(s)`);
    say("  its DM can restore it from the trash until the trash is emptied");
    return true;
  },

  async "campaign-to-catalog"(tx, arg) {
    const id = campaignId(arg);
    const done = await moveCampaignToCatalog(tx, id, null, CATALOG_DEFAULT_LANG);
    if ("refused" in done) throw new Refusal(CATALOG_REFUSALS[done.refused](id));
    say(`campaign ${id} ${JSON.stringify(done.name)} (DM ${done.userId}) is a draft ready campaign (${CATALOG_DEFAULT_LANG}) with ${done.sessions} session(s)`);
    say("  set the language and publish it in Publicerade kampanjer");
    return true;
  },

  async "delete-empty-account"(tx, arg) {
    const user = await accountById(tx, userId(arg));
    const counts = await holdings(tx, user.id);
    const held = Object.entries(counts).filter(([, n]) => n > 0);
    if (held.length) {
      throw new Refusal(`account ${user.id} is not empty (${describe(Object.fromEntries(held))}); anonymize-account deletes an account that has data`);
    }
    const tokens = user.email
      ? await tx`DELETE FROM verification_tokens WHERE lower(identifier) = lower(${user.email})`
      : { count: 0 };
    const links = await tx`DELETE FROM accounts WHERE "userId" = ${user.id}`;
    const sessions = await tx`DELETE FROM auth_sessions WHERE "userId" = ${user.id}`;
    const logins = await tx`DELETE FROM login_history WHERE user_id = ${user.id}`;
    const bans = await tx`DELETE FROM campaign_bans WHERE user_id = ${user.id}`;
    // Error reports and the rules history keep their rows without the user
    // (their foreign keys set it to null).
    changed(await tx`DELETE FROM users WHERE id = ${user.id}`, 1, "delete-empty-account");
    say(`account ${user.id} is removed`);
    say(`  with sign-in links ${links.count}, sign-in sessions ${sessions.count}, login history ${logins.count}, exclusions ${bans.count}, email tokens ${tokens.count}`);
    return true;
  },
};

/**
 * The path under the uploads folder, from the path itself or from the
 * address the app shows (/api/media/<path>, /uploads/<path>). Refuses
 * anything outside the folders players and wiki editors upload to.
 */
function uploadPath(arg) {
  let path = arg.trim().replace(/^https?:\/\/[^/]+/, "").replace(/[?#].*$/, "");
  path = path.replace(/^\/?(?:api\/media|uploads)\//, "");
  try {
    path = decodeURIComponent(path);
  } catch {
    throw new Refusal("the path has a broken %-escape");
  }
  const normal = posix.normalize(path);
  if (normal.startsWith("/") || normal.split("/").includes("..") || normal.endsWith("/")) {
    throw new Refusal("give a file's path inside the uploads folder");
  }
  if (!REMOVABLE_UPLOAD_DIRS.some((dir) => normal.startsWith(dir))) {
    throw new Refusal(`only uploaded portraits and wiki images can be removed (${REMOVABLE_UPLOAD_DIRS.join(", ")})`);
  }
  return normal;
}

async function removeUpload(sql, arg, dryRun) {
  const rel = uploadPath(arg);
  const root = await realpath(process.env.UPLOADS_DIR ?? join(process.cwd(), "public", "uploads"));
  const full = join(root, rel);
  let info;
  try {
    info = await lstat(full);
  } catch (err) {
    if (err && err.code === "ENOENT") throw new Refusal(`there is no file ${rel}`);
    throw err;
  }
  if (!info.isFile()) throw new Refusal(`${rel} is not a plain file`);
  // A folder on the way that is a link must not lead out of the uploads tree.
  if (!(await realpath(full)).startsWith(root + sep)) throw new Refusal(`${rel} leads outside the uploads folder`);

  const refs = await uploadReferences(sql, posix.basename(rel));
  if (refs.length) {
    const where = refs.map((r) => `${r.table} (${r.rows} row${r.rows === 1 ? "" : "s"})`).join(", ");
    throw new Refusal(`${rel} is still used by ${where}: remove it there in the app first`);
  }
  if (dryRun) {
    say(`${rel} (${info.size} bytes) is used by no row and would be removed`);
    say("dry run: nothing changed");
    return;
  }
  await unlink(full);
  say(`${rel} (${info.size} bytes) is removed`);
}

// ---- wiki-image ---------------------------------------------------------
//
// <folder>/manifest.json:
//   { "pages": [ { "book": "guide", "page": "harbor", "image": "harbor-v3.png",
//                  "alt": "Harbor", "altSv": "Hamnen", "replace": "harbor.webp",
//                  "full": true }, ... ] }
//
// For each page the picture <folder>/<image> is stored as a new wiki picture
// (WebP, as the editor's upload stores it) and the page shows it:
//   - with "replace": every <img src> and <a href> on the page that points at
//     an uploaded file of that name (under /uploads/ or /api/media/, any
//     folder, the scaled copy included) points at the new picture instead, and
//     the <img> gets "alt". At least one <img> must match.
//   - without "replace": the page must have no picture yet; the new one goes
//     first on the page, linked to itself as the editor's pictures are.
// A page with a Swedish version (content_sv) gets the same change there: with
// "replace", the Swedish text's matching pictures are swapped too (it may show
// none); without, neither version may have a picture yet, and both get the new
// one first. The Swedish version's <img> gets "altSv" (optional): without it a
// swapped picture keeps the Swedish alt text it had, and a picture with none
// (or a new one) gets "alt", so a version never holds the other's alt text
// where it had its own. A version in a further language (wiki_translations)
// gets the same change as the Swedish one without altSv.
// With "full": true the picture is also stored as a full-size copy (up to
// WIKI_FULL_IMAGE_DIMENSION a side, for a map that is read zoomed in), and the
// page's links (<a href>) point at that copy while its <img> shows the
// ordinary one, so the page itself loads no faster or slower than before.
// The old files stay where they are; the command prints every old address.
// All pages change in one transaction, or none does: a refusal or an error
// leaves the pages as they were and removes the files it wrote.

const SLUG = /^[a-z0-9-]{1,200}$/;
const PICTURE_FILE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}\.(?:png|jpe?g|webp|gif)$/i;
const MAX_PICTURE_BYTES = 32 * 1024 * 1024;
const MAX_ALT = 300;

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const escapeAttr = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

async function readManifest(folder) {
  let raw;
  try {
    raw = await readFile(join(folder, "manifest.json"), "utf8");
  } catch (err) {
    if (err && err.code === "ENOENT") throw new Refusal(`there is no manifest.json in ${folder}`);
    throw err;
  }
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Refusal("manifest.json is not valid JSON");
  }
  if (!data || !Array.isArray(data.pages) || data.pages.length === 0) {
    throw new Refusal('manifest.json needs "pages": a list with at least one page');
  }
  const seen = new Set();
  return data.pages.map((entry, i) => {
    const where = `pages[${i}]`;
    if (!entry || typeof entry !== "object") throw new Refusal(`${where} is not an object`);
    const { book, page, image, alt, altSv, replace, full } = entry;
    const extra = Object.keys(entry).filter((k) => !["book", "page", "image", "alt", "altSv", "replace", "full"].includes(k));
    if (extra.length) throw new Refusal(`${where} has unknown fields: ${extra.join(", ")}`);
    if (typeof book !== "string" || !SLUG.test(book)) throw new Refusal(`${where}.book is not a book's address`);
    if (typeof page !== "string" || !SLUG.test(page)) throw new Refusal(`${where}.page is not a page's address`);
    if (typeof image !== "string" || !PICTURE_FILE.test(image)) {
      throw new Refusal(`${where}.image must be a picture's file name in the folder (png, jpg, webp or gif)`);
    }
    const isAlt = (v) => typeof v === "string" && v.trim() !== "" && v.length <= MAX_ALT && !/[\u0000-\u001f\u007f]/.test(v);
    if (!isAlt(alt)) {
      throw new Refusal(`${where}.alt must be a description of the picture, 1 to ${MAX_ALT} characters on one line`);
    }
    if (altSv !== undefined && !isAlt(altSv)) {
      throw new Refusal(`${where}.altSv must be the Swedish description of the picture, 1 to ${MAX_ALT} characters on one line`);
    }
    if (replace !== undefined && (typeof replace !== "string" || !PICTURE_FILE.test(replace))) {
      throw new Refusal(`${where}.replace must be the current picture's file name, such as harbor.webp`);
    }
    if (full !== undefined && typeof full !== "boolean") throw new Refusal(`${where}.full must be true or false`);
    const key = `${book}/${page}`;
    if (seen.has(key)) throw new Refusal(`${key} is in the manifest twice`);
    seen.add(key);
    return { book, page, image, alt: alt.trim(), altSv: altSv?.trim(), replace, full: full === true, key };
  });
}

/**
 * The picture as the stored WebP, checked as the editor's upload checks it,
 * and with `withFull` also as the full-size copy the page links to.
 */
async function encodePicture(folder, name, withFull = false) {
  const full = join(folder, name);
  let info;
  try {
    info = await lstat(full);
  } catch (err) {
    if (err && err.code === "ENOENT") throw new Refusal(`there is no picture ${name} in the folder`);
    throw err;
  }
  if (!info.isFile()) throw new Refusal(`${name} is not a plain file`);
  if (info.size > MAX_PICTURE_BYTES) throw new Refusal(`${name} is larger than ${MAX_PICTURE_BYTES / 1024 / 1024} MB`);
  const input = await readFile(full);
  let meta;
  try {
    meta = await sharp(input, { limitInputPixels: false }).metadata();
  } catch {
    meta = undefined;
  }
  if (!meta || !meta.format || !ACCEPTED_FORMATS.includes(meta.format)) throw new Refusal(`${name} is not a picture`);
  const animated = meta.format === "gif" || meta.format === "webp";
  const pixels = (meta.width ?? 0) * (meta.height ?? 0) * (animated ? (meta.pages ?? 1) : 1);
  const maxInputPixels = withFull ? WIKI_FULL_INPUT_PIXELS : MAX_INPUT_PIXELS;
  if (pixels > maxInputPixels) throw new Refusal(`${name} has more than ${Math.floor(maxInputPixels / 1_000_000)} million pixels`);
  let buffer;
  let fullBuffer = null;
  try {
    buffer = await encodeWebp(input, { maxDimension: WIKI_IMAGE_DIMENSION, animated, maxInputPixels });
    if (withFull) fullBuffer = await encodeWebp(input, { maxDimension: WIKI_FULL_IMAGE_DIMENSION, animated, maxInputPixels });
  } catch {
    throw new Refusal(`${name} is damaged`);
  }
  return { buffer, fullBuffer, from: `${name} ${meta.width}x${meta.height} ${info.size} bytes` };
}

/**
 * The page's content with the picture swapped or added, and the old
 * addresses that were swapped. Refuses when there is nothing to swap, or a
 * picture to add where the page has one. `own` is the alt text the version
 * gives its pictures; `keepAlt` keeps a swapped picture's own alt text.
 * Links (<a href>) get `linkUrl`, pictures (<img src>) get `url`.
 */
function placePicture(content, entry, url, { version = "", own = entry.alt, keepAlt = false, linkUrl = url } = {}) {
  const alt = escapeAttr(own);
  if (entry.replace === undefined) {
    if (/<img\b/i.test(content)) {
      throw new Refusal(`${entry.key}${version} has a picture already: give "replace" with its file name`);
    }
    const figure = `<p><a href="${linkUrl}" target="_blank" rel="noopener"><img src="${url}" alt="${alt}"></a></p>`;
    return { content: content ? `${figure}\n${content}` : figure, old: [], pictures: 0, links: 0 };
  }
  const uploaded = new RegExp(`^(?:/uploads|/api/media)/(?:[^"?#]*/)?${escapeRegExp(entry.replace)}$`);
  const old = [];
  let pictures = 0;
  let links = 0;
  const next = content.replace(/<(img|a)\b[^>]*>/gi, (tag, name) => {
    const isImg = name.toLowerCase() === "img";
    const attr = new RegExp(`(\\s${isImg ? "src" : "href"}=)"([^"]*)"`, "i");
    const m = attr.exec(tag);
    if (!m || !uploaded.test(m[2])) return tag;
    old.push(m[2]);
    let out = tag.replace(attr, (_all, lead) => `${lead}"${isImg ? url : linkUrl}"`);
    if (isImg) {
      pictures += 1;
      if (!/\salt="[^"]*"/i.test(out)) out = out.replace(/^<img\b/i, () => `<img alt="${alt}"`);
      else if (!keepAlt) out = out.replace(/(\salt=)"[^"]*"/i, (_all, lead) => `${lead}"${alt}"`);
    } else {
      links += 1;
    }
    return out;
  });
  if (pictures === 0 && !version) throw new Refusal(`${entry.key} shows no uploaded picture named ${entry.replace}`);
  return { content: next, old, pictures, links };
}

/**
 * The picture placed in the page's English text and, when it has one, its
 * Swedish version. With "replace" the English text must show the picture and
 * the Swedish one may not; without, neither may have a picture yet.
 */
function placeInVersions(row, entry, url, linkUrl = url) {
  const placed = placePicture(row.content ?? "", entry, url, { linkUrl });
  const placedSv =
    row.content_sv === null
      ? null
      : placePicture(row.content_sv, entry, url, { version: " (Swedish version)", own: entry.altSv ?? entry.alt, keepAlt: entry.altSv === undefined, linkUrl });
  // The further languages (wiki_translations), as the Swedish version without altSv.
  const translations = row.translations.map((t) => ({
    ...t,
    placed: placePicture(t.content, entry, url, { version: ` (${t.locale})`, keepAlt: true, linkUrl }),
  }));
  return { placed, placedSv, translations };
}

async function wikiImage(sql, folder, dryRun) {
  const entries = await readManifest(folder);
  const pictures = [];
  for (const entry of entries) pictures.push(await encodePicture(folder, entry.image, entry.full));

  const root = await realpath(process.env.UPLOADS_DIR ?? join(process.cwd(), "public", "uploads"));
  const dir = join(root, WIKI_IMAGE_DIR);
  const written = [];
  let report = [];
  let committing = false;
  try {
    await sql.begin(async (tx) => {
      const changes = [];
      for (const [i, entry] of entries.entries()) {
        const [row] = await tx`
          SELECT p.id, p.content, p.content_sv FROM wiki_pages p JOIN wiki_books b ON b.id = p.book_id
          WHERE b.slug = ${entry.book} AND p.slug = ${entry.page} AND p.deleted_at IS NULL AND b.deleted_at IS NULL
          FOR UPDATE OF p
        `;
        if (!row) throw new Refusal(`there is no live page ${entry.key}`);
        row.translations = await tx`SELECT id, locale, content FROM wiki_translations WHERE page_id = ${row.id} ORDER BY locale`;
        const name = wikiImageName();
        const url = wikiImageUrl(name);
        const fullName = pictures[i].fullBuffer ? wikiImageName() : null;
        const fullUrl = fullName ? wikiImageUrl(fullName) : null;
        changes.push({ entry, row, name, url, fullName, fullUrl, ...placeInVersions(row, entry, url, fullUrl ?? url), picture: pictures[i] });
      }
      if (!dryRun) {
        await mkdir(dir, { recursive: true });
        for (const c of changes) {
          const full = join(dir, c.name);
          await writeFile(full, c.picture.buffer, { flag: "wx" });
          written.push(full);
          if (c.fullName) {
            const fullCopy = join(dir, c.fullName);
            await writeFile(fullCopy, c.picture.fullBuffer, { flag: "wx" });
            written.push(fullCopy);
          }
        }
        // Every version gets the new picture here, so none is dropped when the
        // picture is in a spoiler block (trigger in drizzle/0115).
        await tx`SELECT set_config('wiki.translations_follow', 'on', true)`;
        for (const c of changes) {
          // First, while the page still has the English each was made from: one
          // that was up to date stays so (the hash is wikiSourceHash,
          // src/lib/db/queries/wiki-translations.ts).
          for (const t of c.translations) {
            const hash = (content) => tx`encode(sha256(convert_to(p.title || E'\\n' || ${content}, 'UTF8')), 'hex')`;
            changed(
              await tx`
                UPDATE wiki_translations t SET content = ${t.placed.content}, updated_at = now(),
                  source_hash = CASE WHEN t.source_hash = ${hash(tx`coalesce(p.content, '')`)} THEN ${hash(tx`${c.placed.content}::text`)} ELSE t.source_hash END
                FROM wiki_pages p WHERE p.id = t.page_id AND t.id = ${t.id}
              `,
              1,
              `wiki-image ${c.entry.key} (${t.locale})`,
            );
          }
          changed(
            await tx`UPDATE wiki_pages SET content = ${c.placed.content}, content_sv = ${c.placedSv ? c.placedSv.content : null}, updated_at = now() WHERE id = ${c.row.id}`,
            1,
            `wiki-image ${c.entry.key}`,
          );
        }
      }
      report = changes;
      if (dryRun) throw new DryRun();
      committing = true;
    });
  } catch (err) {
    if (err instanceof DryRun) {
      // Nothing was written.
    } else if (committing) {
      // The commit was sent and did not answer: the pages may show the new
      // pictures already, so their files must stay.
      console.error(`!! the commit got no answer; the pages may already use the new files, which are kept: ${written.join(", ")}`);
      throw err;
    } else {
      for (const full of written) {
        await unlink(full).catch((e) => {
          console.error(`!! could not remove ${full} (${e instanceof Error ? e.message : String(e)}); remove it with remove-upload`);
        });
      }
      throw err;
    }
  }
  for (const c of report) {
    const what = c.entry.replace === undefined
      ? "new picture first on the page"
      : `${c.placed.pictures} picture(s) and ${c.placed.links} link(s) swapped`;
    say(`${c.entry.key} (page ${c.row.id}): ${what} -> ${c.url}`);
    say(`  from ${c.picture.from}, stored as ${c.picture.buffer.length} bytes WebP`);
    if (c.fullUrl) say(`  links go to the full-size copy ${c.fullUrl} (${c.picture.fullBuffer.length} bytes WebP)`);
    for (const was of c.placed.old) say(`  was ${was}`);
    if (c.placedSv) {
      say(c.entry.replace === undefined
        ? "  Swedish version: new picture first too"
        : `  Swedish version: ${c.placedSv.pictures} picture(s) and ${c.placedSv.links} link(s) swapped`);
      for (const was of c.placedSv.old) say(`  was ${was} (Swedish version)`);
    }
    for (const t of c.translations) {
      say(c.entry.replace === undefined
        ? `  version in ${t.locale}: new picture first too`
        : `  version in ${t.locale}: ${t.placed.pictures} picture(s) and ${t.placed.links} link(s) swapped`);
    }
  }
  say(dryRun
    ? "dry run: rolled back, nothing changed and no file written"
    : `${report.length} page(s) changed; the old files are kept`);
}

// ---- catalog-import ------------------------------------------------------
//
// The file is a campaign as Postgres' to_jsonb gives its rows (see
// src/lib/campaign/catalog-file.ts): { "campaign": {...}, "sessions": [...],
// "stash": [...] }. It becomes one new draft ready campaign (Publicerade
// kampanjer) of the admin --owner, in the language --lang (sv when left out):
// the stash with new ids, the live sessions as planned sessions numbered from
// 1 that point at them, as the import of a ready campaign makes its copy. The
// file is checked with the app's own schemas, and the session and stash
// limits, the field size and the owner's data budget apply, so the work is
// the app's TypeScript: npm run build:ops bundles it into
// scripts/catalog-import.bundle.mjs, which the image holds next to this file.

const MAX_IMPORT_FILE_BYTES = 16 * 1024 * 1024;
const CATALOG_OPTIONS = ["--owner", "--lang"];

/** --owner and --lang from the arguments after the file. */
function catalogOptions(rest) {
  const options = {};
  for (let i = 0; i < rest.length; i += 2) {
    const [name, value] = [rest[i], rest[i + 1]];
    if (!CATALOG_OPTIONS.includes(name)) usage(`catalog-import takes --owner <user-id|email|username> and --lang <sv|en|es>, not ${name}`);
    if (value === undefined || value === "" || value.startsWith("--")) usage(`${name} needs a value`);
    if (Object.hasOwn(options, name)) usage(`${name} is given twice`);
    options[name] = value;
  }
  if (!options["--owner"]) usage("catalog-import needs --owner <user-id|email|username>");
  return { owner: options["--owner"], lang: options["--lang"] ?? CATALOG_DEFAULT_LANG };
}

/** The text of the file an import command takes: a plain file, not too large. */
async function operatorFile(path) {
  let info;
  try {
    info = await lstat(path);
  } catch (err) {
    if (err && err.code === "ENOENT") throw new Refusal(`there is no file ${path}`);
    throw err;
  }
  if (!info.isFile()) throw new Refusal(`${path} is not a plain file`);
  if (info.size > MAX_IMPORT_FILE_BYTES) throw new Refusal(`${path} is larger than ${MAX_IMPORT_FILE_BYTES / 1024 / 1024} MB`);
  return readFile(path, "utf8");
}

/** The app's TypeScript for a command, bundled next to this file. */
async function operatorBundle(name) {
  try {
    return await import(`./${name}`);
  } catch (err) {
    if (err && err.code === "ERR_MODULE_NOT_FOUND" && String(err.message).includes(name)) {
      throw new Error(`scripts/${name} is missing: npm run build:ops makes it (the image build does)`);
    }
    throw err;
  }
}

function sayOutcome(outcome) {
  if (!outcome.ok) throw new Refusal([outcome.refusal, ...(outcome.details ?? []).map((line) => `   ${line}`)].join("\n"));
  for (const line of outcome.lines) say(line);
}

async function catalogImport(path, { owner, lang }, dryRun) {
  const text = await operatorFile(path);
  const bundle = await operatorBundle("catalog-import.bundle.mjs");
  sayOutcome(await bundle.runCatalogImport({ text, owner, lang, dryRun }));
}

// ---- import-translations -------------------------------------------------
//
// { "locale": "es", "wiki": { "<book>": { "title", "description" },
//   "<book>/<chapter>": { "title", "description" },
//   "<book>/<page>": { "title", "content" } },
//   "data": { "<kind>": { "<English text>": "<text>" } } }
//
// Each text is a whole version of the live English book, chapter or page at
// the address. All of them are written, or none: an unknown address or
// language, a missing part, or a page whose HTML is not the English page's
// with other words (src/lib/translations/html-shape.ts) refuses the file and
// is listed. A text may have "source", the fingerprint of the English it was
// made from (sha256 of the title, a newline and the text); the file is
// refused when the English has changed since. A page's summary is derived
// from its text. In `data` each English text must be one a reader sees in the
// live game data of that kind (src/lib/i18n/game-texts.ts says which), so one
// that has changed since refuses the file too; texts already stored and not in
// the file stay. Running the same file again changes nothing. Also bundled.

async function importTranslations(path, dryRun) {
  const text = await operatorFile(path);
  const bundle = await operatorBundle("import-translations.bundle.mjs");
  sayOutcome(await bundle.runTranslationsImport({ text, dryRun }));
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const [command, arg, ...rest] = args.filter((a) => a !== "--dry-run");
  if (!command || command === "help" || command === "--help") usage("give a command");
  if (command !== "remove-upload" && command !== "wiki-image" && command !== "catalog-import" && command !== "import-translations" && !Object.hasOwn(COMMANDS, command)) {
    usage(`unknown command: ${command}`);
  }
  if (arg === undefined || arg === "") usage(`${command} needs an argument`);
  if (command === "catalog-import") {
    // Its own database client (the app's), so none is opened here.
    await catalogImport(arg, catalogOptions(rest), dryRun);
    return;
  }
  if (rest.length) usage(`too many arguments: ${rest.join(" ")}`);
  if (command === "import-translations") {
    await importTranslations(arg, dryRun);
    return;
  }

  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const sql = postgres(url, {
    max: 1,
    connection: {
      lock_timeout: LOCK_TIMEOUT_MS,
      statement_timeout: STATEMENT_TIMEOUT_MS,
      idle_in_transaction_session_timeout: IDLE_IN_TRANSACTION_TIMEOUT_MS,
      application_name: `admin.mjs ${command}`,
    },
    onnotice: () => {},
  });
  try {
    if (command === "remove-upload") {
      await removeUpload(sql, arg, dryRun);
      return;
    }
    if (command === "wiki-image") {
      await wikiImage(sql, arg, dryRun);
      return;
    }
    try {
      await sql.begin(async (tx) => {
        const didChange = await COMMANDS[command](tx, arg);
        if (dryRun && didChange) throw new DryRun();
      });
    } catch (err) {
      if (!(err instanceof DryRun)) throw err;
      say("dry run: rolled back, nothing changed");
    }
  } finally {
    await sql.end({ timeout: 5 });
  }
}

main().catch((err) => {
  if (err instanceof Refusal) {
    console.error(`!! refused: ${err.message}`);
  } else if (err && err.code === "55P03") {
    console.error(`!! waited more than ${LOCK_TIMEOUT_MS / 1000} s for a lock that the app holds; nothing changed, run it again`);
  } else {
    console.error(`!! ${err instanceof Error ? err.message : String(err)}`);
  }
  process.exit(1);
});
