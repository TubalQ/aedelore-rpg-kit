// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReadyCampaignSummary } from "@/lib/schemas/ready-campaign";

// Färdiga kampanjer, Publicerade kampanjer and the wiki book that lists
// them filter on language by ?lang=, as links with the active one
// aria-current. All (no parameter) is the default. A filter that leaves
// nothing says so; an empty list says what it said before, with no filter.

const nav = vi.hoisted(() => ({ query: "" }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(nav.query) }));
vi.mock("next/link", () => ({
  default: ({ href, children, prefetch: _prefetch, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
const data = vi.hoisted(() => ({ list: [] as ReadyCampaignSummary[] }));
vi.mock("@/hooks/useReadyCampaigns", () => ({
  useReadyCampaigns: () => ({ data: data.list, isLoading: false, error: null }),
  usePublishedCampaigns: () => ({ data: data.list.map((c) => ({ ...c, status: "draft" })), isLoading: false, error: null }),
}));

const { ReadyCampaignList } = await import("./ready-campaign-list");
const { PublishedCampaignList } = await import("./published-campaign-list");
const { ReadyCampaignCatalog } = await import("@/components/wiki/ReadyCampaignCatalog");
const { useLocaleStore } = await import("@/stores/locale-store");

const CAMPAIGNS: ReadyCampaignSummary[] = [
  { id: 1, name: "Frostens äventyr", description: "", lang: "sv", sessionCount: 2 },
  { id: 2, name: "The Sunken Keep", description: "", lang: "en", sessionCount: 3 },
  { id: 3, name: "Vargarnas natt", description: "", lang: "sv", sessionCount: 1 },
];

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useLocaleStore.setState({ locale: "en" });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  nav.query = "";
  data.list = [];
});

const names = (): string[] => [...container.querySelectorAll("h2")].map((h) => h.textContent ?? "");
const filterLinks = (): HTMLAnchorElement[] => [...container.querySelectorAll<HTMLAnchorElement>("nav a")];
const current = (): string[] => filterLinks().filter((a) => a.getAttribute("aria-current") === "page").map((a) => a.textContent ?? "");

async function showList(query: string, list: ReadyCampaignSummary[] = CAMPAIGNS): Promise<void> {
  nav.query = query;
  data.list = list;
  await act(async () => root.render(<ReadyCampaignList />));
}

describe("ReadyCampaignList's language filter", () => {
  it("shows every campaign by default, with All current", async () => {
    await showList("");
    expect(names()).toEqual(["Frostens äventyr", "The Sunken Keep", "Vargarnas natt"]);
    expect(filterLinks().map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["All", "/ready-campaigns"],
      ["Svenska", "/ready-campaigns?lang=sv"],
      ["English", "/ready-campaigns?lang=en"],
      ["Español", "/ready-campaigns?lang=es"],
    ]);
    expect(current()).toEqual(["All"]);
  });

  it("shows only the language in ?lang=", async () => {
    await showList("lang=sv");
    expect(names()).toEqual(["Frostens äventyr", "Vargarnas natt"]);
    expect(current()).toEqual(["Svenska"]);
  });

  it("treats an unknown value as All", async () => {
    await showList("lang=de");
    expect(names()).toHaveLength(3);
    expect(current()).toEqual(["All"]);
  });

  it("says there are none in the language when the filter leaves nothing", async () => {
    await showList("lang=en", [CAMPAIGNS[0]!]);
    expect(names()).toEqual([]);
    expect(container.textContent).toContain("There are no campaigns in that language.");
    expect(filterLinks()).toHaveLength(4);
  });

  it("keeps the empty text and hides the filter when there are no campaigns at all", async () => {
    await showList("lang=en", []);
    expect(container.textContent).toContain("There are no ready campaigns yet.");
    expect(filterLinks()).toHaveLength(0);
  });
});

describe("PublishedCampaignList's language filter", () => {
  it("filters the admin's list and links on its own address", async () => {
    nav.query = "lang=en";
    data.list = CAMPAIGNS;
    await act(async () => root.render(<PublishedCampaignList />));
    expect(names()).toEqual(["The Sunken Keep"]);
    expect(filterLinks()[2]?.getAttribute("href")).toBe("/published-campaigns?lang=en");
    expect(current()).toEqual(["English"]);
  });
});

describe("the wiki catalog's language filter", () => {
  const entries = CAMPAIGNS.map((c) => ({ id: c.id, name: c.name, blurb: "", lang: c.lang }));

  it("shows the language it is given, with links on the book's address", async () => {
    await act(async () => root.render(<ReadyCampaignCatalog entries={entries} basePath="/wiki/ready" lang="sv" />));
    expect(names()).toEqual(["Frostens äventyr", "Vargarnas natt"]);
    expect(filterLinks()[0]?.getAttribute("href")).toBe("/wiki/ready");
    expect(current()).toEqual(["Svenska"]);
  });

  it("hides the filter when nothing is published", async () => {
    await act(async () => root.render(<ReadyCampaignCatalog entries={[]} basePath="/wiki/ready" lang={null} />));
    expect(filterLinks()).toHaveLength(0);
  });
});
