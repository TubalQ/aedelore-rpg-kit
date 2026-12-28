"use client";

import { useState } from "react";
import Link from "next/link";
import { signOut } from "next-auth/react";
import { Trash2 } from "lucide-react";
import { useT } from "@/lib/i18n";
import { api } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/error-message";
import { useCampaigns } from "@/hooks/useCampaigns";
import { ownCampaignsWithPlayers } from "@/lib/campaign/account-deletion";
import { transferHref } from "@/lib/campaign/transfer";
import { useToastStore } from "@/stores/toast-store";
import { cn } from "@/lib/utils/cn";
import { ACCOUNT_DELETED_PATH, type AccountDeleteResponse } from "@/lib/auth/account-deleted";

/**
 * Deleting the account. The warning states the trash period, and lists the
 * user's campaigns that have players: they go to the trash with the account,
 * so the group loses them. Each links to its
 * hand-over, so the group can keep it. A campaign with an
 * open offer says so: it is the player's only once they accept, and deleting
 * the account first drops the offer (anonymizeUser), so the confirm step warns
 * about it. The purge still keeps them while they have players (trash-purge.ts).
 *
 * After the deletion the browser leaves for /account-deleted, which has the
 * second step, deleting the sign-in in Keycloak, when the instance has it on
 * (`keycloakStep`).
 */
export function DangerZone({ trashDays, keycloakStep }: { trashDays: number; keycloakStep: boolean }) {
  const { t } = useT();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const { data: campaigns, error } = useCampaigns();
  const withPlayers = campaigns ? ownCampaignsWithPlayers(campaigns) : [];
  const pendingOffers = withPlayers.some((c) => c.transferOffer != null);

  async function handleDeleteAccount() {
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setDeleting(true);
    let next: string;
    try {
      next = (await api<AccountDeleteResponse>("/api/account/delete", { method: "POST" })).next || ACCOUNT_DELETED_PATH;
    } catch {
      useToastStore.getState().addToast(t("settings.deleteError"), "error");
      setDeleting(false);
      setConfirmDelete(false);
      return;
    }
    // The account is gone. Signing out clears the cookie and ends the
    // Keycloak session (auth config's signOut event); the page is left either way.
    try {
      await signOut({ redirect: false });
    } finally {
      window.location.assign(next);
    }
  }

  return (
    <section>
      <h2 className="font-display text-lg text-accent-red mb-4">{t("settings.dangerZone")}</h2>
      <div className="rounded-lg border border-accent-red/30 bg-accent-red/5 p-4">
        <p className="text-sm text-text-muted mb-4">
          {t("settings.deleteWarning", { days: trashDays })} {t(keycloakStep ? "settings.deleteSignInStep" : "settings.deleteSignInKept")}{" "}
          <Link href="/privacy" className="text-accent-gold hover:underline">{t("privacy.link")}</Link>
        </p>
        {error && (
          <p className="text-sm text-accent-red mb-4">{t("settings.deleteCampaignsLoadError", { error: errorMessage(error) })}</p>
        )}
        {withPlayers.length > 0 && (
          <div className="text-sm mb-4">
            <p className="text-text-base mb-2">{t("settings.deleteCampaignsWithPlayers")}</p>
            <ul className="list-disc pl-5 text-text-muted">
              {withPlayers.map((c) => (
                <li key={c.id}>
                  {c.name}: {c.playerCount} {t(c.playerCount === 1 ? "campaign.playersOne" : "campaign.players")}
                  {" · "}
                  <Link href={transferHref(c.id)} className="text-accent-gold hover:underline">
                    {c.transferOffer
                      ? t("settings.deleteCampaignOffered", { name: c.transferOffer.name ?? t("campaign.unnamedPlayer") })
                      : t("settings.deleteCampaignTransfer")}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
        {confirmDelete && pendingOffers && <p className="text-sm text-accent-red mb-2">{t("settings.deletePendingTransfers")}</p>}
        {confirmDelete && <p className="text-sm text-accent-red mb-4">{t("settings.deleteConfirmText")}</p>}
        <div className="flex gap-3">
          <button
            onClick={handleDeleteAccount}
            disabled={deleting}
            className={cn(
              "flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors",
              confirmDelete
                ? "bg-accent-red text-bg-base hover:bg-accent-red/85"
                : "bg-accent-red/20 text-accent-red hover:bg-accent-red/30"
            )}
          >
            <Trash2 size={14} />
            {deleting ? t("settings.deleting") : confirmDelete ? t("settings.confirmDeletion") : t("settings.deleteAccount")}
          </button>
          {confirmDelete && !deleting && (
            <button
              onClick={() => setConfirmDelete(false)}
              className="rounded-lg border border-border px-4 py-2 text-sm text-text-muted hover:bg-bg-surface transition-colors"
            >
              {t("common.cancel")}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
