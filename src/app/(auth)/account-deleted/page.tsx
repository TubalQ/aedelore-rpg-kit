import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { T } from "@/components/ui/t";
import { ACCOUNT_DELETED_PATH, offersSignInStep, signInDeletionStatus } from "@/lib/auth/account-deleted";
import { deleteStepConfig, keycloakDeleteAccountUrl } from "@/lib/auth/keycloak-account";
import { getSettings } from "@/lib/db/queries/app-settings";
import { getRequestLocale } from "@/lib/i18n/request-locale";
import { ContactEmail } from "@/components/privacy/contact-email";

export const metadata: Metadata = { robots: { index: false } };
export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/** What Keycloak's return carries besides kc_action_status: the code (never exchanged) and its state. */
const RETURN_PARAMS = ["code", "state", "session_state", "iss", "error", "error_description"] as const;

/**
 * The neutral page after an account deletion. The app's data is
 * gone by now, and the sign-in in Keycloak is a step of its own: the page says
 * one step is left and has the button to it, since Keycloak's first page
 * is its ordinary sign-in, which says nothing about a deletion. The same when
 * the step was cancelled or refused (kc_action_status). Without the step it
 * says the sign-in remains and how to have it removed. Public: the person has no session any more.
 */
export default async function AccountDeletedPage({ searchParams }: Props) {
  const params = await searchParams;
  const raw = params.kc_action_status;
  const kcStatus = typeof raw === "string" ? raw : undefined;
  // The address Keycloak returned to holds an authorization code; it is of no
  // use here and should not stay in the history or a shared link.
  if (RETURN_PARAMS.some((p) => p in params)) {
    redirect(kcStatus ? `${ACCOUNT_DELETED_PATH}?kc_action_status=${encodeURIComponent(kcStatus)}` : ACCOUNT_DELETED_PATH);
  }
  const status = signInDeletionStatus(kcStatus);
  const { contactEmail, keycloakDeleteAccount } = await getSettings();
  const step = typeof params.step === "string" ? params.step : undefined;
  const stepUrl = keycloakDeleteAccount && offersSignInStep(step, kcStatus)
    ? keycloakDeleteAccountUrl({ ...deleteStepConfig(), locale: await getRequestLocale() })
    : null;

  return (
    <div className="rounded-md border border-border bg-gradient-to-b from-bg-surface/75 to-bg-base/85 p-10 shadow-2xl backdrop-blur-md">
      <h1 className="font-display text-3xl font-semibold text-accent-gold text-center">
        <T k={stepUrl ? "accountDeleted.stepTitle" : "accountDeleted.title"} />
      </h1>
      <div className="mt-6 space-y-4 text-sm text-text-muted">
        <p><T k="accountDeleted.body" /></p>
        {status === "deleted" ? (
          <p role="status" className="text-text-base"><T k="accountDeleted.signInDeleted" /></p>
        ) : stepUrl ? (
          <>
            <p role="status" className="text-text-base">
              {status === "cancelled" && <><T k="accountDeleted.signInCancelled" />{" "}</>}
              <T k="accountDeleted.stepRemains" />
            </p>
            <p><T k="accountDeleted.stepHow" /></p>
            <p className="pt-2 text-center">
              {/* A plain link: the address is the sign-in service, not a page of the app. */}
              <a href={stepUrl} rel="nofollow" className="inline-block rounded-lg bg-accent-red px-5 py-2.5 font-medium text-bg-base transition-colors hover:bg-accent-red/85">
                <T k="accountDeleted.stepButton" />
              </a>
            </p>
          </>
        ) : (
          <p role="status" className="text-text-base">
            {status === "cancelled" && <><T k="accountDeleted.signInCancelled" />{" "}</>}
            <T k="accountDeleted.signInKept" />
          </p>
        )}
        {status !== "deleted" && !stepUrl && contactEmail && <ContactEmail email={contactEmail} />}
      </div>
      <div className="mt-8 flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm">
        <Link href="/privacy" className="text-accent-gold hover:underline"><T k="privacy.link" /></Link>
        <Link href="/" className="text-accent-gold hover:underline"><T k="privacy.back" /></Link>
      </div>
    </div>
  );
}
