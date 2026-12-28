// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// "Create character" on the join page came back to an empty form,
// so the new character was left outside the campaign. The code goes along to
// the wizard and back, and the new character is picked to bring.

const nav = vi.hoisted(() => ({ query: "" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(nav.query),
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
const mutate = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useCampaigns", () => ({
  useJoinCampaign: () => ({ mutate, isPending: false, error: null, reset: vi.fn() }),
}));
type Char = { id: number; name: string; campaignId: number | null };
// `characters` undefined is the list still on its way (or failed, with `error`).
const data = vi.hoisted(() => ({ characters: [] as Char[] | undefined, error: null as Error | null }));
const refetch = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useCharacters", () => ({ useCharacters: () => ({ data: data.characters, error: data.error, refetch }) }));
// An account that has a display name: the join goes straight through (display-name-gate.test.tsx asks for one).
vi.mock("@/hooks/useDisplayName", () => ({
  useDisplayNameGate: () => ({ ask: (then: () => void) => then(), checking: false, asking: false, saved: vi.fn(), cancel: vi.fn() }),
}));

const { JoinCampaignForm } = await import("./join-campaign-form");
const { useLocaleStore } = await import("@/stores/locale-store");

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  mutate.mockClear();
  refetch.mockClear();
  useLocaleStore.setState({ locale: "en" });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  nav.query = "";
  data.characters = [];
  data.error = null;
});

async function show(query: string): Promise<void> {
  nav.query = query;
  await act(async () => root.render(<JoinCampaignForm />));
}

async function typeCode(value: string): Promise<void> {
  const input = container.querySelector<HTMLInputElement>("#share-code")!;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  await act(async () => {
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function submit(): Promise<void> {
  const form = container.querySelector("form")!;
  await act(async () => form.requestSubmit());
}

const joinButton = (): HTMLButtonElement => container.querySelector<HTMLButtonElement>("button[type=submit]")!;
const withoutNote = (): boolean => container.textContent!.includes("No character selected");

const createLink = (): URL => {
  const a = [...container.querySelectorAll("a")].find((el) => el.textContent === "Create character");
  if (!a) throw new Error("no Create character link");
  return new URL(a.getAttribute("href")!, "http://app.invalid");
};

describe("JoinCampaignForm", () => {
  it("sends Create character back here with the code from the invite link", async () => {
    await show("code=ABCD1234");
    expect(createLink().searchParams.get("returnTo")).toBe("/campaigns/join?code=ABCD1234");
  });

  it("keeps a code typed by hand too", async () => {
    await show("");
    await typeCode("wxyz9876");
    expect(createLink().searchParams.get("returnTo")).toBe("/campaigns/join?code=WXYZ9876");
  });

  it("back from the wizard, has the code and the new character picked, and joins with both", async () => {
    data.characters = [
      { id: 3, name: "Bo", campaignId: null },
      { id: 7, name: "Mira", campaignId: null },
    ];
    await show("code=ABCD1234&character=7");
    expect(container.querySelector<HTMLInputElement>("#share-code")!.value).toBe("ABCD1234");
    expect(container.querySelector<HTMLSelectElement>("#join-character")!.value).toBe("7");
    await submit();
    expect(mutate.mock.calls[0][0]).toEqual({ shareCode: "ABCD1234", characterId: 7 });
  });

  it("does not bring a character from the address that cannot be brought", async () => {
    data.characters = [
      { id: 3, name: "Bo", campaignId: null },
      { id: 7, name: "Mira", campaignId: 12 },
    ];
    await show("code=ABCD1234&character=7");
    expect(container.querySelector<HTMLSelectElement>("#join-character")!.value).toBe("");
    await submit();
    expect(mutate.mock.calls[0][0]).toEqual({ shareCode: "ABCD1234", characterId: undefined });
  });

  // With the code from an invite link, Join could be pressed before the
  // character list was here, and the player joined with no character.
  it("cannot join while the character list is loading", async () => {
    data.characters = undefined;
    await show("code=ABCD1234&character=7");
    expect(joinButton().disabled).toBe(true);
    expect(container.textContent).toContain("Loading characters...");
    expect(withoutNote()).toBe(false);
    await submit();
    expect(mutate).not.toHaveBeenCalled();
  });

  it("joins with the picked character once the list is here", async () => {
    data.characters = undefined;
    await show("code=ABCD1234&character=7");
    data.characters = [{ id: 7, name: "Mira", campaignId: null }];
    await act(async () => root.render(<JoinCampaignForm />));
    expect(joinButton().disabled).toBe(false);
    expect(withoutNote()).toBe(false);
    await submit();
    expect(mutate.mock.calls[0][0]).toEqual({ shareCode: "ABCD1234", characterId: 7 });
  });

  it("cannot join when the list failed, and offers to load it again", async () => {
    data.characters = undefined;
    data.error = new Error("offline");
    await show("code=ABCD1234");
    expect(joinButton().disabled).toBe(true);
    expect(container.querySelector("[role=alert]")!.textContent).toContain("Could not load characters");
    const retry = [...container.querySelectorAll("button")].find((b) => b.textContent === "Retry")!;
    await act(async () => retry.click());
    expect(refetch).toHaveBeenCalled();
  });

  it("says so when joining without a character, and the note goes when one is picked", async () => {
    data.characters = [{ id: 3, name: "Bo", campaignId: null }];
    await show("code=ABCD1234");
    expect(joinButton().disabled).toBe(false);
    expect(withoutNote()).toBe(true);
    const select = container.querySelector<HTMLSelectElement>("#join-character")!;
    await act(async () => {
      select.value = "3";
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(withoutNote()).toBe(false);
  });

  it("says so too when there is no free character to bring", async () => {
    data.characters = [];
    await show("code=ABCD1234");
    expect(withoutNote()).toBe(true);
    await submit();
    expect(mutate.mock.calls[0][0]).toEqual({ shareCode: "ABCD1234", characterId: undefined });
  });
});
