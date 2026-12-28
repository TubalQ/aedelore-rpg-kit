// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { CharacterDataSchema } from "@/lib/schemas/character";
import { getWearSlots } from "@/lib/domain/wear-slots";
import { translate } from "@/lib/i18n";
import { useLocaleStore } from "@/stores/locale-store";
import { DmEquipmentSection } from "./dm-equipment";

// A character can wear more rings than the limit through the API.
// The sheet's counter stops at the limit, and the ring past it says it gives nothing.

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useLocaleStore.setState({ locale: "sv" });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe("DmEquipmentSection worn misc items", () => {
  it("marks the ring past the limit and keeps the counter at the limit", async () => {
    const limit = getWearSlots().find((s) => s.name === "ring")?.limit ?? 0;
    const names = Array.from({ length: limit + 1 }, (_, n) => `Ring ${n + 1}`);
    const data = CharacterDataSchema.parse({
      dmEquipment: names.map((name) => ({ name, type: "misc", wearSlot: "ring", bonuses: [{ stat: "Strength", value: 1 }] })),
      wornItems: [...names].reverse().map((name) => ({ name })),
    });
    await act(async () => root.render(<DmEquipmentSection data={data} onChange={() => {}} />));

    const row = async (name: string): Promise<string> => {
      const header = [...container.querySelectorAll("button")].find((b) => b.textContent?.includes(name));
      await act(async () => header?.click());
      return header?.parentElement?.textContent ?? "";
    };
    const notCounting = translate("dmEquipment.wornNotCounting", "sv");

    const last = await row("Ring 1");
    expect(last).toContain(notCounting);
    expect(last).toContain(`Ring ${limit}/${limit}`);
    const first = await row(`Ring ${limit + 1}`);
    expect(first).not.toContain(notCounting);
    expect(first).toContain(translate("dmEquipment.worn", "sv"));
  });

  it("wears one of two rings with the same name per reference, as the server and the bonuses count", async () => {
    const limit = getWearSlots().find((s) => s.name === "ring")?.limit ?? 0;
    const data = CharacterDataSchema.parse({
      dmEquipment: [
        { name: "Twin", type: "misc", wearSlot: "ring" },
        { name: "Twin", type: "misc", wearSlot: "ring" },
      ],
      wornItems: [{ name: "Twin" }],
    });
    let sent: unknown = null;
    await act(async () => root.render(<DmEquipmentSection data={data} onChange={(p) => (sent = p)} />));

    const headers = () => [...container.querySelectorAll("button")].filter((b) => b.textContent?.includes("Twin"));
    const open = async (k: number): Promise<HTMLElement> => {
      await act(async () => headers()[k].click());
      return headers()[k].parentElement!;
    };
    const takeOff = translate("dmEquipment.takeOff", "sv");
    const wear = translate("dmEquipment.wear", "sv");

    const first = await open(0);
    expect(first.textContent).toContain(takeOff);
    expect(first.textContent).toContain(`Ring 1/${limit}`);
    const second = await open(1);
    const button = [...second.querySelectorAll("button")].find((b) => b.textContent === wear);
    expect(button).toBeDefined();
    expect(button!.disabled).toBe(limit < 2);
    if (limit >= 2) {
      await act(async () => button!.click());
      expect(sent).toEqual({ wornItems: [{ name: "Twin" }, { name: "Twin" }] });
    }
  });
});

describe("DmEquipmentSection weapon values", () => {
  it("leaves out an empty damage and range, and writes the bonus with its sign", async () => {
    const data = CharacterDataSchema.parse({
      dmEquipment: [{ name: "Rusty Hook", type: "weapon", damage: " ", atkBonus: "2", range: " ", bonuses: [{ stat: "Strength", value: -1 }] }],
    });
    await act(async () => root.render(<DmEquipmentSection data={data} onChange={() => {}} />));
    const header = [...container.querySelectorAll("button")].find((b) => b.textContent?.includes("Rusty Hook"));
    await act(async () => header?.click());
    const text = header?.parentElement?.textContent ?? "";

    expect(text).toContain("ATK: +2");
    expect(text).toContain("-1 Strength");
    expect(text).not.toContain("+-1");
    expect(text).not.toContain("DMG");
    expect(text).not.toContain(`${translate("dmEquipment.range", "sv")}:`);
  });
});
