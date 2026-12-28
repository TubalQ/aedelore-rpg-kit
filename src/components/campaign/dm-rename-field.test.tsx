// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiErrorBody } from "@/lib/api/error-codes";
import { useLocaleStore } from "@/stores/locale-store";
import { useToastStore } from "@/stores/toast-store";
import { DmRenameField } from "./dm-rename-field";

// Inside a campaign the DM renames a character from the party panel. The
// new name shows at once in the party, on the sheet and in
// the character list, and the campaign's sessions are read again (they show
// a character's current name).

const CAMPAIGN = 5;
let container: HTMLDivElement;
let root: Root;
let qc: QueryClient;
let puts: unknown[];
let reply: (body: { name: string }) => Response;

async function render(name = "Mira"): Promise<void> {
  await act(async () =>
    root.render(
      <QueryClientProvider client={qc}>
        <DmRenameField character={{ id: 7, name }} campaignId={CAMPAIGN} />
      </QueryClientProvider>,
    ),
  );
}

const field = (): HTMLInputElement => container.querySelector("input")!;
const submitButton = (): HTMLButtonElement => container.querySelector('button[type="submit"]')!;
const alertText = (): string | null | undefined => container.querySelector('[role="alert"]')?.textContent;
const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await act(() => new Promise((r) => setTimeout(r, 5)));
};

async function type(value: string): Promise<void> {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field(), value);
    field().dispatchEvent(new Event("input", { bubbles: true }));
  });
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useLocaleStore.setState({ locale: "en" });
  useToastStore.setState({ toasts: [] });
  puts = [];
  reply = (body) => new Response(JSON.stringify({ id: 7, name: body.name, campaignId: CAMPAIGN, data: {} }), { status: 200 });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method !== "PUT") return new Response("[]", { status: 200 });
      const body = JSON.parse(String(init.body)) as { name: string };
      puts.push({ url: String(url), body });
      return reply(body);
    }),
  );
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(["characters", 7], { id: 7, name: "Mira", campaignId: CAMPAIGN, viewerIsDm: true, data: {} });
  qc.setQueryData(["campaigns", CAMPAIGN, "characters"], [{ id: 7, name: "Mira" }, { id: 8, name: "Bo" }]);
  qc.setQueryData(["sessions", 3], { id: 3 });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("DmRenameField", () => {
  it("is a labelled field with the name, and nothing to save until it changes", async () => {
    await render();
    expect(field().value).toBe("Mira");
    expect(container.querySelector(`label[for="${field().id}"]`)?.textContent).toBe("Character name");
    expect(submitButton().disabled).toBe(true);
  });

  it("renames and updates the party, the sheet and the sessions", async () => {
    await render();
    await type("Mirabel");
    await act(async () => submitButton().click());
    await settle();
    expect(puts).toEqual([{ url: "/api/characters/7", body: { name: "Mirabel" } }]);
    expect(qc.getQueryData<{ name: string }[]>(["campaigns", CAMPAIGN, "characters"])?.map((c) => c.name)).toEqual(["Mirabel", "Bo"]);
    // The sheet keeps what only GET gives (the DM's view).
    expect(qc.getQueryData(["characters", 7])).toMatchObject({ name: "Mirabel", viewerIsDm: true });
    expect(qc.getQueryState(["sessions", 3])?.isInvalidated).toBe(true);
    expect(useToastStore.getState().toasts.map((t) => t.message)).toEqual(["The character is now called Mirabel."]);
  });

  it("shows a taken name in the player's language, next to the field", async () => {
    useLocaleStore.setState({ locale: "sv" });
    reply = () => new Response(JSON.stringify(apiErrorBody("nameTaken", { name: "Bo" })), { status: 409 });
    await render();
    await type("Bo");
    await act(async () => submitButton().click());
    await settle();
    expect(alertText()).toBe("Det finns redan en karaktär som heter ”Bo” i kampanjen.");
    expect(field().getAttribute("aria-describedby")).toBe(container.querySelector('[role="alert"]')!.id);
    // Nothing else shows the failed name.
    expect(qc.getQueryData<{ name: string }[]>(["campaigns", CAMPAIGN, "characters"])?.map((c) => c.name)).toEqual(["Mira", "Bo"]);
  });

  it("refuses a reserved name before sending it, and Escape puts the name back", async () => {
    await render();
    await type("all");
    await act(async () => submitButton().click());
    expect(alertText()).toContain("reserved");
    expect(puts).toEqual([]);
    await act(async () => void field().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(field().value).toBe("Mira");
    expect(alertText()).toBeUndefined();
  });

  it("follows a rename made elsewhere while the field is untouched", async () => {
    await render();
    await render("Mirabel");
    expect(field().value).toBe("Mirabel");
  });
});
