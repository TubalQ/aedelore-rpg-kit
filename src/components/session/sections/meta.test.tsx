// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useLocaleStore } from "@/stores/locale-store";
import { translate } from "@/lib/i18n";
import type { Locale } from "@/lib/schemas/preferences";
import { SessionMetaSection } from "./meta";

// Each session info field is named by its visible label, in the reader's language.

let container: HTMLDivElement;
let root: Root;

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

describe("SessionMetaSection", () => {
  it.each<Locale>(["sv", "en"])("names every field by its label (%s)", async (locale) => {
    useLocaleStore.setState({ locale });
    const meta = { title: "", date: "", location: "", gameLocation: "" };
    await act(async () => root.render(<SessionMetaSection meta={meta} disabled={false} onChange={() => {}} />));
    const inputs = [...container.querySelectorAll("input")];
    expect(inputs.map((i) => [...(i.labels ?? [])].map((l) => l.textContent).join(" "))).toEqual(
      (["session.titleLabel", "session.date", "session.locationIrl", "session.locationInGame"] as const).map((k) => translate(k, locale)),
    );
    // No aria-label overrides the visible label.
    expect(inputs.filter((i) => i.hasAttribute("aria-label"))).toEqual([]);
  });
});
