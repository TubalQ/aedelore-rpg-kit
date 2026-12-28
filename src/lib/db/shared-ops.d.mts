import type { Sql, TransactionSql } from "postgres";
import type { Locale } from "../schemas/preferences";

export interface AnonymizedAccount {
  /** The sign-in providers whose links were removed (accounts.provider). */
  providers: string[];
  /** The user's own campaigns that went to the trash. */
  campaigns: number[];
  /** Characters that went to the trash. */
  characters: number;
  /** Memberships removed. */
  memberships: number;
}

export function anonymizeAccount(tx: TransactionSql, userId: string, now?: Date): Promise<AnonymizedAccount>;

export interface TrashedCampaign {
  id: number;
  /** The campaign's DM. */
  userId: string;
  name: string;
  /** Live sessions that went to the trash with it. */
  sessions: number;
}

export function trashCampaign(
  tx: TransactionSql,
  campaignId: number,
  ownerId: string | null,
  now?: Date,
): Promise<TrashedCampaign | null>;

export const CATALOG_DRAFT: "draft";
export const CATALOG_DEFAULT_LANG: "sv";

export interface CatalogMove {
  id: number;
  /** The campaign's owner, the admin. */
  userId: string;
  name: string;
  /** Live sessions, now planned. */
  sessions: number;
}

/** Why a campaign was not moved into the catalog. */
export type CatalogMoveRefusal = "missing" | "trashed" | "already" | "notAdmin" | "players" | "characters";

export function moveCampaignToCatalog(
  tx: TransactionSql,
  campaignId: number,
  ownerId: string | null,
  lang: Locale,
): Promise<CatalogMove | { refused: CatalogMoveRefusal }>;

export const REMOVABLE_UPLOAD_DIRS: readonly string[];
export const NON_REFERENCE_TABLES: readonly string[];

export interface UploadReference {
  table: string;
  rows: number;
}

export function uploadReferences(sql: Sql | TransactionSql, fileName: string): Promise<UploadReference[]>;
