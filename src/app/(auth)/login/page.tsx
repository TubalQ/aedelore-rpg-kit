import type { Metadata } from "next";
import Link from "next/link";
import { auth } from "@/lib/auth/config";
import { redirect } from "next/navigation";
import { SignInButtons } from "@/components/auth/SignInButtons";
import { safeCallback } from "@/lib/auth/safe-callback";
import { PasswordSignIn } from "@/components/auth/PasswordSignIn";
import { passwordAuthEnabled } from "@/lib/auth/credentials";
import { translate, type TranslationKey } from "@/lib/i18n";
import { getRequestLocale } from "@/lib/i18n/request-locale";
import { publicPath } from "@/lib/i18n/public-path";

export const dynamic = "force-dynamic";

// Every app page redirects a signed-out visitor, search engines too, to the login.
export const metadata: Metadata = { robots: { index: false } };

type Props = {
  searchParams: Promise<{ error?: string; callbackUrl?: string }>;
};


// NextAuth redirects here with ?error=<code> when a sign-in fails. Codes we can
// actually explain get a real sentence; the rest fall back to something honest
// rather than a bare code.
function errorKey(code: string | undefined): TranslationKey | null {
  if (!code) return null;
  switch (code) {
    case "OAuthAccountNotLinked":
      return "login.error.notLinked";
    case "AccessDenied":
      return "login.error.denied";
    case "CredentialsSignin":
      return "login.error.credentials";
    case "Verification":
      return "login.error.expired";
    default:
      return "login.error.other";
  }
}

export default async function LoginPage({ searchParams }: Props) {
  const { error, callbackUrl } = await searchParams;
  const next = safeCallback(callbackUrl);
  const session = await auth();
  if (session) redirect(next);

  const keycloakEnabled = !!process.env.AUTH_KEYCLOAK_ISSUER;
  const passwordEnabled = passwordAuthEnabled();
  const problem = errorKey(error);
  const locale = await getRequestLocale();
  // The client components' labels are translated here, where every language
  // is: after a soft navigation the browser may hold another language's dictionary.
  const signIn = translate("login.signIn", locale);
  const createAccount = translate("login.createAccount", locale);

  return (
    <div className="rounded-md border border-border bg-gradient-to-b from-bg-surface/75 to-bg-base/85 p-10 text-center shadow-2xl backdrop-blur-md">
      <svg
        viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"
        className="mx-auto mb-5 h-14 w-14 text-accent-gold drop-shadow-[0_0_14px_rgba(201,168,76,.35)]"
      >
        <circle cx="32" cy="32" r="27" opacity=".55" />
        <circle cx="32" cy="32" r="21" opacity=".3" />
        <path d="M32 12 L45 46 H19 Z" />
        <path d="M24 38 H40" />
        <path d="M32 6 V12 M32 52 V58 M6 32 H12 M52 32 H58" opacity=".7" />
      </svg>

      <h1 className="font-display text-3xl font-semibold text-accent-gold">
        {translate("login.title", locale)}
      </h1>
      <p className="mt-2 font-display text-base italic text-text-muted">
        {translate("login.tagline", locale)}
      </p>

      {problem && (
        <p
          role="alert"
          className="mt-6 rounded-md border border-accent-red/40 bg-accent-red/10 px-4 py-3 text-left text-sm text-accent-red"
        >
          {translate(problem, locale)}
        </p>
      )}

      <div className="mt-8 space-y-6">
        {passwordEnabled && (
          <PasswordSignIn
            callbackUrl={next}
            labels={{ email: translate("login.email", locale), password: translate("login.password", locale), signIn, createAccount }}
          />
        )}
        {passwordEnabled && keycloakEnabled && (
          <p className="text-xs uppercase tracking-widest text-text-faint">{translate("login.or", locale)}</p>
        )}
        {(keycloakEnabled || !passwordEnabled) && (
          <SignInButtons
            labels={{ unavailable: translate("login.unavailable", locale), sso: translate("login.sso", locale), signIn, createAccount }}
            keycloak={keycloakEnabled}
            callbackUrl={next}
            ssoOnly={passwordEnabled}
          />
        )}
      </div>

      <p className="mt-8 text-xs">
        <Link href={publicPath("/privacy", locale)} className="text-text-muted hover:text-accent-gold hover:underline">{translate("privacy.link", locale)}</Link>
      </p>
    </div>
  );
}
