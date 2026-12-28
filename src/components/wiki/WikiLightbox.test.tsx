// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WikiLightbox } from "./WikiLightbox";
import { clampView, zoomAt } from "./ZoomableImage";

// With the mouse, an image in the wiki opened the viewer, but Enter on the
// image link followed the link to the image file itself.

let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  document.body.innerHTML = `
    <div class="wiki-content">
      <a id="image-link" href="/uploads/images/wiki/map.jpg"><img id="map" src="/uploads/images/wiki/map.jpg" alt="Map" /></a>
      <a id="text-link" href="/wiki/book/page">A page <img src="/uploads/images/wiki/icon.png" alt="" /></a>
      <a id="full-link" href="/api/media/wiki/wiki-2-full.webp"><img id="small" src="/api/media/wiki/wiki-1-small.webp" alt="World map" /></a>
    </div>`;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root.render(<WikiLightbox />));
});

afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

const viewer = (): Element | null => document.querySelector('[role="dialog"]');

describe("wiki image viewer", () => {
  it("opens on a click on the image", () => {
    act(() => {
      document.getElementById("map")!.click();
    });
    expect(viewer()?.getAttribute("aria-label")).toBe("Map");
  });

  it("opens on Enter on a link that holds only the image, instead of following it", () => {
    const event = new MouseEvent("click", { bubbles: true, cancelable: true });
    act(() => {
      document.getElementById("image-link")!.dispatchEvent(event);
    });
    expect(viewer()?.getAttribute("aria-label")).toBe("Map");
    expect(event.defaultPrevented).toBe(true);
  });

  it("leaves a text link with an image in it alone", () => {
    const event = new MouseEvent("click", { bubbles: true, cancelable: true });
    act(() => {
      document.getElementById("text-link")!.dispatchEvent(event);
    });
    expect(viewer()).toBeNull();
    expect(event.defaultPrevented).toBe(false);
  });

  it("links to the full-size picture when the image's link points at another picture", () => {
    act(() => {
      document.getElementById("small")!.click();
    });
    const full = viewer()?.querySelector('a[target="_blank"]');
    expect(full?.getAttribute("href")).toBe("/api/media/wiki/wiki-2-full.webp");
  });

  it("shows no full-size link when the image links to itself", () => {
    act(() => {
      document.getElementById("map")!.click();
    });
    expect(viewer()?.querySelector('a[target="_blank"]')).toBeNull();
  });

  it("has zoom buttons in the viewer", () => {
    act(() => {
      document.getElementById("small")!.click();
    });
    expect(viewer()?.querySelector('button[aria-label="Zoom in"]')).not.toBeNull();
  });
});

describe("zooming a picture", () => {
  it("keeps the point under the pointer in place", () => {
    const v = zoomAt({ scale: 1, x: 0, y: 0 }, 2, 100, 50, 400, 200, 8);
    expect(v).toEqual({ scale: 2, x: -100, y: -50 });
  });

  it("never zooms out past the whole picture or in past the limit", () => {
    expect(zoomAt({ scale: 1, x: 0, y: 0 }, 0.5, 10, 10, 400, 200, 8).scale).toBe(1);
    expect(zoomAt({ scale: 6, x: 0, y: 0 }, 4, 0, 0, 400, 200, 8).scale).toBe(8);
  });

  it("does not let the picture be dragged off its box", () => {
    expect(clampView({ scale: 2, x: 50, y: -900 }, 400, 200, 8)).toEqual({ scale: 2, x: 0, y: -200 });
  });
});
