"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePageLocale, useT } from "@/lib/i18n";
import { getPublicSystem } from "@/systems/runtime";
import { PendingHint } from "@/components/ui/pending-hint";
import { publicPath } from "@/lib/i18n/public-path";

/**
 * Tillbakalänken i wiki-headern. Wikin ligger utanför app-skalet och länkade
 * tidigare alltid till marknadsföringssidan `/` - en inloggad spelare tappade
 * navigationen. Sessionskollen görs klient-side (fetch mot NextAuth-endpointen)
 * så wiki-sidorna kan förbli statiskt genererade.
 */
export function WikiBackLink() {
  const { t } = useT();
  const locale = usePageLocale();
  const [loggedIn, setLoggedIn] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/session")
      .then((r) => (r.ok ? r.json() : null))
      .then((s) => {
        if (!cancelled && s?.user) setLoggedIn(true);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  return (
    <Link prefetch={false}
      href={loggedIn ? "/dashboard" : publicPath("/", locale)}
      className="flex shrink-0 items-center gap-1.5 px-3 py-1.5 text-sm text-text-muted bg-bg-elevated border border-border rounded hover:text-accent-gold hover:border-accent-gold/40 transition-colors"
    >
      <span>&larr;</span>
      <span>{loggedIn ? t("sidebar.home") : getPublicSystem().theme.name}</span>
      <PendingHint />
    </Link>
  );
}
