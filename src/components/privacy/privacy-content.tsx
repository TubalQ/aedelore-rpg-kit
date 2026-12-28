"use client";

import Link from "next/link";
import { usePageLocale, useT } from "@/lib/i18n";
import { paragraphs, privacySections } from "@/lib/privacy/sections";
import { ContactEmail } from "./contact-email";
import { publicPath } from "@/lib/i18n/public-path";
import { FORUM_URL } from "@/lib/layout/nav-items";

function Paragraphs({ text }: { text: string }) {
  return (
    <>
      {paragraphs(text).map((p, i) => (
        <p key={i} className="whitespace-pre-line">{p}</p>
      ))}
    </>
  );
}

/**
 * The text of /privacy in the reader's language. The AI sentence stands under
 * "who sees what", the same key as on the join page and the
 * player's campaign page; the contact address comes from the instance settings.
 * The forum's section shows only on an installation that has a forum.
 */
export function PrivacyContent({ contactEmail }: { contactEmail: string | null }) {
  const { t } = useT();
  const locale = usePageLocale();
  return (
    <article className="space-y-8">
      <header className="space-y-4">
        <Link href={publicPath("/", locale)} className="text-sm text-accent-gold hover:underline">← {t("privacy.back")}</Link>
        <h1 className="font-display text-3xl text-accent-gold">{t("privacy.title")}</h1>
        <div className="space-y-3 text-text-muted"><Paragraphs text={t("privacy.intro")} /></div>
      </header>
      {privacySections(FORUM_URL).map((s) => (
        <section key={s.id} id={s.id} aria-labelledby={`privacy-${s.id}`} className="scroll-mt-6 space-y-3">
          <h2 id={`privacy-${s.id}`} className="font-display text-xl text-text-base">{t(s.title)}</h2>
          <div className="space-y-3 text-sm leading-relaxed text-text-muted">
            <Paragraphs text={t(s.body)} />
            {s.id === "access" && <p>{t("privacy.aiNotice")}</p>}
            {s.id === "contact" && contactEmail && <ContactEmail email={contactEmail} />}
          </div>
        </section>
      ))}
    </article>
  );
}
