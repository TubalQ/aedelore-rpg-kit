import { NextResponse } from "next/server";
import { z } from "zod";
import { apiAuth as auth } from "@/lib/auth/api-auth";
import { getUiTextStrict, setUiText } from "@/lib/db/queries/ui-text";
import { TRANSLATION_KEYS } from "@/lib/i18n/translation-keys";
import { LOCALES, LocaleSchema } from "@/lib/schemas/preferences";
import type { UiTextOverrides } from "@/lib/i18n";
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
  // Strict read: on a failed read the editor gets an error, never an empty
  // set that its next save (which replaces the whole set) would store.
  // Also hand the admin UI the full key list so it can offer valid keys.
  return NextResponse.json({ overrides: await getUiTextStrict(), keys: TRANSLATION_KEYS });
});

const localeMap = z.record(z.string(), z.string());
const schema = z.partialRecord(LocaleSchema, localeMap);

export const PUT = withApi(async (req: Request) => {
  const gate = await requireAdmin();
  if (gate) return NextResponse.json({ error: gate.error }, { status: gate.status });

  const parsed = schema.safeParse(await readJson(req));
  if (!parsed.success) return NextResponse.json({ error: "Invalid overrides" }, { status: 400 });

  // Keep only known translation keys with a non-empty value (empty = no
  // override → fall back to code). Guarantees clean, meaningful data in the DB.
  const known = new Set<string>(TRANSLATION_KEYS as readonly string[]);
  const clean: UiTextOverrides = {};
  for (const loc of LOCALES) {
    const src = parsed.data[loc];
    if (!src) continue;
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(src)) {
      const val = v.trim();
      if (val && known.has(k)) out[k] = val;
    }
    if (Object.keys(out).length > 0) clean[loc] = out;
  }

  await setUiText(clean);
  return NextResponse.json({ ok: true });
});
