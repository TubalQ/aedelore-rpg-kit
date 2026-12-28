import { z } from "zod";
import { QuestItemSchema, DmEquipmentInputSchema } from "./character";
import type { CatalogStatus } from "./ready-campaign";
import type { Locale } from "./preferences";

// ---------------------------------------------------------------------------
// Campaign item box (förråd) - DM-authored items created ahead of time
// ---------------------------------------------------------------------------

// Innehållet i ett låd-föremål, per typ (återanvänder karaktärsschemana = SSoT).
export const BoxItemInputSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("quest"), quest: QuestItemSchema }),
  z.object({ kind: z.literal("equipment"), equipment: DmEquipmentInputSchema }),
]);
export type BoxItemInput = z.infer<typeof BoxItemInputSchema>;

// En rad i campaign_items som klienten ser den.
export type CampaignBoxItem = {
  id: number;
  kind: "quest" | "equipment";
  data: Record<string, unknown>;
  sortOrder: number;
};

// POST /api/campaigns/[id]/box - diskriminerade åtgärder (som characters/control).
export const CampaignBoxActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("add"), item: BoxItemInputSchema }),
  z.object({ action: z.literal("remove"), id: z.number().int().positive() }),
  z.object({
    action: z.literal("handout"),
    id: z.number().int().positive(),
    characterId: z.number().int().positive(),
  }),
]);
export type CampaignBoxAction = z.infer<typeof CampaignBoxActionSchema>;

// ---------------------------------------------------------------------------
// API request schemas
// ---------------------------------------------------------------------------

export const CreateCampaignSchema = z.object({
  name: z.string().min(1, "Campaign name is required").max(100),
  description: z.string().max(2000).default(""),
});

export type CreateCampaignInput = z.infer<typeof CreateCampaignSchema>;

export const UpdateCampaignSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  description: z.string().max(2000).optional(),
});

export type UpdateCampaignInput = z.infer<typeof UpdateCampaignSchema>;

export const JoinCampaignSchema = z.object({
  shareCode: z.string().min(1, "Share code is required").max(8),
  // The character the player brings into the campaign. Optional - a player
  // without a character yet can join and attach one later from the campaign view.
  characterId: z.number().int().positive().optional(),
});

export type JoinCampaignInput = z.infer<typeof JoinCampaignSchema>;

// PATCH /api/campaigns/[id]/share: "rotate" gives the campaign a new invite
// code, "close" takes the code away. Everyone in the campaign stays in both.
export const ShareCodeActionSchema = z.object({
  action: z.enum(["rotate", "close"]),
});

export type ShareCodeAction = z.infer<typeof ShareCodeActionSchema>["action"];

// DELETE /api/campaigns/[id]/players/[playerId]?newCode=1: the removal also
// gives the campaign a new code, so the removed player's old one stops working.
export const RemovePlayerQuerySchema = z.object({
  newCode: z.stringbool().default(false),
});

// POST /api/campaigns/[id]/transfer: the DM offers the campaign to this member.
export const CampaignTransferOfferSchema = z.object({
  userId: z.uuid(),
});

export type CampaignTransferOfferInput = z.infer<typeof CampaignTransferOfferSchema>;

// ---------------------------------------------------------------------------
// Response types (derived from DB rows, not schemas for validation)
// ---------------------------------------------------------------------------

export type CampaignRow = {
  id: number;
  userId: string;
  name: string;
  description: string | null;
  shareCode: string | null;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
  /** In the catalog of ready campaigns: its status and language; null for an ordinary campaign. */
  catalogStatus: CatalogStatus | null;
  catalogLang: Locale | null;
};

/**
 * An open offer to hand a campaign over: the member it is for. The DM sees
 * the offer of their campaign, a player only an offer to themselves.
 */
export type CampaignTransferOffer = {
  userId: string;
  name: string | null;
};

export type CampaignWithCounts = CampaignRow & {
  sessionCount: number;
  playerCount: number;
  role: "dm" | "player";
  lastActiveSessionId: number | null;
  transferOffer: CampaignTransferOffer | null;
};

export type CampaignPlayer = {
  id: string;
  /** The name the others see (db/queries/shown-name.ts); null shows as "Player". Keeps its key: the MCP reads it. */
  username: string | null;
  joinedAt: Date;
  /** The member deleted their account; their character stays in the campaign, but the campaign cannot be handed to them. */
  accountDeleted: boolean;
  character: {
    id: number;
    name: string;
    race: string | null;
    class: string | null;
  } | null;
};
