import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { AVATAR_STYLES } from "@/lib/avatar/styles";
import { KIND_SCHEMAS, creatures, type CreaturesDefinition } from "@/lib/schemas/system-data";
import { getSystem } from "@/systems/runtime";
import { SEED_CREATURES } from "@/systems";

const getKind = vi.fn();
const setKind = vi.fn();
// Who the save names for the history (system_data_history), and the version
// the editor loaded, apart from what it saves.
const savedBy = vi.fn();
const savedOver = vi.fn();
vi.mock("@/lib/db/queries/system-data", () => ({
  getKind: (kind: string) => getKind(kind),
  setKind: (kind: string, data: unknown, changedBy: string | null, expectedUpdatedAt?: string | null) => {
    savedBy(changedBy);
    savedOver(expectedUpdatedAt);
    return setKind(kind, data);
  },
}));
const ruleNameUses = vi.fn();
vi.mock("@/lib/db/queries/rule-name-uses", () => ({
  ruleNameUses: (removed: unknown) => ruleNameUses(removed),
}));
const getBookPageSlugs = vi.fn();
vi.mock("@/lib/db/queries/wiki", () => ({
  getBookPageSlugs: (book: string) => getBookPageSlugs(book),
}));
vi.mock("@/lib/auth/api-auth", () => ({
  apiAuth: vi.fn(async () => ({ user: { id: "1", isAdmin: true } })),
  sessionAuth: vi.fn(),
}));

const { PUT } = await import("./route");

// The bundled theme of whichever system ships (the public kit has only the example).
const theme = getSystem().theme;

async function put(kind: string, data: unknown, extra: Record<string, unknown> = {}): Promise<Response> {
  const req = new NextRequest(`http://localhost/api/system-admin/${kind}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ data, ...extra }),
  });
  return PUT(req, { params: Promise.resolve({ kind }) });
}
const putTheme = (data: unknown): Promise<Response> => put("theme", data);

beforeEach(() => {
  getKind.mockReset();
  getKind.mockResolvedValue(null);
  setKind.mockReset();
  setKind.mockResolvedValue("2026-11-29T10:00:00.000Z");
  savedBy.mockReset();
  savedOver.mockReset();
  getBookPageSlugs.mockReset();
  getBookPageSlugs.mockResolvedValue([]);
  ruleNameUses.mockReset();
  ruleNameUses.mockResolvedValue([]);
});

describe("PUT /api/system-admin/theme", () => {
  it.each(AVATAR_STYLES)("saves the avatar style %s", async (avatarStyle) => {
    const res = await putTheme({ ...theme, avatarStyle });
    expect(res.status).toBe(200);
    expect(setKind).toHaveBeenCalledWith("theme", expect.objectContaining({ avatarStyle }));
  });

  it("names the signed-in admin as the one who saved, for the history", async () => {
    expect((await putTheme(theme)).status).toBe(200);
    expect(savedBy).toHaveBeenCalledWith("1");
  });

  it("hands the save the version the editor loaded, and answers with the saved one", async () => {
    const loaded = "2026-11-28T09:30:00.123Z";
    const res = await put("theme", theme, { expectedUpdatedAt: loaded });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, updatedAt: "2026-11-29T10:00:00.000Z" });
    expect(savedOver).toHaveBeenCalledWith(loaded);
    // null: the editor loaded the seed (no row); left out: a page from before the check.
    await put("theme", theme, { expectedUpdatedAt: null });
    await putTheme(theme);
    expect(savedOver.mock.calls).toEqual([[loaded], [null], [undefined]]);
  });

  it.each(["yesterday", 5, "2026-11-28"])("refuses the version %j, which is no time, and saves nothing", async (expectedUpdatedAt) => {
    const res = await put("theme", theme, { expectedUpdatedAt });
    expect(res.status).toBe(400);
    expect(setKind).not.toHaveBeenCalled();
  });

  it.each(["pixel-art", "Bottts", "", "constructor"])("refuses the unknown avatar style %j", async (avatarStyle) => {
    const res = await putTheme({ ...theme, avatarStyle });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string; details: string[] };
    expect(body.error).toBe("Validation failed");
    expect(body.details.some((d) => d.startsWith("avatarStyle:"))).toBe(true);
    expect(setKind).not.toHaveBeenCalled();
  });
});

describe("reading a stored theme", () => {
  it("still accepts a style that is no longer known, so the rest of the theme is kept", () => {
    // load.ts falls back to the bundled theme when a stored one fails this
    // schema; the avatar route draws an unknown style in the default one.
    expect(KIND_SCHEMAS.theme.safeParse({ ...theme, avatarStyle: "pixel-art" }).success).toBe(true);
  });
});

describe("PUT /api/system-admin/creatures", () => {
  const seed = async (): Promise<CreaturesDefinition> => creatures.parse(await SEED_CREATURES.example());

  it("saves, with a note for a creature whose page the wiki book lacks", async () => {
    const data = await seed();
    getBookPageSlugs.mockResolvedValue([]);
    const res = await put("creatures", data);
    expect(res.status).toBe(200);
    expect(getBookPageSlugs).toHaveBeenCalledWith(data.wiki.book);
    const body = (await res.json()) as { warnings: string[] };
    expect(body.warnings).toEqual([`creature "${data.creatures[0].name}": the wiki book "${data.wiki.book}" has no page "${data.creatures[0].slug}".`]);
    expect(setKind).toHaveBeenCalledWith("creatures", expect.objectContaining({ creatures: expect.any(Array) }));
  });

  it("saves without a note when every page exists", async () => {
    const data = await seed();
    getBookPageSlugs.mockResolvedValue(data.creatures.map((c) => c.slug));
    const res = await put("creatures", data);
    expect(((await res.json()) as { warnings: string[] }).warnings).toEqual([]);
  });

  it("refuses a creature in a tier the document does not define", async () => {
    const data = await seed();
    const res = await put("creatures", { ...data, creatures: [{ ...data.creatures[0], tier: "legendary" }] });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { details: string[] };
    expect(body.details.some((d) => d.includes('tier "legendary" is not one of the tiers'))).toBe(true);
    expect(setKind).not.toHaveBeenCalled();
  });

  it("keeps every Swedish text of a creature, also the nested ones", async () => {
    const data = await seed();
    getBookPageSlugs.mockResolvedValue([]);
    const [first, ...rest] = data.creatures;
    const withSv = {
      ...data,
      wiki: { ...data.wiki, afterSv: "Hotnivå" },
      creatures: [
        {
          ...first,
          nameSv: "Varg",
          armor: { name: "Fur", nameSv: "Päls", hp: 1 },
          attacks: first.attacks.map((a) => ({ ...a, nameSv: "Bett", noteSv: "Biter fast." })),
          traitsSv: ["Jagar i flock."],
          victorySv: "Jaga bort flocken.",
        },
        ...rest,
      ],
    };
    const res = await put("creatures", withSv);
    expect(res.status).toBe(200);
    const saved = setKind.mock.lastCall?.[1] as typeof withSv;
    expect(saved.wiki.afterSv).toBe("Hotnivå");
    expect(saved.creatures[0]).toMatchObject({ nameSv: "Varg", armor: { nameSv: "Päls" }, traitsSv: ["Jagar i flock."], victorySv: "Jaga bort flocken." });
    expect(saved.creatures[0].attacks[0]).toMatchObject({ nameSv: "Bett", noteSv: "Biter fast." });
  });

  it("does not look up wiki pages for another kind", async () => {
    await putTheme(theme);
    expect(getBookPageSlugs).not.toHaveBeenCalled();
  });
});

describe("PUT /api/system-admin/races", () => {
  const races = getSystem().races;
  const [first, ...rest] = races.names;
  const withoutFirst = {
    names: rest,
    data: Object.fromEntries(Object.entries(races.data).filter(([name]) => name !== first)),
  };

  it("asks what still uses the races the save removes", async () => {
    getKind.mockImplementation(async (kind: string) => (kind === "races" ? races : null));
    const res = await put("races", withoutFirst);
    expect(res.status).toBe(200);
    expect(ruleNameUses).toHaveBeenCalledWith([{ kind: "races", name: first }]);
    expect(setKind).toHaveBeenCalledWith("races", withoutFirst);
  });

  it("refuses the save with a code, the names and the counts when characters still use one", async () => {
    getKind.mockImplementation(async (kind: string) => (kind === "races" ? races : null));
    const uses = [{ name: first, characters: 3, stashEntries: 0, sessions: 0 }];
    ruleNameUses.mockResolvedValue(uses);
    const res = await put("races", withoutFirst);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: expect.stringContaining(`"${first}" (3/0/0)`),
      code: "rulesNamesInUse",
      params: { names: `"${first}" (3/0/0)` },
      details: uses,
    });
    expect(setKind).not.toHaveBeenCalled();
  });
});

describe("PUT keeps the labels the sheet shows", () => {
  // Zod drops keys a schema does not name, so a label missing from the write
  // schema would vanish with the next save in /system-admin.
  it("saves the armor kind with its body part labels", async () => {
    const armor = getSystem().armor;
    const bodyPartLabels = Object.fromEntries(armor.bodyParts.map((p) => [p, { labelSv: `${p} sv`, labelEn: `${p} en` }]));
    const res = await put("armor", { ...armor, bodyPartLabels });
    expect(res.status).toBe(200);
    expect(setKind).toHaveBeenCalledWith("armor", expect.objectContaining({ bodyPartLabels }));
  });

  it.each(["races", "classes", "religions"] as const)("saves %s with their labels", async (kind) => {
    const def = getSystem()[kind];
    const [name] = def.names;
    const data = { ...def.data, [name]: { ...def.data[name], labelSv: "Svenskt namn", labelEn: "English name" } };
    const res = await put(kind, { ...def, data });
    expect(res.status).toBe(200);
    const saved = setKind.mock.calls[0]?.[1] as { data: Record<string, { labelSv?: string; labelEn?: string }> };
    expect(saved.data[name]).toMatchObject({ labelSv: "Svenskt namn", labelEn: "English name" });
  });
});
