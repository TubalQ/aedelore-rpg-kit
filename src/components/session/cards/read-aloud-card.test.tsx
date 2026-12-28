// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { SessionReadAloud } from "@/lib/schemas/session";
import { translate } from "@/lib/i18n";
import { useLocaleStore } from "@/stores/locale-store";
import { ReadAloudCard, uniqueNames } from "./read-aloud-card";

// The read-aloud card's link picker: a stash NPC on two cards is one choice,
// and a link to a name no card has right now (mid-rename) stays visible
// instead of looking unlinked.

let container: HTMLDivElement;
let root: Root;

const text = (linkedTo: string): SessionReadAloud => ({
  title: "At the ferry", text: "The water is still.", read: false, day: null, time: null,
  linkedType: "npc", linkedTo, linkedRef: null, visibleTo: "all", visibleToRefs: [],
});

async function render(readAloud: SessionReadAloud, npcNames: string[]): Promise<void> {
  await act(async () =>
    root.render(
      <ReadAloudCard
        readAloud={readAloud} mode="prep" disabled={false} onUpdate={() => {}} onRemove={() => {}}
        placeNames={[]} encounterNames={[]} npcNames={npcNames}
      />,
    ),
  );
}
const targetOptions = (): { value: string; label: string }[] => {
  const selects = container.querySelectorAll("select");
  return Array.from(selects[selects.length - 1].querySelectorAll("option")).map((o) => ({ value: o.value, label: o.textContent ?? "" }));
};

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

describe("uniqueNames", () => {
  it("keeps each non-empty name once, matched like links (trim, case)", () => {
    expect(uniqueNames(["Oda F", "", "oda f ", "Bo", "Bo"])).toEqual(["Oda F", "Bo"]);
  });
});

describe("ReadAloudCard link picker", () => {
  it("lists an NPC on two cards once", async () => {
    await render(text("Oda F"), ["Oda F", "Oda F", "Bo"]);
    expect(targetOptions().map((o) => o.value)).toEqual(["", "Oda F", "Bo"]);
  });

  it("shows a link to a name no card has, selected and marked", async () => {
    await render(text("Bo"), ["Bor", "Oda"]);
    const options = targetOptions();
    expect(options[1]).toEqual({ value: "Bo", label: "Bo (no card has this name)" });
    const selects = container.querySelectorAll("select");
    expect(selects[selects.length - 1].value).toBe("Bo");
  });

  it("adds no marked option when the linked name is on a card", async () => {
    await render(text("bo"), ["Bo"]);
    expect(targetOptions().map((o) => o.value)).toEqual(["", "Bo"]);
  });
});

// A read-aloud takes its scene's day and time.
describe("ReadAloudCard day and time", () => {
  it("has no day or time of its own to set", async () => {
    await render(text("Oda F"), ["Oda F"]);
    const labels = Array.from(container.querySelectorAll("select")).map((s) => s.getAttribute("aria-label"));
    expect(labels).not.toContain(translate("plan.day", "en"));
    expect(labels).not.toContain(translate("plan.time", "en"));
  });
});
