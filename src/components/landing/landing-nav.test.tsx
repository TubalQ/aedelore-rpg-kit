// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { activeSystem } from "@/systems";

// The landing's nav said Sign in also to a signed-in player, who then
// thought they had been signed out. Signed in, it leads into the app.

vi.mock("next/link", () => ({
  default: ({ href, children, prefetch: _prefetch, ...rest }: { href: string; children: React.ReactNode; prefetch?: boolean }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock("next/navigation", () => ({ usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

const { LandingNav } = await import("./landing-nav");

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

/** The nav's last link: the account link after the landing's own links. */
const accountLink = (): [string, string] => {
  const a = [...container.querySelectorAll("a")].at(-1);
  return [a?.getAttribute("href") ?? "", a?.textContent ?? ""];
};

describe("the landing's nav", () => {
  const { landing } = activeSystem;

  it("offers Sign in to a visitor", async () => {
    await act(async () => root.render(<LandingNav landing={landing} signedIn={false} />));
    expect(accountLink()).toEqual(["/login", "Sign in"]);
  });

  it("leads a signed-in player into the app instead of to Sign in", async () => {
    await act(async () => root.render(<LandingNav landing={landing} signedIn />));
    expect(accountLink()).toEqual(["/dashboard", "Home"]);
    expect(container.textContent).not.toContain("Sign in");
  });

  it("lets anyone switch the language", async () => {
    await act(async () => root.render(<LandingNav landing={landing} signedIn={false} />));
    const links = [...container.querySelectorAll("a[hreflang]")].map((a) => [a.getAttribute("hreflang"), a.getAttribute("href")]);
    expect(links.sort()).toEqual([["en", "/"], ["es", "/es"], ["sv", "/sv"]]);
  });
});
