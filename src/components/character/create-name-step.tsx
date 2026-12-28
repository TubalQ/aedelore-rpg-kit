"use client";

import { useT } from "@/lib/i18n";
import { AvatarEditor } from "./avatar";
import type { CreateCharacterWizard } from "@/hooks/useCreateCharacterWizard";

/** The wizard's first step: the portrait and the name. */
export function CreateNameStep({ wizard }: { wizard: CreateCharacterWizard }) {
  const { t } = useT();
  const { name, setName, avatarSeed, setAvatarSeed, avatarImage, setAvatarImage, validationError, setValidationError } = wizard;
  return (
    <div className="space-y-6">
      <p className="text-text-muted text-sm">{t("character.nameAndAvatar")}</p>

      <div className="flex items-start gap-4">
        <AvatarEditor
          seed={avatarSeed}
          imageUrl={avatarImage}
          onSeedChange={setAvatarSeed}
          onImageChange={setAvatarImage}
          size={72}
        />
      </div>

      <div>
        <label htmlFor="char-name" className="block text-sm font-medium text-text-muted mb-2">
          {t("character.characterName")}
        </label>
        <input
          id="char-name"
          type="text"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setValidationError("");
          }}
          placeholder={t("character.namePlaceholder")}
          className="w-full rounded-lg border border-border bg-bg-surface px-4 py-3 text-text-base placeholder:text-text-faint focus:border-accent-purple focus:outline-none focus:ring-1 focus:ring-accent-purple"
          autoFocus
          maxLength={100}
        />
      </div>

      {validationError && <p className="text-sm text-accent-red">{validationError}</p>}
    </div>
  );
}
