"use client";

import { useEffect, useRef, type RefObject } from "react";

const FOCUSABLE = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type=hidden])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "summary",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

/**
 * The open dialogs, in the order they opened. Only the last one answers Tab
 * and Escape: a dialog opened from a panel that is itself a dialog (a card's
 * chip in the plan view's narrow-screen panel) holds the keys alone. Every
 * dialog listens on `document`, the node Next.js renders the React root on,
 * so stopping the event inside the inner dialog cannot keep it from the outer.
 */
const openDialogs: object[] = [];

/** The elements Tab can reach inside `root`, in order. */
export function focusableIn(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => !el.closest("[inert]") && !el.hidden);
}

/**
 * Keyboard focus for a modal dialog or drawer:
 * while `open`, focus moves into `ref` (to the element marked
 * `data-autofocus`, else the first one Tab reaches; use the mark in place of
 * `autoFocus`, which takes focus before the opener is known), Tab and
 * Shift+Tab go round inside it, and
 * Escape calls `onEscape` when given. While a dialog opened after it is
 * open, it leaves both keys to that one. When it closes or unmounts, focus
 * goes back to what had it before, usually the button that opened it.
 */
export function useDialogFocus(ref: RefObject<HTMLElement | null>, open: boolean, onEscape?: () => void): void {
  const escapeRef = useRef(onEscape);
  useEffect(() => {
    escapeRef.current = onEscape;
  }, [onEscape]);

  useEffect(() => {
    const root = ref.current;
    if (!open || !root) return;
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!root.contains(document.activeElement)) {
      const first = root.querySelector<HTMLElement>("[data-autofocus]") ?? focusableIn(root)[0];
      if (first) first.focus();
      else {
        if (!root.hasAttribute("tabindex")) root.setAttribute("tabindex", "-1");
        root.focus();
      }
    }

    const self = {};
    openDialogs.push(self);
    const onKey = (e: KeyboardEvent) => {
      if (openDialogs.at(-1) !== self) return;
      if (e.key === "Escape" && escapeRef.current) {
        escapeRef.current();
        return;
      }
      if (e.key !== "Tab") return;
      const items = focusableIn(root);
      if (items.length === 0) {
        e.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      const inside = active instanceof Node && root.contains(active);
      if (e.shiftKey && (active === first || !inside)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !inside)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      openDialogs.splice(openDialogs.indexOf(self), 1);
      if (before && before.isConnected) before.focus();
    };
  }, [ref, open]);
}
