// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SessionEquipmentSchema, type SessionEquipment } from "@/lib/schemas/session";
import { useLocaleStore } from "@/stores/locale-store";
import { EquipmentArmorFields } from "./equipment-armor-fields";

// The equipment card's armor fields: armor picks a base armor and a body part;
// a shield picks a base shield and has no body part.

let container: HTMLDivElement;
let root: Root;

const piece = (type: SessionEquipment["type"]): SessionEquipment => SessionEquipmentSchema.parse({ name: "Plåt", type });

async function render(e: SessionEquipment): Promise<void> {
  await act(async () => root.render(<EquipmentArmorFields equipment={e} disabled={false} onUpdate={() => {}} />));
}
const labels = (): string[] => Array.from(container.querySelectorAll("label > span")).map((s) => s.textContent ?? "");

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useLocaleStore.setState({ locale: "en" });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe("EquipmentArmorFields", () => {
  it("offers a base armor and a body part for armor", async () => {
    await render(piece("armor"));
    expect(labels()).toContain("Base armor");
    expect(labels()).toContain("Body part");
  });

  it("offers a base shield and no body part for a shield", async () => {
    await render(piece("shield"));
    expect(labels()).toContain("Base shield");
    expect(labels()).not.toContain("Base armor");
    expect(labels()).not.toContain("Body part");
  });

  it("names each penalty row of the disadvantage list", async () => {
    await render({ ...piece("armor"), disadvantage: "-1 Stl" });
    const rows = Array.from(container.querySelectorAll("select")).filter((s) => s.getAttribute("aria-label") === "Disadvantage");
    expect(rows.length).toBe(1);
  });
});
