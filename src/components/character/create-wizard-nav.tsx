"use client";

import { useRouter } from "next/navigation";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils/cn";
import { returnAfterCreate } from "@/lib/character/create-wizard";
import type { CreateCharacterWizard } from "@/hooks/useCreateCharacterWizard";
import { ChevronLeft, ChevronRight } from "lucide-react";

/** The wizard's buttons: back, next or create, cancel, and where to go once created. */
export function CreateWizardNav({ wizard }: { wizard: CreateCharacterWizard }) {
  const { t } = useT();
  const router = useRouter();
  const { step, stepIndex, create, returnTo, characterId, goNext, goBack } = wizard;
  return (
    <div className="flex gap-3">
      {stepIndex > 0 && step !== "done" && (
        <button
          type="button"
          onClick={goBack}
          className="flex items-center gap-1 rounded-lg border border-border px-4 py-2.5 text-sm text-text-muted hover:bg-bg-surface transition-colors"
        >
          <ChevronLeft size={14} />
          {t("common.back")}
        </button>
      )}

      {step !== "done" ? (
        <button
          type="button"
          onClick={goNext}
          disabled={create.isPending}
          className="flex items-center gap-1 rounded-lg bg-accent-purple px-6 py-2.5 text-sm font-semibold text-on-accent-purple hover:bg-accent-purple/80 transition-colors disabled:opacity-50 ml-auto"
        >
          {create.isPending ? t("character.creating") : step === "race-class" ? t("character.stepCreate") : t("common.next")}
          {!create.isPending && <ChevronRight size={14} />}
        </button>
      ) : (
        <div className="mx-auto flex flex-wrap justify-center gap-3">
          {returnTo && (
            <button
              type="button"
              onClick={() => router.push(returnAfterCreate(returnTo, characterId))}
              className="rounded-lg bg-accent-gold/20 px-6 py-2.5 text-sm font-semibold text-accent-gold hover:bg-accent-gold/30 transition-colors"
            >
              {t("character.backToCampaign")}
            </button>
          )}
          <button
            type="button"
            onClick={() => router.push(`/characters/${characterId}`)}
            className={cn(
              "rounded-lg px-6 py-2.5 text-sm font-semibold transition-colors",
              returnTo ? "border border-border text-text-muted hover:text-text-base" : "bg-accent-gold/20 text-accent-gold hover:bg-accent-gold/30",
            )}
          >
            {t("character.openSheet")}
          </button>
        </div>
      )}

      {step === "name" && (
        <button
          type="button"
          onClick={() => router.back()}
          className="rounded-lg border border-border px-4 py-2.5 text-sm text-text-muted hover:bg-bg-surface transition-colors"
        >
          {t("common.cancel")}
        </button>
      )}
    </div>
  );
}
