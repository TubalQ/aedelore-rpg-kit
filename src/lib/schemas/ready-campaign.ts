import { z } from "zod";
import { LocaleSchema, type Locale } from "./preferences";
import type { SessionData } from "./session";
import type { StashKind } from "./stash";

// ---------------------------------------------------------------------------
// Ready campaigns. An admin keeps campaigns in a catalog ("Publicerade
// kampanjer"): an ordinary campaign row with a catalog status (draft or
// published) and a language, never played, shared or opened to players. The
// published ones are listed for every signed-in user ("Färdiga kampanjer"),
// who can read one and import a copy of it as their own campaign.
// The word "template" is taken by enemy templates, so the code says catalog.
// ---------------------------------------------------------------------------

export const CATALOG_STATUSES = ["draft", "published"] as const;
export const CatalogStatusSchema = z.enum(CATALOG_STATUSES);
export type CatalogStatus = z.infer<typeof CatalogStatusSchema>;

/** The language a ready campaign is written in: one of the app's languages. */
export const CatalogLangSchema = LocaleSchema;

/** POST /api/published-campaigns: the admin moves one of their campaigns into the catalog. */
export const CreateCatalogCampaignSchema = z.object({
  campaignId: z.number().int().positive(),
  lang: CatalogLangSchema,
});
export type CreateCatalogCampaignInput = z.infer<typeof CreateCatalogCampaignSchema>;

/** PATCH /api/published-campaigns/[id]: the status, the language, or both. */
export const UpdateCatalogCampaignSchema = z
  .object({
    status: CatalogStatusSchema.optional(),
    lang: CatalogLangSchema.optional(),
  })
  .refine((v) => v.status !== undefined || v.lang !== undefined, { message: "Give a status or a language" });
export type UpdateCatalogCampaignInput = z.infer<typeof UpdateCatalogCampaignSchema>;

/** A published ready campaign as the catalog lists it. */
export type ReadyCampaignSummary = {
  id: number;
  name: string;
  description: string;
  lang: Locale;
  sessionCount: number;
};

/** One session of a ready campaign as a reader sees it: its planning, with no player in it. */
export type ReadyCampaignSession = {
  sessionNumber: number;
  title: string;
  location: string | null;
  gameLocation: string | null;
  data: SessionData;
};

/** One stash entry of a ready campaign: its content only, no shop columns and no holders. */
export type ReadyCampaignStashEntry = {
  id: number;
  kind: StashKind;
  data: Record<string, unknown>;
};

/** A published ready campaign, read before an import. */
export type ReadyCampaignView = {
  campaign: ReadyCampaignSummary;
  sessions: ReadyCampaignSession[];
  stash: ReadyCampaignStashEntry[];
};

/** A campaign in the admin's catalog, drafts included. */
export type CatalogCampaignAdminRow = ReadyCampaignSummary & {
  status: CatalogStatus;
  updatedAt: Date;
};

/** The answer of an import: the user's new campaign. */
export type ReadyCampaignImport = { campaignId: number };
