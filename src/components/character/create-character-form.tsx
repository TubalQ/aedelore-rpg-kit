"use client";

import { useT } from "@/lib/i18n";
import { useCreateCharacterWizard } from "@/hooks/useCreateCharacterWizard";
import { StepIndicator } from "./create-step-indicator";
import { CreateNameStep } from "./create-name-step";
import { CreateRaceClassStep } from "./create-race-class-step";
import { CreateDoneStep } from "./create-done-step";
import { CreateWizardNav } from "./create-wizard-nav";

export function CreateCharacterForm() {
  const wizard = useCreateCharacterWizard();
  const { t } = useT();

  return (
    <div className="space-y-6">
      <StepIndicator
        current={wizard.stepIndex}
        labels={[t("character.stepLabelName"), t("character.stepLabelRaceClass"), t("character.stepLabelDone")]}
      />

      {wizard.step === "name" && <CreateNameStep wizard={wizard} />}

      {wizard.step === "race-class" && <CreateRaceClassStep wizard={wizard} />}

      {wizard.step === "done" && <CreateDoneStep wizard={wizard} />}

      <CreateWizardNav wizard={wizard} />
    </div>
  );
}
