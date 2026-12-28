// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/client";
import { apiErrorBody } from "@/lib/api/error-codes";
import { useLocaleStore } from "@/stores/locale-store";

// A failed list put the raw error's English text into the translated
// sentence ("Kunde inte ladda kampanjer: Failed to fetch"). It goes through
// errorMessage, as every other error on the page.

const state = vi.hoisted(() => ({ error: null as Error | null }));
vi.mock("@/hooks/useCampaigns", () => ({ useCampaigns: () => ({ data: undefined, isLoading: false, error: state.error }) }));

const { CampaignList } = await import("./campaign-list");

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
  useLocaleStore.setState({ locale: "en" });
});

describe("CampaignList when the list fails", () => {
  it("says why in the player's language for a dropped connection", async () => {
    state.error = new TypeError("Failed to fetch");
    await act(async () => root.render(<CampaignList />));
    expect(container.textContent).toBe("Kunde inte ladda kampanjer: Något gick fel med anropet.");
  });

  it("and for a coded error", async () => {
    state.error = new ApiError(429, apiErrorBody("tooManyAttempts"));
    await act(async () => root.render(<CampaignList />));
    expect(container.textContent).not.toContain("Too many");
    expect(container.textContent).toMatch(/^Kunde inte ladda kampanjer: /);
  });
});
