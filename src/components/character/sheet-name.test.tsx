// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiErrorBody } from "@/lib/api/error-codes";
import { useLocaleStore } from "@/stores/locale-store";
import { useToastStore } from "@/stores/toast-store";
import { SheetName } from "./sheet-name";

// The sheet's heading renames a character outside a campaign:
// Enter or leaving the field saves, Escape cancels. Inside a campaign only
// the DM renames, from the party panel.

type Char = { id: number; name: string; campaignId: number | null };

let container: HTMLDivElement;
let root: Root;
let qc: QueryClient;
let puts: unknown[];
let reply: (body: { name: string }) => Response;

function ok(name: string): Response {
  return new Response(JSON.stringify({ id: 1, name, campaignId: null, data: {} }), { status: 200 });
}

async function render(character: Char, viewerIsDm = false): Promise<void> {
  qc.setQueryData(["characters", 1], { ...character, data: {} });
  await act(async () =>
    root.render(
      <QueryClientProvider client={qc}>
        <SheetName character={character} viewerIsDm={viewerIsDm} />
      </QueryClientProvider>,
    ),
  );
}

const heading = (): HTMLHeadingElement | null => container.querySelector("h1");
const field = (): HTMLInputElement => container.querySelector("input")!;
const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await act(() => new Promise((r) => setTimeout(r, 5)));
};

async function type(value: string): Promise<void> {
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    set.call(field(), value);
    field().dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const key = (k: string): Promise<void> => act(async () => void field().dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true })));
const enter = (): Promise<void> => act(async () => void field().form!.requestSubmit());

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useLocaleStore.setState({ locale: "en" });
  useToastStore.setState({ toasts: [] });
  puts = [];
  reply = (body) => ok(body.name);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { name: string };
      puts.push(body);
      return reply(body);
    }),
  );
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe("SheetName outside a campaign", () => {
  const MIRA: Char = { id: 1, name: "Mira", campaignId: null };

  it("shows that the heading can be edited, and opens a labelled field on it", async () => {
    await render(MIRA);
    const button = heading()!.querySelector("button")!;
    expect(button.textContent).toContain("Mira");
    expect(button.textContent).toContain("Rename");
    await act(async () => button.click());
    expect(document.activeElement).toBe(field());
    expect(container.querySelector(`label[for="${field().id}"]`)?.textContent).toBe("Character name");
    expect(field().maxLength).toBe(100);
  });

  it("saves on Enter, shows the new name and gives focus back to the heading", async () => {
    await render(MIRA);
    await act(async () => heading()!.querySelector("button")!.click());
    await type("  Mirabel ");
    await enter();
    await settle();
    expect(puts).toEqual([{ name: "Mirabel" }]);
    expect(qc.getQueryData<Char>(["characters", 1])?.name).toBe("Mirabel");
    expect(container.querySelector("input")).toBeNull();
    expect(document.activeElement).toBe(heading()!.querySelector("button"));
    expect(useToastStore.getState().toasts.map((t) => t.message)).toEqual(["The character is now called Mirabel."]);
  });

  it("saves when the field loses focus", async () => {
    await render(MIRA);
    await act(async () => heading()!.querySelector("button")!.click());
    await type("Mirabel");
    await act(async () => field().blur());
    await settle();
    expect(puts).toEqual([{ name: "Mirabel" }]);
  });

  it("cancels on Escape without saving", async () => {
    await render(MIRA);
    await act(async () => heading()!.querySelector("button")!.click());
    await type("Mirabel");
    await key("Escape");
    await settle();
    expect(puts).toEqual([]);
    expect(heading()!.textContent).toContain("Mira");
    expect(heading()!.textContent).not.toContain("Mirabel");
    expect(document.activeElement).toBe(heading()!.querySelector("button"));
  });

  it("says why a name is refused with the schema's rules, before anything is sent", async () => {
    await render(MIRA);
    await act(async () => heading()!.querySelector("button")!.click());
    await type("   ");
    await enter();
    expect(container.querySelector('[role="alert"]')?.textContent).toBe("Enter a character name.");
    expect(field().getAttribute("aria-invalid")).toBe("true");
    expect(field().getAttribute("aria-describedby")).toContain(container.querySelector('[role="alert"]')!.id);
    await type("DM");
    await enter();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("reserved");
    expect(puts).toEqual([]);
  });

  it("shows the server's refusal in the player's language and keeps the field open", async () => {
    useLocaleStore.setState({ locale: "sv" });
    reply = () => new Response(JSON.stringify(apiErrorBody("renameDmOnly")), { status: 403 });
    await render(MIRA);
    await act(async () => heading()!.querySelector("button")!.click());
    await type("Mirabel");
    await enter();
    await settle();
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      "Bara kampanjens DM kan byta namn på en karaktär som är med i en kampanj.",
    );
    expect(field().value).toBe("Mirabel");
  });
});

describe("SheetName in a campaign", () => {
  it("gives the owner no field and says the DM renames", async () => {
    await render({ id: 1, name: "Mira", campaignId: 5 });
    expect(heading()!.textContent).toBe("Mira");
    expect(container.querySelector("button, input")).toBeNull();
    expect(container.textContent).toContain("In a campaign, the DM renames the character.");
  });

  it("shows the DM a plain heading (the DM renames from the party panel)", async () => {
    await render({ id: 1, name: "Mira", campaignId: 5 }, true);
    expect(heading()!.textContent).toBe("Mira");
    expect(container.querySelector("button, input")).toBeNull();
    expect(container.textContent).not.toContain("renames");
  });
});
