"use client";

import { useEffect, useRef, useState } from "react";
import { useRenameCharacter } from "@/hooks/useCharacters";
import { errorMessage } from "@/lib/api/error-message";
import { characterNameProblem } from "@/lib/character/name";
import { useT } from "@/lib/i18n";
import { useToastStore } from "@/stores/toast-store";

export interface RenameDraft {
  draft: string;
  setDraft: (value: string) => void;
  /** Why the last try was refused (the field's own check or the server's answer), in the player's language. */
  error: string | null;
  pending: boolean;
  /** Back to the current name, without saving. */
  reset: () => void;
  /**
   * Saves the draft. `onDone` runs when nothing is left to save: the new name
   * is saved, or the draft is the current name. A refused name stays in the
   * field with `error` set.
   */
  submit: (onDone?: () => void) => void;
}

/** A rename field's draft of a character's name, checked with the API's schema before it is sent. */
export function useRenameDraft(character: { id: number; name: string; campaignId: number | null }): RenameDraft {
  const { t } = useT();
  const rename = useRenameCharacter(character.id, character.campaignId);
  const addToast = useToastStore((s) => s.addToast);
  const [draft, setDraftState] = useState(character.name);
  const [error, setError] = useState<string | null>(null);
  // The name a field shows follows a rename made elsewhere (another tab, the
  // MCP), unless it is being edited.
  const [shownName, setShownName] = useState(character.name);
  if (character.name !== shownName) {
    setShownName(character.name);
    if (draft === shownName) setDraftState(character.name);
  }
  // Enter and the blur after it both submit: one request is enough.
  const sending = useRef(false);
  // The submit runs from event handlers that may hold an older render.
  const current = useRef(character.name);
  useEffect(() => {
    current.current = character.name;
  }, [character.name]);

  function setDraft(value: string): void {
    setDraftState(value);
    setError(null);
  }

  function reset(): void {
    setDraftState(current.current);
    setError(null);
  }

  function submit(onDone?: () => void): void {
    if (sending.current) return;
    const name = draft.trim();
    if (name === current.current.trim()) {
      reset();
      onDone?.();
      return;
    }
    const problem = characterNameProblem(draft);
    if (problem) {
      setError(t(problem.key, problem.vars));
      return;
    }
    sending.current = true;
    rename.mutate(name, {
      onSuccess: (saved) => {
        current.current = saved.name;
        setDraftState(saved.name);
        setError(null);
        addToast(t("character.renamed", { name: saved.name }), "success");
        onDone?.();
      },
      onError: (err) => setError(errorMessage(err)),
      onSettled: () => {
        sending.current = false;
      },
    });
  }

  return { draft, setDraft, error, pending: rename.isPending, reset, submit };
}
