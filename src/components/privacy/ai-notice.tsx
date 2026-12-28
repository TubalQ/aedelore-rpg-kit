"use client";

import Link from "next/link";
import { useT } from "@/lib/i18n";

/**
 * The one sentence about AI assistants: a member who connects
 * one lets it read what that member sees. On the join page and the player's
 * campaign page, with the same key as under "who sees what" on /privacy.
 */
export function AiNotice() {
  const { t } = useT();
  return (
    <p className="text-xs text-text-faint">
      {t("privacy.aiNotice")}{" "}
      <Link href="/privacy#access" className="text-text-muted hover:text-accent-gold hover:underline">{t("privacy.link")}</Link>
    </p>
  );
}
