// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SessionDataSchema, type SessionData } from "@/lib/schemas/session";
import { useToastStore } from "@/stores/toast-store";
import { useSessionContent } from "./useSessionContent";

// Renaming an NPC in the planning view moves the links to it by name: matched
// as the scene plan matches them (trimmed, any case), and left where they are
// when another NPC in the session has the old or the new name.

let root: Root;
let host: HTMLDivElement;
let content: ReturnType<typeof useSessionContent>;
let sent: Partial<SessionData>[];

function Probe({ data, expose }: { data: SessionData; expose: (c: ReturnType<typeof useSessionContent>) => void }) {
  expose(useSessionContent(data, (patch) => sent.push(patch)));
  return null;
}

function render(data: Record<string, unknown>): void {
  act(() => root.render(<Probe data={SessionDataSchema.parse(data)} expose={(c) => (content = c)} />));
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  root = createRoot(host);
  sent = [];
});
afterEach(() => {
  act(() => root.unmount());
  useToastStore.setState({ toasts: [] });
});

describe("renaming an NPC in the editor", () => {
  it("moves the links that name it in any case", () => {
    render({ npcs: [{ stashId: 3, name: "Oda" }], readAloud: [{ title: "Kajen", linkedType: "npc", linkedTo: "oda " }] });
    act(() => content.updateNpc(0, { name: "Oda F" }));
    expect(sent[0].readAloud?.[0].linkedTo).toBe("Oda F");
  });

  it("leaves the links when another NPC already has the new name", () => {
    render({ npcs: [{ stashId: 3, name: "Oda" }, { stashId: 4, name: "Bo" }], eventLog: [{ text: "Hälsade", linkedType: "npc", linkedTo: "Oda" }] });
    act(() => content.updateNpc(0, { name: "bo" }));
    expect(sent[0].npcs?.map((n) => n.name)).toEqual(["bo", "Bo"]);
    expect(sent[0]).not.toHaveProperty("eventLog");
  });

  it("renames the other cards of the same stash NPC and still moves the links", () => {
    render({ npcs: [{ stashId: 3, name: "Oda" }, { stashId: 3, name: "Oda", day: "2" }], turningPoints: [{ description: "Valet", linkedType: "npc", linkedTo: "Oda" }] });
    act(() => content.updateNpc(0, { name: "Oda F" }));
    expect(sent[0].npcs?.map((n) => n.name)).toEqual(["Oda F", "Oda F"]);
    expect(sent[0].turningPoints?.[0].linkedTo).toBe("Oda F");
  });
});

// The editor renames on every keystroke: typing "Boris" over "Bo" passes
// "Bor", the name of another NPC. That step leaves the links; the next one
// moves them from where they were left.
// Live keeps the data in state, as the editor does, and hands each render's
// data and hook result to the test through `expose`, as Probe does.
let current: SessionData;
type Expose = (data: SessionData, c: ReturnType<typeof useSessionContent>) => void;
function Live({ initial, expose }: { initial: SessionData; expose: Expose }) {
  const [data, setData] = useState(initial);
  expose(data, useSessionContent(data, (patch) => setData((d) => ({ ...d, ...patch }))));
  return null;
}

function renderLive(initial: SessionData): void {
  act(() =>
    root.render(
      <Live
        initial={initial}
        expose={(d, c) => {
          current = d;
          content = c;
        }}
      />,
    ),
  );
}

describe("typing a new NPC name letter by letter", () => {
  const typeName = (index: number, from: string, to: string) => {
    let name = from;
    while (name !== to) {
      name = to.startsWith(name) ? to.slice(0, name.length + 1) : name.slice(0, -1);
      const next = name;
      act(() => content.updateNpc(index, { name: next }));
    }
  };

  it("keeps the links when the name passes another NPC's name on the way", () => {
    const data = SessionDataSchema.parse({
      npcs: [{ stashId: 1, name: "Bo" }, { stashId: 2, name: "Bor" }],
      readAloud: [{ title: "Kajen", linkedType: "npc", linkedTo: "Bo" }, { title: "Bron", linkedType: "npc", linkedTo: "Bor" }],
    });
    renderLive(data);
    act(() => content.updateNpc(0, { name: "Bor" }));
    // Held at "Bo" while both NPCs are called "Bor", and the DM is told.
    expect(current.readAloud.map((r) => r.linkedTo)).toEqual(["Bo", "Bor"]);
    expect(useToastStore.getState().toasts.map((t) => t.message).join()).toContain("Bo");
    typeName(0, "Bor", "Boris");
    expect(current.npcs.map((n) => n.name)).toEqual(["Boris", "Bor"]);
    expect(current.readAloud.map((r) => r.linkedTo)).toEqual(["Boris", "Bor"]);
    expect(useToastStore.getState().toasts).toEqual([]);
  });

  it("follows a name cleared and typed again past another NPC's name", () => {
    const data = SessionDataSchema.parse({
      npcs: [{ stashId: 1, name: "Ann" }, { stashId: 2, name: "An" }],
      eventLog: [{ text: "Hälsade", linkedType: "npc", linkedTo: "Ann" }],
    });
    renderLive(data);
    typeName(0, "Ann", "");
    typeName(0, "", "Anders");
    expect(current.eventLog.map((e) => e.linkedTo)).toEqual(["Anders"]);
  });
});
