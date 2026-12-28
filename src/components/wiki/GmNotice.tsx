"use client";

import type { ReactNode, SyntheticEvent } from "react";
import { T } from "@/components/ui/t";
import { gmNoticeCookies } from "@/lib/wiki/gm-notice";

type Props = {
  bookSlug: string;
  /** The reader has read on past the notice in this book before: open from the start. */
  readOn: boolean;
  children: ReactNode;
};

// The text of a book written for the game master, closed behind a spoiler
// notice. The notice is the summary of a <details>, so one click opens the
// text without JavaScript too. With it, reading on is remembered for the book
// (lib/wiki/gm-notice.ts), and the next page of the book opens by itself.
export function GmNotice({ bookSlug, readOn, children }: Props) {
  function onToggle(e: SyntheticEvent<HTMLDetailsElement>): void {
    if (!e.currentTarget.open) return;
    for (const cookie of gmNoticeCookies(bookSlug, window.location.protocol === "https:")) document.cookie = cookie;
  }

  return (
    <details data-gm-gate="" open={readOn} onToggle={onToggle} className="group/gm">
      <summary className="mb-8 block cursor-pointer list-none rounded-lg border border-accent-gold/40 bg-bg-surface p-6 group-open/gm:hidden [&::-webkit-details-marker]:hidden">
        <span className="block font-display text-xl text-accent-gold">
          <T k="wiki.gmNoticeTitle" />
        </span>
        <span className="mt-2 block text-sm text-text-muted">
          <T k="wiki.gmNoticeText" />
        </span>
        <span className="mt-4 inline-block rounded-md bg-accent-gold px-4 py-2 text-sm font-semibold text-bg-base transition-all hover:brightness-110">
          <T k="wiki.gmNoticeContinue" />
        </span>
      </summary>
      {children}
    </details>
  );
}
