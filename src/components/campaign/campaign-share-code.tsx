"use client";

import { Copy, Check } from "lucide-react";
import { useChangeShareCode, useGenerateShareCode } from "@/hooks/useCampaigns";
import { useCopyInvite } from "@/hooks/useCopyInvite";
import { useT, type TranslationKey } from "@/lib/i18n";
import type { ShareCodeAction } from "@/lib/schemas/campaign";

interface CampaignShareCodeProps {
  campaignId: number;
  shareCode: string | null;
}

/** What each change asks first; both say that everyone in the campaign stays. */
const CONFIRM: Record<ShareCodeAction, TranslationKey> = {
  rotate: "campaign.newShareCodeConfirm",
  close: "campaign.closeInvitesConfirm",
};

/** The campaign's share code: copy it or the invite link, make a new one, close the invitations, or open them. */
export function CampaignShareCode({ campaignId, shareCode }: CampaignShareCodeProps) {
  const { t } = useT();
  const shareMutation = useGenerateShareCode(campaignId);
  const changeMutation = useChangeShareCode(campaignId);
  const { copied, copyText } = useCopyInvite(shareCode);

  function change(action: ShareCodeAction) {
    if (!confirm(t(CONFIRM[action]))) return;
    changeMutation.mutate(action);
  }

  return (
    <section className="rounded-lg border border-border bg-bg-surface p-4 space-y-3">
      <h2 className="text-lg font-semibold text-text-base">{t("campaign.shareCodeLabel")}</h2>
      {shareCode ? (
        <>
          <p className="text-xs text-text-muted">{t("campaign.shareInstructions")}</p>
          <div className="flex flex-wrap items-center gap-3">
            <code className="rounded bg-bg-base px-3 py-1.5 text-lg font-mono text-accent-gold tracking-widest">
              {shareCode}
            </code>
            <CopyButton done={copied === "code"} label={t("campaign.copyCode")} onCopy={() => void copyText("code")} />
            <CopyButton done={copied === "link"} label={t("campaign.copyInviteLink")} onCopy={() => void copyText("link")} />
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <button
              onClick={() => change("rotate")}
              disabled={changeMutation.isPending}
              className="text-sm text-accent-gold hover:text-accent-gold/80 disabled:opacity-50 pointer-coarse:min-h-11 pointer-coarse:inline-flex pointer-coarse:items-center"
            >
              {t("campaign.newShareCode")}
            </button>
            <button
              onClick={() => change("close")}
              disabled={changeMutation.isPending}
              className="text-sm text-text-muted hover:text-text-base disabled:opacity-50 pointer-coarse:min-h-11 pointer-coarse:inline-flex pointer-coarse:items-center"
            >
              {t("campaign.closeInvites")}
            </button>
          </div>
        </>
      ) : (
        <div className="space-y-2">
          <p className="text-sm text-text-faint">{t("campaign.invitePlayers")}</p>
          <button
            onClick={() => shareMutation.mutate()}
            disabled={shareMutation.isPending}
            className="rounded-lg bg-accent-purple px-4 py-2 text-sm font-semibold text-on-accent-purple hover:bg-accent-purple/80 disabled:opacity-50"
          >
            {shareMutation.isPending ? t("campaign.generatingShareCode") : t("campaign.generateShareCode")}
          </button>
        </div>
      )}
    </section>
  );
}

function CopyButton({ done, label, onCopy }: { done: boolean; label: string; onCopy: () => void }) {
  const { t } = useT();
  return (
    <button
      onClick={onCopy}
      className="flex items-center gap-1 rounded border border-border px-3 py-2 text-xs text-text-muted hover:bg-bg-elevated transition-colors pointer-coarse:min-h-11"
    >
      {done ? (
        <>
          <Check size={12} className="text-accent-green" />
          <span className="text-accent-green">{t("common.copied")}</span>
        </>
      ) : (
        <>
          <Copy size={12} aria-hidden="true" />
          <span>{label}</span>
        </>
      )}
    </button>
  );
}
