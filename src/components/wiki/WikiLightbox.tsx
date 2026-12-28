"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { createPortal } from "react-dom";
import { useT } from "@/lib/i18n";
import { useDialogFocus } from "@/hooks/useDialogFocus";
import { ZoomableImage } from "./ZoomableImage";

/** An uploaded picture's address: the place a wiki picture's link can point at. */
const PICTURE_URL = /^\/(?:api\/media|uploads)\/[^?#]+\.(?:webp|png|jpe?g|gif)$/i;

/**
 * The full-size picture a wiki picture links to, when the link points at a
 * different picture than the one shown (wiki-image's "full": the page shows a
 * smaller copy, the link the full-size one). Null for anything else.
 */
export function fullSizeHref(img: HTMLImageElement): string | null {
  const link = img.closest("a");
  const href = link?.getAttribute("href") ?? "";
  if (!PICTURE_URL.test(href)) return null;
  return href === img.getAttribute("src") ? null : href;
}

export function WikiLightbox() {
  const [src, setSrc] = useState<string | null>(null);
  const [alt, setAlt] = useState<string>("");
  const [full, setFull] = useState<string | null>(null);
  const { t } = useT();
  const dialog = useRef<HTMLDivElement>(null);
  useDialogFocus(dialog, src !== null);

  const close = useCallback(() => setSrc(null), []);

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      const target = e.target as HTMLElement;
      // A click on the image, or Enter on a link that holds only an image: the
      // keyboard's click lands on the link, not the image.
      let img = target.closest(".wiki-content img") as HTMLImageElement | null;
      if (!img) {
        const link = target.closest(".wiki-content a");
        const only = link?.querySelector("img");
        if (link && only && link.textContent?.trim() === "") img = only;
      }
      if (!img) return;
      e.preventDefault();
      setSrc(img.src);
      setAlt(img.alt || "");
      setFull(fullSizeHref(img));
    }

    document.addEventListener("click", handleClick);
    return () => document.removeEventListener("click", handleClick);
  }, []);

  useEffect(() => {
    if (!src) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") close();
    }
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = "";
      document.removeEventListener("keydown", onKey);
    };
  }, [src, close]);

  if (!src) return null;

  return createPortal(
    <div
      ref={dialog}
      role="dialog"
      aria-modal="true"
      aria-label={alt || t("wiki.imageViewer")}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 animate-fade-in"
      onClick={close}
    >
      <button
        onClick={close}
        className="absolute top-4 right-4 text-2xl text-text-faint hover:text-text-base z-10"
        aria-label={t("common.close")}
      >
        ✕
      </button>
      <div className="flex flex-col items-center gap-3" onClick={(e) => e.stopPropagation()}>
        <ZoomableImage key={src} src={src} fullSrc={full} alt={alt} />
        {alt && <p className="text-sm text-text-muted">{alt}</p>}
        {full && (
          <a
            href={full}
            target="_blank"
            rel="noopener"
            className="text-sm text-accent-gold underline underline-offset-2 hover:text-text-base"
          >
            {t("wiki.openFullSize")}
          </a>
        )}
      </div>
    </div>,
    document.body,
  );
}
