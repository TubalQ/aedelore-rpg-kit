import { NextResponse } from "next/server";
import { z } from "zod";
import { apiAuth as auth } from "@/lib/auth/api-auth";
import { getSettingsStrict, setSettings } from "@/lib/db/queries/app-settings";
import { withApi, readJson } from "@/lib/api/route-helpers";

export const dynamic = "force-dynamic";

async function requireAdmin() {
  const session = await auth();
  if (!session?.user?.id) return { error: "Unauthorized", status: 401 as const };
  if (!session.user.isAdmin) return { error: "Forbidden", status: 403 as const };
  return null;
}

export const GET = withApi(async () => {
  const gate = await requireAdmin();
  if (gate) return NextResponse.json({ error: gate.error }, { status: gate.status });
  // Strict read: on a failed read the admin page gets an error, never the
  // defaults dressed up as the stored settings.
  return NextResponse.json(await getSettingsStrict());
});

const schema = z
  .object({
    analyticsId: z.string().trim().nullable().optional(),
    // Whole numbers within sane bounds; the whole object is sent.
    limits: z
      .object({
        fieldKb: z.number().int().min(16).max(2048),
        charactersPerUser: z.number().int().min(1).max(1000),
        campaignsPerUser: z.number().int().min(1).max(1000),
        sessionsPerCampaign: z.number().int().min(1).max(10000),
        stashPerCampaign: z.number().int().min(1).max(20000),
        trashDays: z.number().int().min(1).max(3650),
        accountMb: z.number().int().min(1).max(4096),
        playersPerCampaign: z.number().int().min(1).max(1000),
      })
      .strict()
      .optional(),
    contactEmail: z.string().trim().pipe(z.union([z.literal(""), z.email().max(254)])).nullable().optional(),
    keycloakDeleteAccount: z.boolean().optional(),
  })
  .strict();

export const PUT = withApi(async (req: Request) => {
  const gate = await requireAdmin();
  if (gate) return NextResponse.json({ error: gate.error }, { status: gate.status });
  const parsed = schema.safeParse(await readJson(req));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid settings" }, { status: 400 });
  }
  const patch = { ...parsed.data };
  if (patch.analyticsId === "") patch.analyticsId = null; // empty → disable analytics
  if (patch.contactEmail === "") patch.contactEmail = null; // empty → no contact address
  await setSettings(patch);
  return NextResponse.json({ ok: true });
});
