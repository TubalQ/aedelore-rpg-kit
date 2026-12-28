"use client";

import { errorMessage } from "@/lib/api/error-message";
import { useT, tRace, tClass, tReligion } from "@/lib/i18n";
import { RELIGIONS, type Religion } from "@/lib/domain/religions";
import type { CreateCharacterWizard } from "@/hooks/useCreateCharacterWizard";
import { Sparkles } from "lucide-react";
import { Avatar } from "./avatar";

/** The wizard's last step: the new character, and whether it got into the campaign. */
export function CreateDoneStep({ wizard }: { wizard: CreateCharacterWizard }) {
  const { t, locale } = useT();
  const { name, avatarSeed, avatarImage, race, cls, religion, attach } = wizard;
  const religionData = religion ? RELIGIONS[religion as Religion] : null;
  return (
    <div className="text-center space-y-6 py-6">
      <Avatar seed={avatarSeed} imageUrl={avatarImage} size={96} className="mx-auto" />
      <div>
        <h3 className="text-xl font-semibold text-accent-gold">{name}</h3>
        <p className="text-sm text-text-muted mt-1">
          {[tRace(race, locale), tClass(cls, locale)].join(" · ")}
        </p>
        {religionData && (
          <p className="text-xs text-text-faint mt-0.5">{tReligion(religion, locale)}</p>
        )}
      </div>
      <div className="flex items-center justify-center gap-2 text-text-muted text-sm">
        <Sparkles size={14} className="text-accent-gold" />
        <span>{t("character.created")}</span>
      </div>
      {attach.error && (
        <p role="alert" className="text-sm text-accent-red">
          {t("campaign.attachError", { error: errorMessage(attach.error) })}
        </p>
      )}
    </div>
  );
}
