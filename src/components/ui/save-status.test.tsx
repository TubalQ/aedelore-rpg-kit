// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { SaveStatusPill } from "./save-status";
import { ApiError } from "@/lib/api/client";
import { onlineManager } from "@tanstack/react-query";
import type { SaveStatus } from "@/hooks/useAutosave";

// A refused save says why. Signed out in another tab, the pill used
// to say only "Save failed" while every retry got a 401.

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

describe("SaveStatusPill on a failed save", () => {
  let root: Root;
  let container: HTMLDivElement;
  const show = (error: unknown): string => {
    act(() => root.render(<SaveStatusPill status="error" onRetry={() => {}} error={error} />));
    return container.textContent ?? "";
  };

  beforeEach(() => {
    container = document.createElement("div");
    root = createRoot(container);
  });
  afterEach(() => act(() => root.unmount()));

  it("says the user is signed out on a 401", () => {
    expect(show(new ApiError(401, { error: "Unauthorized" }))).toContain("You are signed out");
  });

  it("gives the server's reason for another refusal", () => {
    expect(show(new ApiError(404, { error: "Session not found or locked" }))).toContain("Session not found or locked");
  });

  it("stays short for a dropped connection or a server error", () => {
    expect(show(new TypeError("Failed to fetch"))).toBe("Save failedRetry");
    expect(show(new ApiError(502, { error: "Bad gateway" }))).toBe("Save failedRetry");
  });
});

// Offline, React Query holds the save until the connection is
// back. The pill said "Saving..." with a spinner for as long as that took.
describe("SaveStatusPill offline", () => {
  let root: Root;
  let container: HTMLDivElement;
  const show = (status: SaveStatus, error?: unknown): string => {
    act(() => root.render(<SaveStatusPill status={status} onRetry={() => {}} error={error} />));
    return container.textContent ?? "";
  };

  beforeEach(() => {
    container = document.createElement("div");
    root = createRoot(container);
    act(() => onlineManager.setOnline(false));
  });
  afterEach(() => {
    act(() => root.unmount());
    onlineManager.setOnline(true);
  });

  it("says it waits for the connection instead of saving", () => {
    expect(show("saving")).toBe("Waiting for connection");
    expect(show("unsaved")).toBe("Waiting for connection");
    expect(show("error", new TypeError("Failed to fetch"))).toBe("Waiting for connection");
  });

  it("still gives a refusal's reason", () => {
    expect(show("error", new ApiError(401, { error: "Unauthorized" }))).toContain("You are signed out");
  });

  it("goes back to saving when the connection returns", () => {
    expect(show("saving")).toBe("Waiting for connection");
    act(() => onlineManager.setOnline(true));
    expect(container.textContent).toBe("Saving...");
  });
});
