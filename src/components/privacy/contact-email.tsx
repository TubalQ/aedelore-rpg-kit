"use client";

import { useT } from "@/lib/i18n";

/** The instance's contact address (app_settings.contactEmail) as a mail link. */
export function ContactEmail({ email }: { email: string }) {
  const { t } = useT();
  const [before, after = ""] = t("privacy.contactEmail").split("{email}");
  return (
    <p className="text-text-base">
      {before}
      <a href={`mailto:${email}`} className="text-accent-gold hover:underline">{email}</a>
      {after}
    </p>
  );
}
