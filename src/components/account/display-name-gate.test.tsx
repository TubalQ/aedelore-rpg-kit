// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { translate } from "@/lib/i18n";
import { useLocaleStore } from "@/stores/locale-store";

// The first time an account creates or joins a campaign in the
// web, it is asked for the display name the others will see. A name another
// account has is refused with a coded error in the player's language, and an
// account that already has one goes straight through.

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn() }) }));
const create = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useCampaigns", () => ({
  useCreateCampaign: () => ({ mutate: create, isPending: false, error: null }),
}));

const { CreateCampaignForm } = await import("@/components/campaign/create-campaign-form");

/** The display name the server holds, and the names other accounts have. */
let saved: string | null;
let others: string[];
let calls: { method: string; body: unknown }[];
/** When set, a GET of the name waits for it before it answers. */
let held: Promise<void> | null;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useLocaleStore.setState({ locale: "sv" });
  saved = null;
  others = ["Mira"];
  calls = [];
  held = null;
  create.mockClear();
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    const body: unknown = init.body ? JSON.parse(String(init.body)) : null;
    calls.push({ method, body });
    if (!url.endsWith("/api/account/display-name")) throw new Error(`unexpected ${url}`);
    if (method === "PUT") {
      const name = (body as { displayName: string }).displayName;
      if (others.some((o) => o.toLowerCase() === name.toLowerCase())) {
        return Response.json({ error: "taken", code: "displayNameTaken", params: { name } }, { status: 409 });
      }
      saved = name;
    } else if (held) {
      await held;
    }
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
        <CreateCampaignForm />
      </QueryClientProvider>,
    ),
  );
}

async function type(input: HTMLInputElement, value: string): Promise<void> {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  await act(async () => {
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function submit(form: HTMLFormElement): Promise<void> {
  await act(async () => form.requestSubmit());
  // The gate reads or saves the name over fetch, then the dialog or the step
  // follows. A few turns of the event loop let the answer arrive also when the
  // machine is busy (a single microtask was not always enough).
  for (let i = 0; i < 3; i++) await act(async () => new Promise<void>((r) => setTimeout(r, 0)));
}

const dialog = (): HTMLElement | null => container.querySelector('[role="dialog"]');
const nameField = (): HTMLInputElement => dialog()!.querySelector("input")!;

async function createCampaign(): Promise<void> {
  await type(container.querySelector<HTMLInputElement>("#campaign-name")!, "Nordanvind");
  await submit(container.querySelector("form")!);
}

describe("the display name before a campaign", () => {
  it("is asked for when the account has none, and the campaign is created once it is saved", async () => {
    await show();
    await createCampaign();
    expect(dialog()?.textContent).toContain(translate("displayName.dialogTitle", "sv"));
    expect(create).not.toHaveBeenCalled();

    await type(nameField(), "  Ture  ");
    await submit(dialog()!.querySelector("form")!);
    expect(calls.filter((c) => c.method === "PUT").map((c) => c.body)).toEqual([{ displayName: "Ture" }]);
    expect(dialog()).toBeNull();
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0]).toEqual({ name: "Nordanvind", description: "" });
  });

  it("says in the player's language that a name is taken, whatever its case, and creates nothing", async () => {
    await show();
    await createCampaign();
    await type(nameField(), "mira");
    await submit(dialog()!.querySelector("form")!);
    expect(dialog()?.querySelector('[role="alert"]')?.textContent).toBe(translate("apiError.displayNameTaken", "sv", { name: "mira" }));
    expect(create).not.toHaveBeenCalled();
  });

  it("refuses a name with @ or too short before it is sent", async () => {
    await show();
    await createCampaign();
    for (const bad of ["mira@example.invalid", " a "]) {
      await type(nameField(), bad);
      await submit(dialog()!.querySelector("form")!);
      expect(dialog()?.querySelector('[role="alert"]')?.textContent).toBe(translate("apiError.displayNameInvalid", "sv", { min: 2, max: 24 }));
    }
    expect(calls.filter((c) => c.method === "PUT")).toEqual([]);
  });

  it("creates nothing when the dialog is closed without a name", async () => {
    await show();
    await createCampaign();
    const cancel = [...dialog()!.querySelectorAll("button")].find((b) => b.textContent === translate("common.cancel", "sv"))!;
    await act(async () => cancel.click());
    expect(dialog()).toBeNull();
    expect(create).not.toHaveBeenCalled();
  });

  it("is not asked for when the account has one", async () => {
    saved = "Ture";
    await show();
    await createCampaign();
    expect(dialog()).toBeNull();
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("creates one campaign when the form is sent twice while the name is being read", async () => {
    saved = "Ture";
    let answer!: () => void;
    held = new Promise((resolve) => (answer = resolve));
    await show();
    await type(container.querySelector<HTMLInputElement>("#campaign-name")!, "Nordanvind");
    const form = container.querySelector("form")!;
    const button = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    await act(async () => form.requestSubmit());
    expect(button.disabled).toBe(true);
    await act(async () => form.requestSubmit());
    expect(calls.filter((c) => c.method === "GET")).toHaveLength(1);
    expect(create).not.toHaveBeenCalled();

    await act(async () => answer());
    for (let i = 0; i < 3; i++) await act(async () => new Promise<void>((r) => setTimeout(r, 0)));
    expect(create).toHaveBeenCalledTimes(1);
    expect(button.disabled).toBe(false);
  });
});
