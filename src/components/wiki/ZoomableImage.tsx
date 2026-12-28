"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useT } from "@/lib/i18n";

type View = { scale: number; x: number; y: number };
const FIT: View = { scale: 1, x: 0, y: 0 };
const STEP = 1.5;

/** Keeps the zoomed picture covering its box: no empty edge can be dragged into view. */
export function clampView(v: View, w: number, h: number, maxScale: number): View {
  const scale = Math.min(Math.max(v.scale, 1), maxScale);
  const x = Math.min(0, Math.max(w - w * scale, v.x));
  const y = Math.min(0, Math.max(h - h * scale, v.y));
  return { scale, x, y };
}

/** The view zoomed by `factor` around the point (px, py) in the box, which stays put. */
export function zoomAt(v: View, factor: number, px: number, py: number, w: number, h: number, maxScale: number): View {
  const scale = Math.min(Math.max(v.scale * factor, 1), maxScale);
  const k = scale / v.scale;
  return clampView({ scale, x: px - (px - v.x) * k, y: py - (py - v.y) * k }, w, h, maxScale);
}

/**
 * A picture in the wiki's image viewer that can be zoomed (wheel, pinch,
 * double click, buttons, + - 0) and dragged. When the picture links to a
 * full-size copy, that copy is loaded on the first zoom and shown instead.
 */
export function ZoomableImage({ src, fullSrc, alt }: { src: string; fullSrc: string | null; alt: string }) {
  const { t } = useT();
  const box = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>(FIT);
  const [shown, setShown] = useState(src);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [maxScale, setMaxScale] = useState(4);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<number | null>(null);

  const apply = useCallback(
    (next: (v: View) => View) => setView((v) => (size ? next(v) : v)),
    [size],
  );
  const zoom = useCallback(
    (factor: number, cx?: number, cy?: number) => {
      if (!size) return;
      apply((v) => zoomAt(v, factor, cx ?? size.w / 2, cy ?? size.h / 2, size.w, size.h, maxScale));
    },
    [apply, size, maxScale],
  );

  // The full-size copy, once the picture is zoomed in.
  useEffect(() => {
    if (!fullSrc || shown === fullSrc || view.scale <= 1.01) return;
    const pic = new Image();
    pic.onload = () => setShown(fullSrc);
    pic.src = fullSrc;
  }, [fullSrc, shown, view.scale]);

  // The wheel needs a listener that is not passive, to keep the page from scrolling.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    function onWheel(e: WheelEvent) {
      e.preventDefault();
      const r = el!.getBoundingClientRect();
      zoom(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX - r.left, e.clientY - r.top);
    }
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoom]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "+" || e.key === "=") zoom(STEP);
      else if (e.key === "-") zoom(1 / STEP);
      else if (e.key === "0") setView(FIT);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [zoom]);

  function onLoad(e: React.SyntheticEvent<HTMLImageElement>) {
    if (size) return;
    const img = e.currentTarget;
    const w = img.clientWidth;
    const h = img.clientHeight;
    setSize({ w, h });
    // Up to the picture's own pixels, and further when a full-size copy is loaded.
    const own = img.naturalWidth / Math.max(w, 1);
    setMaxScale(Math.min(12, Math.max(4, fullSrc ? own * 4 : own)));
  }

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  }
  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const before = pointers.current.get(e.pointerId);
    if (!before || !size) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const all = [...pointers.current.values()];
    if (all.length === 2) {
      const d = Math.hypot(all[0].x - all[1].x, all[0].y - all[1].y);
      const r = e.currentTarget.getBoundingClientRect();
      if (pinch.current) zoom(d / pinch.current, (all[0].x + all[1].x) / 2 - r.left, (all[0].y + all[1].y) / 2 - r.top);
      pinch.current = d;
      return;
    }
    apply((v) => clampView({ ...v, x: v.x + e.clientX - before.x, y: v.y + e.clientY - before.y }, size.w, size.h, maxScale));
  }
  function onPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
  }
  function onDoubleClick(e: React.MouseEvent<HTMLDivElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    if (view.scale > 1.01) setView(FIT);
    else zoom(3, e.clientX - r.left, e.clientY - r.top);
  }

  const button = "w-9 h-9 rounded-md border border-accent-gold/40 bg-black/60 text-text-base hover:bg-black/80 disabled:opacity-40";
  return (
    <div className="flex flex-col items-center gap-2">
      <div
        ref={box}
        className="relative overflow-hidden rounded-lg border border-accent-gold/40 touch-none select-none"
        style={{ cursor: view.scale > 1.01 ? "grab" : "zoom-in", ...(size ? { width: size.w, height: size.h } : {}) }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={onDoubleClick}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- wiki pictures are served as-is from /api/media */}
        <img
          src={shown}
          alt={alt}
          draggable={false}
          onLoad={onLoad}
          className="block max-w-[90vw] max-h-[80vh] object-contain"
          style={{
            ...(size ? { width: size.w, height: size.h } : {}),
            transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
            transformOrigin: "0 0",
          }}
        />
      </div>
      <div className="flex items-center gap-2">
        <button type="button" className={button} onClick={() => zoom(1 / STEP)} disabled={view.scale <= 1.01} aria-label={t("wiki.zoomOut")}>
          −
        </button>
        <button type="button" className={button} onClick={() => setView(FIT)} disabled={view.scale <= 1.01} aria-label={t("wiki.zoomReset")}>
          ⟲
        </button>
        <button type="button" className={button} onClick={() => zoom(STEP)} disabled={view.scale >= maxScale - 0.01} aria-label={t("wiki.zoomIn")}>
          +
        </button>
      </div>
    </div>
  );
}
