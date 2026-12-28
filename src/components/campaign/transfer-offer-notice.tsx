"use client";

import Link from "next/link";
import { useAcceptTransfer, useCloseTransfer } from "@/hooks/useCampaignTransfer";
import { useT } from "@/lib/i18n";

interface TransferOfferNoticeProps {
  campaignId: number;
  campaignName: string;
  /** Show a link to the campaign (on the dashboard; the campaign page itself has none). */
  withLink?: boolean;
  /** After taking over, for example to open the campaign. */
  onAccepted?: () => void;
}

/** An offer to take a campaign over, as the member it is for sees it: accept or decline. */
export function TransferOfferNotice({ campaignId, campaignName, withLink = false, onAccepted }: TransferOfferNoticeProps) {
  const { t } = useT();
  const acceptMutation = useAcceptTransfer(campaignId);
  const closeMutation = useCloseTransfer(campaignId);
  const pending = acceptMutation.isPending || closeMutation.isPending;

  function handleAccept() {
    if (!confirm(t("campaign.transfer.acceptConfirm", { campaign: campaignName }))) return;
    acceptMutation.mutate(undefined, { onSuccess: () => onAccepted?.() });
  }

  function handleDecline() {
    if (!confirm(t("campaign.transfer.declineConfirm", { campaign: campaignName }))) return;
    closeMutation.mutate();
  }

  return (
    <div className="rounded-lg border border-accent-gold/40 bg-accent-gold/5 p-4 space-y-2">
      <p className="font-medium text-text-base">{t("campaign.transfer.offeredToYou", { campaign: campaignName })}</p>
      <p className="text-sm text-text-muted">{t("campaign.transfer.offeredHint")}</p>
      <div className="flex flex-wrap items-center gap-3">
        <button
          onClick={handleAccept}
          disabled={pending}
          className="rounded-lg bg-accent-gold px-3 py-1.5 text-sm font-semibold text-bg-base hover:bg-accent-gold/85 disabled:opacity-50 pointer-coarse:min-h-11"
        >
          {t("campaign.transfer.accept")}
        </button>
        <button
          onClick={handleDecline}
          disabled={pending}
          className="rounded-lg border border-border px-3 py-1.5 text-sm text-text-muted hover:bg-bg-surface disabled:opacity-50 pointer-coarse:min-h-11"
        >
          {t("campaign.transfer.decline")}
        </button>
        {withLink && (
          <Link href={`/campaigns/${campaignId}`} className="text-sm text-accent-gold hover:underline pointer-coarse:min-h-11 pointer-coarse:inline-flex pointer-coarse:items-center">
            {t("campaign.transfer.open")}
          </Link>
        )}
      </div>
    </div>
  );
}
