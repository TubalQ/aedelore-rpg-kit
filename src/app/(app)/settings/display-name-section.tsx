"use client";

import { useState } from "react";
import { useSession } from "next-auth/react";
import { UserRound } from "lucide-react";
import { DisplayNameForm } from "@/components/account/display-name-form";
import { useDisplayName } from "@/hooks/useDisplayName";
import { loadErrorMessage } from "@/lib/api/error-message";
import { useT } from "@/lib/i18n";

/**
 * The display name others see, and the name from the sign-in,
 * which only the account itself sees here.
 */
export function DisplayNameSection() {
  const { t } = useT();
  const { data: session } = useSession();
  const { data, error, isPending } = useDisplayName();
  const [saved, setSaved] = useState(false);
  const accountName = session?.user?.name;

  return (
    <section>
      <h2 className="font-display text-lg text-text-base mb-4 flex items-center gap-2">
        <UserRound size={18} />
        {t("displayName.label")}
      </h2>
      <div className="max-w-sm space-y-3">
        <p className="text-sm text-text-muted">{t("displayName.hint")}</p>
        {error ? (
          <p role="alert" className="text-sm text-accent-red">
            {loadErrorMessage(error, "displayName.loadError", "displayName.loadError")}
          </p>
        ) : isPending ? (
          <p className="text-sm text-text-faint">{t("common.loading")}</p>
        ) : (
          <>
            {!data.displayName && <p className="text-sm text-text-faint">{t("displayName.none")}</p>}
            <DisplayNameForm key={data.displayName ?? ""} current={data.displayName} submitLabel={t("common.save")} onSaved={() => setSaved(true)} />
            {saved && (
              <p role="status" className="text-sm text-text-muted">
                {t("common.saved")}
              </p>
            )}
          </>
        )}
        {accountName && <p className="text-xs text-text-faint">{t("displayName.accountName", { name: accountName })}</p>}
      </div>
    </section>
  );
}
