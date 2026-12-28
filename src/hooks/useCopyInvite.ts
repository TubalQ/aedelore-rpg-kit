"use client";

import { useState, useCallback } from "react";
import { useT } from "@/lib/i18n";
import { inviteText } from "@/lib/campaign/invite";

/** Copies the campaign's invite link or code, and says which one was just copied. */
export function useCopyInvite(shareCode: string | null) {
  const { t } = useT();
  const [copied, setCopied] = useState<"link" | "code" | null>(null);

  const copyText = useCallback(async (which: "link" | "code") => {
    if (!shareCode) return;
    // The invite link pre-fills the code on the join page; the bare code is for
    // reading out at the table.
    const text = inviteText(which, window.location.origin, shareCode);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(which);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      // Clipboard can be blocked (permissions, insecure context): show the text instead.
      window.prompt(t("campaign.copyInvitePrompt"), text);
    }
  }, [shareCode, t]);

  return { copied, copyText };
}
