"use client";

import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { useT } from "@/lib/i18n";

/**
 * The account: a link to the sign-in service's own account page, where
 * password, e-mail, signing out everywhere and two-step sign-in live, and to
 * the privacy page. Without an OIDC provider only the latter.
 */
export function AccountSection({ accountUrl }: { accountUrl: string | null }) {
  const { t } = useT();
  return (
    <section>
      <h2 className="font-display text-lg text-text-base mb-4">{t("settings.account")}</h2>
      <div className="space-y-3 text-sm">
        {accountUrl && (
          <>
            <p className="text-text-muted">{t("settings.accountConsoleHint")}</p>
            <a
              href={accountUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-lg border border-border px-4 py-2 text-text-base hover:border-accent-gold hover:text-accent-gold transition-colors pointer-coarse:min-h-11"
            >
              <ExternalLink size={14} aria-hidden="true" />
              {t("settings.accountConsoleOpen")}
            </a>
          </>
        )}
        <p>
          <Link href="/privacy" className="text-accent-gold hover:underline">{t("privacy.link")}</Link>
        </p>
      </div>
    </section>
  );
}
