// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SessionDataSchema, type SessionData } from "@/lib/schemas/session";
import type { StashPlaceOption } from "@/lib/stash/pick";
import { useSessionContent } from "./useSessionContent";

// Places in the planning view: visits of one stash place share its name and
// description, links to it carry its id (so a rename moves nothing else), and
// the place lists offer every place of the campaign; picking one the session
// does not visit adds a visit.

let root: Root;
let content: ReturnType<typeof useSessionContent>;
let sent: Partial<SessionData>[];

const stash: StashPlaceOption[] = [{ id: 7, name: "Kajen", description: "Våt sten" }, { id: 8, name: "Tornet", description: "Högt" }];

function Probe({ data, expose }: { data: SessionData; expose: (c: ReturnType<typeof useSessionContent>) => void }) {
  expose(useSessionContent(data, (patch) => sent.push(patch), stash));
  return null;
}

function render(data: Record<string, unknown>): void {
  act(() => root.render(<Probe data={SessionDataSchema.parse(data)} expose={(c) => (content = c)} />));
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  root = createRoot(document.createElement("div"));
  sent = [];
});
afterEach(() => act(() => root.unmount()));

describe("places in the editor", () => {
  it("renaming a visit renames every visit of the place and sends only the visits", () => {
    render({
      places: [{ stashId: 7, name: "Kajen", day: "1" }, { stashId: 7, name: "Kajen", day: "2" }],
      npcs: [{ name: "Oda", plannedLocation: "Kajen", plannedLocationRef: { id: 7, name: "Kajen" } }],
    });
    act(() => content.updatePlace(0, { name: "Hamnen" }));
    expect(Object.keys(sent[0])).toEqual(["places"]);
    expect(sent[0].places!.map((p) => [p.name, p.day])).toEqual([["Hamnen", "1"], ["Hamnen", "2"]]);
  });

  it("renaming a visit stored without a place still moves the links by name", () => {
    render({ places: [{ name: "Kajen" }], npcs: [{ name: "Oda", plannedLocation: "Kajen" }] });
    act(() => content.updatePlace(0, { name: "Hamnen" }));
    expect(sent[0].places![0].name).toBe("Hamnen");
    expect(sent[0].npcs![0].plannedLocation).toBe("Hamnen");
  });

  it("offers every place of the campaign, and picking one the session does not visit adds a visit with its id", () => {
    render({ places: [{ stashId: 7, name: "Kajen" }], items: [{ name: "Nyckeln", day: "3" }] });
    expect(content.placeNames).toEqual(["Kajen", "Tornet"]);
    act(() => content.assignToPlace("items", 0, "Tornet"));
    expect(sent[0].items![0]).toMatchObject({ plannedLocation: "Tornet", plannedLocationRef: { id: 8, name: "Tornet" } });
    expect(sent[0].places!.map((p) => [p.stashId, p.name, p.description, p.day])).toEqual([[7, "Kajen", "", null], [8, "Tornet", "Högt", "3"]]);
  });

  it("picking a place the session visits links it by id and adds nothing", () => {
    render({ places: [{ stashId: 7, name: "Kajen", day: "2" }], npcs: [{ name: "Oda" }] });
    act(() => content.assignToPlace("npcs", 0, "Kajen"));
    expect(Object.keys(sent[0])).toEqual(["npcs"]);
    expect(sent[0].npcs![0]).toMatchObject({ plannedLocation: "Kajen", plannedLocationRef: { id: 7, name: "Kajen" }, day: "2" });
  });

  it("picking the session's own copy of a place (a visit without an entry) links it by name, not to the stash place of that name", () => {
    render({ places: [{ name: "Kajen", day: "2" }], npcs: [{ name: "Oda" }] });
    act(() => content.assignToPlace("npcs", 0, "Kajen"));
    expect(Object.keys(sent[0])).toEqual(["npcs"]);
    expect(sent[0].npcs![0]).toMatchObject({ plannedLocation: "Kajen", plannedLocationRef: null });
  });
});
