// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { SessionNotes } from "@/lib/schemas/session";
import { translate } from "@/lib/i18n";
import { useLocaleStore } from "@/stores/locale-store";
import { AfterSessionSection, HookPrologSection } from "./notes";

// The summary and the follow-up reach the players' campaign page. The DM
// sees that on those two fields, and only on them. Hook and prolog reach it
// too once the session has started: before that, the
// labels say the players will see them when it starts.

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

/** The label a field's text area is described by. */
function described(value: string): string | undefined {
  const area = [...container.querySelectorAll("textarea")].find((a) => a.value === value);
  const id = area?.getAttribute("aria-describedby");
  return id ? document.getElementById(id)?.textContent ?? undefined : undefined;
}

describe("AfterSessionSection", () => {
  it("marks the summary and the follow-up as seen by the players", async () => {
    const notes: SessionNotes = { summary: "S", wentWell: "W", improve: "I", followUp: "F" };
    await act(async () => root.render(<AfterSessionSection state="started" sessionNotes={notes} disabled={false} onSessionNotesChange={() => {}} />));

    const mark = translate("session.playersSeeThis", "sv");
    expect(described("S")).toBe(mark);
    expect(described("F")).toBe(mark);
    expect(described("W")).toBeUndefined();
    expect(described("I")).toBeUndefined();
    expect(container.textContent?.split(mark).length).toBe(3);
  });
});

describe("HookPrologSection", () => {
  const render = (state: "planned" | "started" | "locked") =>
    act(async () =>
      root.render(<HookPrologSection state={state} hook="H" prolog="P" disabled={state === "locked"} onHookChange={() => {}} onPrologChange={() => {}} />),
    );

  it("marks hook and prolog as seen by the players in a started or locked session", async () => {
    for (const state of ["started", "locked"] as const) {
      await render(state);
      expect(described("H")).toBe(translate("session.playersSeeThis", "sv"));
      expect(described("P")).toBe(translate("session.playersSeeThis", "sv"));
    }
  });

  it("says the players see them once a planned session starts", async () => {
    await render("planned");
    expect(described("H")).toBe(translate("session.playersSeeOnceStarted", "sv"));
    expect(described("P")).toBe(translate("session.playersSeeOnceStarted", "sv"));
  });
});

describe("AfterSessionSection in a planned session", () => {
  it("says the players see the summary and the follow-up once it starts", async () => {
    const notes: SessionNotes = { summary: "S", wentWell: "W", improve: "I", followUp: "F" };
    await act(async () => root.render(<AfterSessionSection state="planned" sessionNotes={notes} disabled={false} onSessionNotesChange={() => {}} />));
    expect(described("S")).toBe(translate("session.playersSeeOnceStarted", "sv"));
    expect(described("F")).toBe(translate("session.playersSeeOnceStarted", "sv"));
  });
});
