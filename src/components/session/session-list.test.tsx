// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SessionSummary } from "@/lib/schemas/session";
import { useLocaleStore } from "@/stores/locale-store";

// The DM's session list says of each session whether it
// is planned (the players do not see it), started or locked.

vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
const { SessionList } = await import("./session-list");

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
});

const session = (n: number, status: SessionSummary["status"], started: boolean): SessionSummary => ({
  id: n, campaignId: 1, sessionNumber: n, title: `S${n}`, date: null, status, started,
  createdAt: new Date(), updatedAt: new Date(), encounters: [],
});

describe("SessionList", () => {
  it("labels each session planned, started or locked", async () => {
    await act(async () =>
      root.render(<SessionList sessions={[session(1, "locked", true), session(2, "active", true), session(3, "active", false)]} onDelete={() => {}} />),
    );
    const rows = Array.from(container.querySelectorAll("a")).map((a) => a.textContent ?? "");
    expect(rows[0]).toContain("Locked");
    expect(rows[1]).toContain("Started");
    expect(rows[2]).toContain("Planned");
  });
});
