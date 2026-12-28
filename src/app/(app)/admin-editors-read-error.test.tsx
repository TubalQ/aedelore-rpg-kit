// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useLocaleStore } from "@/stores/locale-store";
import UiTextAdminPage from "./ui-text-admin/page";
import SettingsAdminPage from "./settings-admin/page";

// The UI-text and settings editors (rule 4): when the stored values cannot be
// read (the API answers 500, never the defaults as if stored), the page says so
// instead of "Loading…" for good, and shows no editor to save over them.

let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useLocaleStore.setState({ locale: "en" });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ error: "connection terminated" }), { status: 500, headers: { "content-type": "application/json" } })),
  );
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

async function show(page: React.ReactElement): Promise<void> {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => root.render(<QueryClientProvider client={client}>{page}</QueryClientProvider>));
  await act(async () => new Promise((r) => setTimeout(r, 0)));
}

describe("admin editors when the read fails", () => {
  it("the UI-text editor shows the error, not Loading… and no Save", async () => {
    await show(<UiTextAdminPage />);
    expect(host.textContent).toContain("Could not read the UI texts");
    expect(host.textContent).not.toContain("Loading…");
    expect(host.querySelector("button")).toBeNull();
  });

  it("the settings editor shows the error, not Loading… and no Save", async () => {
    await show(<SettingsAdminPage />);
    expect(host.textContent).toContain("Could not read the settings");
    expect(host.textContent).not.toContain("Loading…");
    expect([...host.querySelectorAll("button")].some((b) => /save/i.test(b.textContent ?? ""))).toBe(false);
  });
});
