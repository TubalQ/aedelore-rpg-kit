import Link from "next/link";
import { T } from "@/components/ui/t";
import { WikiLocaleSwitch } from "@/components/wiki/WikiLocaleSwitch";
import { HOME_NAV_ITEM } from "@/lib/layout/nav-items";
import type { LandingConfig } from "@/systems/types";

const linkCls = "inline-flex min-h-11 items-center whitespace-nowrap transition-colors hover:text-accent-gold";

/**
 * The landing's floating bar: it stays at the top while the page scrolls under
 * it. The landing's links, the language switch and the way in: Sign in
 * for a visitor; for a signed-in player the way into the app, which used
 * to be Sign in too and made a returning player think they had been signed out.
 */
export function LandingNav({ landing, signedIn }: { landing: Pick<LandingConfig, "sideNav">; signedIn: boolean }) {
  return (
    <nav className="fixed inset-x-2 top-2 z-50 flex items-center justify-between gap-x-2 rounded-full border border-accent-gold/45 bg-[rgba(9,13,28,.78)] px-4 text-[13px] text-white shadow-[0_10px_30px_rgba(0,0,0,.45)] backdrop-blur-md md:inset-x-auto md:left-1/2 md:top-3 md:-translate-x-1/2 md:gap-x-7 md:px-6 md:py-0.5 md:text-sm">
      {landing.sideNav.map(({ href, label }) => (
        <Link key={href} href={href} className={linkCls}>
          {label}
        </Link>
      ))}
      <WikiLocaleSwitch />
      <Link href={signedIn ? HOME_NAV_ITEM.href : "/login"} className={linkCls}>
        <T k={signedIn ? HOME_NAV_ITEM.labelKey : "common.signIn"} />
      </Link>
    </nav>
  );
}
