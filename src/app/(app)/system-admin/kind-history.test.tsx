// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useLocaleStore } from "@/stores/locale-store";
import type { KindHistory as History } from "@/lib/db/queries/system-data";
import { KindHistory } from "./kind-history";

// A kind's earlier versions in /system-admin: the list is fetched
// when the admin opens it, shows when each version was saved, by whom (or
// "unknown") and its size, newest first as the server sends it, and a restore
// asks first and names the version it puts back.

const HISTORY: History = {
  current: { savedAt: "2026-11-29T10:00:00.000Z", savedBy: "Ture" },
  versions: [
    { id: 12, savedAt: "2026-11-28T09:30:00.000Z", savedBy: "Mira", bytes: 5_300 },
    { id: 7, savedAt: "2026-11-20T08:00:00.000Z", savedBy: null, bytes: 200 },
  ],
};

let root: Root;
let host: HTMLDivElement;
let answer: () => Response;
const fetched = vi.fn();
const onRestore = vi.fn();
const confirm = vi.fn();

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

async function show(props: { dirty?: boolean; busy?: boolean } = {}): Promise<void> {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <KindHistory kind="races" dirty={props.dirty ?? false} busy={props.busy ?? false} onRestore={onRestore} />
      </QueryClientProvider>,
    ),
  );
}

const button = (name: string): HTMLButtonElement => {
  const found = [...host.querySelectorAll("button")].filter((b) => b.textContent === name);
  if (found.length === 0) throw new Error(`no button "${name}"`);
  return found[0];
};
const click = async (el: HTMLElement): Promise<void> => {
  await act(async () => el.click());
  // The fetch and the render after it.
  await act(async () => new Promise((r) => setTimeout(r, 0)));
};
const rows = (): string[] => [...host.querySelectorAll("li")].map((li) => li.textContent ?? "");
const local = (iso: string): string => new Date(iso).toLocaleString("en-GB");

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  useLocaleStore.setState({ locale: "en" });
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  answer = () => json(HISTORY);
  fetched.mockReset();
  onRestore.mockReset();
  confirm.mockReset();
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    fetched(String(input));
    return answer();
  });
  vi.stubGlobal("confirm", confirm);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("KindHistory", () => {
  it("asks the server only when opened, and lists the versions with when, who and size", async () => {
    await show();
    expect(fetched).not.toHaveBeenCalled();
    expect(host.querySelector("li")).toBeNull();

    await click(button("History"));
    expect(fetched).toHaveBeenCalledWith("/api/system-admin/races/history");
    expect(host.textContent).toContain(`Current version: saved ${local("2026-11-29T10:00:00.000Z")} by Ture.`);
    expect(rows()).toEqual([
      `${local("2026-11-28T09:30:00.000Z")}Mira5 kBRestore this version`,
      `${local("2026-11-20T08:00:00.000Z")}unknown1 kBRestore this version`,
    ]);
  });

  it("restores the version the admin confirms, and nothing when they cancel", async () => {
    await show();
    await click(button("History"));
    const [, older] = [...host.querySelectorAll("li button")] as HTMLButtonElement[];

    confirm.mockReturnValue(false);
    await click(older);
    expect(onRestore).not.toHaveBeenCalled();

    confirm.mockReturnValue(true);
    await click(older);
    expect(confirm).toHaveBeenLastCalledWith(
      `Restore the version saved ${local("2026-11-20T08:00:00.000Z")}? It replaces the current one for every group, and the current one stays in the history.`,
    );
    expect(onRestore).toHaveBeenCalledWith(7);
  });

  it("says that unsaved changes are lost when the editor has some", async () => {
    confirm.mockReturnValue(true);
    await show({ dirty: true });
    await click(button("History"));
    await click(host.querySelector("li button") as HTMLButtonElement);
    expect(confirm.mock.calls[0][0]).toMatch(/ Your unsaved changes are lost\.$/);
    expect(onRestore).toHaveBeenCalledWith(12);
  });

  it("offers no restore while a save is under way", async () => {
    await show({ busy: true });
    await click(button("History"));
    const restores = [...host.querySelectorAll("li button")] as HTMLButtonElement[];
    expect(restores).toHaveLength(2);
    expect(restores.every((b) => b.disabled)).toBe(true);
  });

  it("says so when there is no earlier version, in the reader's language", async () => {
    useLocaleStore.setState({ locale: "sv" });
    answer = () => json({ current: null, versions: [] });
    await show();
    await click(button("Historik"));
    expect(host.textContent).toContain("Inga tidigare versioner än.");
    expect(host.textContent).not.toContain("Nuvarande version");
  });

  it("shows why the list did not load", async () => {
    answer = () => json({ error: "Forbidden" }, 403);
    await show();
    await click(button("History"));
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("Could not load the history: Forbidden");
  });
});
