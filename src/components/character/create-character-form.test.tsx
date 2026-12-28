// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CHOOSABLE_RELIGION_NAMES } from "@/lib/domain/religions";
import { useLocaleStore } from "@/stores/locale-store";
import { getSystem, setSystem } from "@/systems/runtime";

// The wizard's first step refuses a reserved name ("dm", "all") before the
// player picks race and class, with a message saying why.

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, back: vi.fn() }),
  useSearchParams: () => new URLSearchParams(nav.query),
}));
const nav = { query: "" };
const attach = vi.fn();
vi.mock("@/hooks/useCampaigns", () => ({ useAttachCharacter: () => ({ mutate: attach, error: null }) }));
const mutate = vi.fn();
vi.mock("@/hooks/useCharacters", () => ({ useCreateCharacterWithSetup: () => ({ mutate, isPending: false }) }));
vi.mock("./avatar", () => ({
  Avatar: () => null,
  AvatarEditor: () => null,
  getInitialAvatarSeed: (name: string) => `seed-${name}`,
}));

const { CreateCharacterForm } = await import("./create-character-form");

let container: HTMLDivElement;
let root: Root;

beforeEach(async () => {
  mutate.mockClear();
  attach.mockClear();
  push.mockClear();
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(<CreateCharacterForm />));
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

async function typeName(value: string): Promise<void> {
  const input = container.querySelector<HTMLInputElement>("#char-name")!;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  await act(async () => {
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function next(): Promise<void> {
  const button = Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.includes("Next"));
  if (!button) throw new Error("no Next button");
  await act(async () => button.click());
}

const onNameStep = (): boolean => container.querySelector("#char-name") !== null;

describe("CreateCharacterForm name step", () => {
  it.each(["dm", " DM ", "All"])("refuses %j and stays on the name step", async (name) => {
    await typeName(name);
    await next();
    expect(onNameStep()).toBe(true);
    expect(container.textContent).toContain("reserved");
  });

  it("goes on with an ordinary name", async () => {
    await typeName("Dmitri");
    await next();
    expect(onNameStep()).toBe(false);
  });
});

async function select(index: number, value: string): Promise<void> {
  const el = container.querySelectorAll<HTMLSelectElement>("select")[index];
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!;
  await act(async () => {
    setter.call(el, value);
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
async function create(): Promise<void> {
  const button = Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.includes("Create"));
  if (!button) throw new Error("no Create button");
  await act(async () => button.click());
}

describe("CreateCharacterForm race and class step", () => {
  beforeEach(async () => {
    await typeName("Hero");
    await next();
  });

  it("does not create without a race and a class, and says why", async () => {
    await create();
    expect(mutate).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Choose a race and a class");

    const race = container.querySelectorAll<HTMLSelectElement>("select")[0].options[1].value;
    await select(0, race);
    await create();
    expect(mutate).not.toHaveBeenCalled();
  });

  it("names a religion's deity in a further language", async () => {
    const original = getSystem();
    const religion = CHOOSABLE_RELIGION_NAMES[0];
    setSystem({ ...original, texts: { religions: { es: { [original.religions.data[religion].deity]: "La deidad" } } } });
    await act(async () => useLocaleStore.setState({ locale: "es" }));
    await select(2, religion);
    expect(container.textContent).toContain("La deidad");
    await act(async () => useLocaleStore.setState({ locale: "en" }));
    setSystem(original);
  });

  it("creates with both, religion optional", async () => {
    const [race, cls] = [0, 1].map((i) => container.querySelectorAll<HTMLSelectElement>("select")[i].options[1].value);
    await select(0, race);
    await select(1, cls);
    await create();
    expect(mutate).toHaveBeenCalledTimes(1);
    expect(mutate.mock.calls[0][0].raceClass).toEqual({ race, class: cls });
    // Not started from a campaign: nothing is attached.
    await act(async () => mutate.mock.calls[0][1].onSuccess({ id: 7 }));
    expect(attach).not.toHaveBeenCalled();
  });
});

describe("CreateCharacterForm started from a campaign page", () => {
  beforeEach(async () => {
    nav.query = "returnTo=/campaigns/12";
    await act(async () => root.unmount());
    root = createRoot(container);
    await act(async () => root.render(<CreateCharacterForm />));
    await typeName("Mira");
    await next();
  });
  afterEach(() => {
    nav.query = "";
  });

  it("puts the new character into that campaign", async () => {
    const [race, cls] = [0, 1].map((i) => container.querySelectorAll<HTMLSelectElement>("select")[i].options[1].value);
    await select(0, race);
    await select(1, cls);
    await create();
    await act(async () => mutate.mock.calls[0][1].onSuccess({ id: 7 }));
    expect(attach).toHaveBeenCalledWith(7);
  });
});

describe("CreateCharacterForm started from the join page", () => {
  beforeEach(async () => {
    nav.query = `returnTo=${encodeURIComponent("/campaigns/join?code=ABCD1234")}`;
    await act(async () => root.unmount());
    root = createRoot(container);
    await act(async () => root.render(<CreateCharacterForm />));
    await typeName("Mira");
    await next();
  });
  afterEach(() => {
    nav.query = "";
  });

  it("goes back to the join page with the code and the new character picked", async () => {
    const [race, cls] = [0, 1].map((i) => container.querySelectorAll<HTMLSelectElement>("select")[i].options[1].value);
    await select(0, race);
    await select(1, cls);
    await create();
    await act(async () => mutate.mock.calls[0][1].onSuccess({ id: 7 }));
    // Joining happens on the join page, with the code: nothing is attached here.
    expect(attach).not.toHaveBeenCalled();
    const back = Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.includes("Back to campaign"));
    if (!back) throw new Error("no Back to campaign button");
    await act(async () => back.click());
    expect(push).toHaveBeenCalledWith("/campaigns/join?code=ABCD1234&character=7");
  });
});
