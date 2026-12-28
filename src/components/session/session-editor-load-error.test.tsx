// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/client";
import { apiErrorBody } from "@/lib/api/error-codes";
import { sv } from "@/lib/i18n/sv";
import { useLocaleStore } from "@/stores/locale-store";

// A session that did not load says so in one language: a 404 is the page's
// own not-found text, and any other error is the load-error text with the
// error in the player's language. It said "Kunde inte ladda session: Session
// not found".

const { editor } = vi.hoisted(() => ({ editor: { error: null as Error | null } }));
vi.mock("@/hooks/useSessionEditor", () => ({
  useSessionEditor: () => ({ session: undefined, isLoading: false, error: editor.error }),
}));

const { SessionEditor } = await import("./session-editor");

let container: HTMLDivElement;
let root: Root;

async function render(error: Error): Promise<string> {
  editor.error = error;
  await act(async () => root.render(<SessionEditor sessionId={7} />));
  return container.textContent ?? "";
}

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
  useLocaleStore.setState({ locale: "en" });
});

describe("SessionEditor when the session does not load", () => {
  it("shows the not-found text for a 404, without the API's English", async () => {
    const text = await render(new ApiError(404, { error: "Session not found" }));
    expect(text).toBe("Session hittades inte.");
  });

  it("shows another error in the player's language", async () => {
    expect(await render(new ApiError(429, apiErrorBody("tooManyAttempts")))).toBe(`Kunde inte ladda session: ${sv["apiError.tooManyAttempts"]}`);
    expect(await render(new TypeError("Failed to fetch"))).toBe("Kunde inte ladda session: Något gick fel med anropet.");
  });
});
