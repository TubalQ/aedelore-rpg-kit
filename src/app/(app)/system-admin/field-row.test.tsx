// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Field } from "./specs";
import { FieldRow } from "./field-row";
import { FieldInput } from "./field-input";

// A field whose editor holds several controls sits in a fieldset named by its
// legend, and a legend names only the group: every control inside it needs a
// name of its own (the stringlist items had none).

let container: HTMLDivElement;
let root: Root;

const sources = { attributes: [], weapons: [], bodyparts: [], classes: [] };

async function render(field: Field, value: unknown): Promise<void> {
  await act(async () =>
    root.render(
      <FieldRow field={field} className="">
        <FieldInput field={field} value={value} onChange={() => {}} sources={sources} />
      </FieldRow>,
    ),
  );
}

function accessibleName(el: HTMLInputElement | HTMLButtonElement): string {
  return (el.getAttribute("aria-label") ?? el.labels?.[0]?.textContent ?? el.textContent ?? "").trim();
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

describe("FieldRow around a list of strings", () => {
  it("names the group by its legend and each item and its remove button by the item label and number", async () => {
    await render({ key: "categories", label: "Weapon categories", type: "stringlist", itemLabel: "category" }, ["Blades", "Bows"]);
    expect(container.querySelector("fieldset > legend")?.textContent).toBe("Weapon categories");
    const inputs = [...container.querySelectorAll("input")];
    expect(inputs.map(accessibleName)).toEqual(["category 1", "category 2"]);
    const removes = [...container.querySelectorAll("button")].filter((b) => b.textContent === "×");
    expect(removes.map(accessibleName)).toEqual(["Remove category 1", "Remove category 2"]);
  });

  it("falls back to 'item' without an item label", async () => {
    await render({ key: "notes", label: "Notes", type: "stringlist" }, ["a"]);
    expect([...container.querySelectorAll("input")].map(accessibleName)).toEqual(["item 1"]);
  });

  it("gives every control in a list of numbers a name too", async () => {
    await render({ key: "food", label: "Food", type: "numberlist", itemLabel: "value" }, [1, 2]);
    for (const input of container.querySelectorAll("input")) expect(accessibleName(input), input.outerHTML).not.toBe("");
  });
});
