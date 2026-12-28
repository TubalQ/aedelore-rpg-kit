// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { translate } from "@/lib/i18n";
import { useLocaleStore } from "@/stores/locale-store";

// Settings shows and changes the display name others see; the
// name from the sign-in is shown here, to the account itself, and nowhere else.

vi.mock("next-auth/react", () => ({ useSession: () => ({ data: { user: { name: "Pelle Kc-Efternamn" } } }) }));
const { DisplayNameSection } = await import("./display-name-section");

let saved: string | null;
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useLocaleStore.setState({ locale: "en" });
  saved = null;
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit = {}) => {
    if (init.method === "PUT") saved = (JSON.parse(String(init.body)) as { displayName: string }).displayName;
    return Response.json({ displayName: saved });
  });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function show(): Promise<void> {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () =>
    root.render(
      <QueryClientProvider client={qc}>
        <DisplayNameSection />
      </QueryClientProvider>,
    ),
  );
  for (let i = 0; i < 20 && !container.querySelector("input"); i++) await act(async () => new Promise((r) => setTimeout(r, 5)));
}

describe("DisplayNameSection", () => {
  it("says there is no display name yet, shows the sign-in name as the account's own, and saves a new name", async () => {
    await show();
    expect(container.textContent).toContain(translate("displayName.none", "en"));
    expect(container.textContent).toContain(translate("displayName.accountName", "en", { name: "Pelle Kc-Efternamn" }));
    const input = container.querySelector("input")!;
    expect(input.value).toBe("");

    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      setter.call(input, "Pelle");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => container.querySelector("form")!.requestSubmit());
    for (let i = 0; i < 20 && saved === null; i++) await act(async () => new Promise((r) => setTimeout(r, 5)));
    await act(async () => new Promise((r) => setTimeout(r, 5)));
    expect(saved).toBe("Pelle");
    expect(container.querySelector("input")!.value).toBe("Pelle");
    expect(container.textContent).not.toContain(translate("displayName.none", "en"));
  });
});
