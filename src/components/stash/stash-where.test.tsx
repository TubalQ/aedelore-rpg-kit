// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { StashEntry, StashPlacement } from "@/lib/schemas/stash";
import { useLocaleStore } from "@/stores/locale-store";
import { StashWhere } from "./stash-where";

// Where a stash entry is: a card moved into a scene has the scene's name as
// its place, and the row names it once.

let container: HTMLDivElement;
let root: Root;

const placement = (scene: string | null, plannedLocation: string): StashPlacement => ({
  sessionId: 43, sessionNumber: 2, sessionTitle: "", scene, plannedLocation,
  day: null, time: null, found: null, met: false, visited: null, givenTo: [], visibleTo: "all",
});
const entry = (placements: StashPlacement[]): StashEntry => ({
  id: 1, kind: "npc", data: { name: "Oda" }, sortOrder: 0, createdAt: "", updatedAt: "", placements, holders: [], uses: [], links: [], inTrash: false, shop: null,
});

async function render(e: StashEntry): Promise<void> {
  await act(async () => root.render(<StashWhere entry={e} onTakeBack={() => {}} pending={false} />));
}
const detail = (): string => container.querySelector("li span.text-xs")?.textContent ?? "";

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

describe("StashWhere", () => {
  it("names the scene once when the place is the scene's name", async () => {
    await render(entry([placement("Färjläget", "färjläget ")]));
    expect(detail().match(/Färjläget/gi)).toHaveLength(1);
  });

  it("keeps a place that differs from the scene", async () => {
    await render(entry([placement("Färjläget", "The old mill")]));
    expect(detail()).toContain("Färjläget");
    expect(detail()).toContain("The old mill");
  });

  it("shows the place when the card is in no scene", async () => {
    await render(entry([placement(null, "The old mill")]));
    expect(detail()).toBe("The old mill");
  });

  // An entry that only a session or character in the trash uses
  // cannot be deleted, so it must not say it is only in the stash.
  it("says an entry the trash uses is used there", async () => {
    await render({ ...entry([]), inTrash: true });
    expect(container.textContent).toContain("Used in the trash");
    expect(container.textContent).not.toContain("Only in the stash");
  });

  it("says an unused entry is only in the stash", async () => {
    await render(entry([]));
    expect(container.textContent).toContain("Only in the stash.");
  });
});
