// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { newItem, newSessionEquipment } from "@/lib/schemas/session";
import { useLocaleStore } from "@/stores/locale-store";
import { ItemCard } from "./item-card";
import { EquipmentCard } from "./equipment-card";

// In play mode the equipment card showed who holds it while
// collapsed, the item card did not. Both show it the same way now.

let container: HTMLDivElement;
let root: Root;

const noop = (): void => {};
const shared = { disabled: false, onUpdate: noop, onRemove: noop, placeNames: [], onAssignToPlace: noop, onChangeDay: noop, onChangeTime: noop };
const held = { givenTo: ["Bo", "Mira"], givenToRefs: [{ id: 3, name: "Bo" }, { id: 7, name: "Mira" }] };

const textareas = (): number => container.querySelectorAll("textarea").length;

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

describe("holder on a collapsed card in play mode", () => {
  it("the item card shows who holds it while collapsed", async () => {
    await act(async () => root.render(<ItemCard item={newItem({ name: "Key", ...held })} mode="play" {...shared} />));
    expect(textareas()).toBe(0);
    expect(container.textContent).toContain("→ Bo, Mira");
  });

  it("the equipment card shows it the same way", async () => {
    await act(async () =>
      root.render(<EquipmentCard equipment={newSessionEquipment({ name: "Sword", ...held })} mode="play" {...shared} />),
    );
    expect(textareas()).toBe(0);
    expect(container.textContent).toContain("→ Bo, Mira");
  });

  it("shows no holder when no one holds it", async () => {
    await act(async () => root.render(<ItemCard item={newItem({ name: "Key" })} mode="play" {...shared} />));
    expect(container.textContent).not.toContain("→");
  });

  it("shows no holder in prep mode", async () => {
    await act(async () => root.render(<ItemCard item={newItem({ name: "Key", ...held })} mode="prep" {...shared} />));
    expect(container.textContent).not.toContain("→");
  });
});
