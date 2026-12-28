"use client";

import { useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useCreateCharacterWithSetup } from "@/hooks/useCharacters";
import { useAttachCharacter } from "@/hooks/useCampaigns";
import { getInitialAvatarSeed } from "@/components/character/avatar";
import { campaignReturn, nameStepError, wizardRaceClass, WIZARD_STEPS, type WizardStep } from "@/lib/character/create-wizard";
import { useT } from "@/lib/i18n";

/** The character wizard's state: the steps, what the player picked, and the create call. */
export function useCreateCharacterWizard() {
  const [step, setStep] = useState<WizardStep>("name");
  const [name, setName] = useState("");
  const [avatarSeed, setAvatarSeed] = useState(() => getInitialAvatarSeed(""));
  const [avatarImage, setAvatarImage] = useState("");
  const [race, setRace] = useState("");
  const [cls, setCls] = useState("");
  const [religion, setReligion] = useState("");
  const [characterId, setCharacterId] = useState<number | null>(null);
  const [validationError, setValidationError] = useState("");

  const searchParams = useSearchParams();
  // Started from a campaign page: the new character goes straight into that
  // campaign. Before, it was left outside and had to be brought in by hand.
  const { returnTo, campaignId } = campaignReturn(searchParams.get("returnTo"));
  const attach = useAttachCharacter(campaignId ?? 0);
  const create = useCreateCharacterWithSetup();
  const creatingRef = useRef(false);
  const { t } = useT();

  const stepIndex = WIZARD_STEPS.indexOf(step);

  function goNext(): void {
    if (step === "name") {
      const problem = nameStepError(name);
      if (problem) {
        setValidationError(t(problem));
        return;
      }
      setValidationError("");
      // An untouched avatar follows the name (as before), a picked one is kept.
      if (avatarSeed === getInitialAvatarSeed("")) setAvatarSeed(getInitialAvatarSeed(name.trim()));
      setStep("race-class");
      return;
    }

    if (step === "race-class") {
      // Race and class are required: the starting stats, gear and much of
      // the sheet build on them. Religion is optional.
      const raceClass = wizardRaceClass(race, cls, religion);
      if (!raceClass) {
        setValidationError(t("character.chooseRaceAndClass"));
        return;
      }
      setValidationError("");
      const data: Record<string, unknown> = { avatarSeed, avatarImage };

      // A double click used to create two characters: isPending only disables
      // the button after the next render, so the second click got through.
      if (creatingRef.current) return;
      creatingRef.current = true;
      create.mutate(
        { name: name.trim(), raceClass, data },
        {
          onSuccess: (char) => {
            setCharacterId(char.id);
            setStep("done");
            if (campaignId !== null) attach.mutate(char.id);
          },
          onSettled: () => {
            creatingRef.current = false;
          },
        },
      );
    }
  }

  function goBack(): void {
    const prev = WIZARD_STEPS[stepIndex - 1];
    if (prev) setStep(prev);
  }

  return {
    step,
    stepIndex,
    name,
    setName,
    avatarSeed,
    setAvatarSeed,
    avatarImage,
    setAvatarImage,
    race,
    setRace,
    cls,
    setCls,
    religion,
    setReligion,
    characterId,
    validationError,
    setValidationError,
    returnTo,
    create,
    attach,
    goNext,
    goBack,
  };
}

export type CreateCharacterWizard = ReturnType<typeof useCreateCharacterWizard>;
