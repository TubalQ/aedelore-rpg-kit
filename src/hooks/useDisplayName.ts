"use client";

import { useCallback, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api/client";
import type { DisplayNameState, UpdateDisplayNameInput } from "@/lib/schemas/display-name";

// The account's own display name: what the other members of a
// campaign see. Read and saved through /api/account/display-name.

export const DISPLAY_NAME_KEY = ["account", "display-name"] as const;
const DISPLAY_NAME_URL = "/api/account/display-name";

const readDisplayName = (): Promise<DisplayNameState> => api<DisplayNameState>(DISPLAY_NAME_URL);

export function useDisplayName() {
  return useQuery({ queryKey: DISPLAY_NAME_KEY, queryFn: readDisplayName, staleTime: Infinity });
}

/** Saves the display name. The form shows a refusal (a taken name) itself. */
export function useSaveDisplayName() {
  const qc = useQueryClient();
  return useMutation({
    meta: { handlesErrors: true },
    mutationFn: (input: UpdateDisplayNameInput) => api<DisplayNameState>(DISPLAY_NAME_URL, { method: "PUT", body: input }),
    onSuccess: (saved) => {
      qc.setQueryData(DISPLAY_NAME_KEY, saved);
      // Member lists show the name: they read it again.
      qc.invalidateQueries({ queryKey: ["campaigns"] });
    },
  });
}

export interface DisplayNameGate {
  /** Runs `then` now if the account has a display name, else once the dialog has saved one. */
  ask: (then: () => void) => void;
  /** The name is being read: a second submit is ignored until then. */
  checking: boolean;
  /** Whether the dialog is open. */
  asking: boolean;
  /** The dialog saved a name: the waiting step runs. */
  saved: () => void;
  /** The dialog was closed without a name: nothing runs. */
  cancel: () => void;
}

/**
 * Asks for a display name before a step that shows the account to others
 * (creating or joining a campaign), once: an account that has one goes
 * straight through. If the name cannot be read, the step runs anyway, as
 * the API takes it without a name and others then see the fallback.
 */
export function useDisplayNameGate(): DisplayNameGate {
  const qc = useQueryClient();
  const [asking, setAsking] = useState(false);
  const [checking, setChecking] = useState(false);
  const waiting = useRef<(() => void) | null>(null);
  // Set at once, before React renders: a second click in the same moment
  // would otherwise start the step twice (two campaigns, two joins).
  const reading = useRef(false);

  const ask = useCallback(
    (then: () => void) => {
      if (reading.current || waiting.current) return;
      reading.current = true;
      setChecking(true);
      const settle = () => {
        reading.current = false;
        setChecking(false);
      };
      qc.fetchQuery({ queryKey: DISPLAY_NAME_KEY, queryFn: readDisplayName, staleTime: Infinity }).then(
        (state) => {
          settle();
          if (state.displayName) {
            then();
            return;
          }
          waiting.current = then;
          setAsking(true);
        },
        () => {
          settle();
          then();
        },
      );
    },
    [qc],
  );

  const saved = useCallback(() => {
    setAsking(false);
    const then = waiting.current;
    waiting.current = null;
    then?.();
  }, []);

  const cancel = useCallback(() => {
    setAsking(false);
    waiting.current = null;
  }, []);

  return { ask, checking, asking, saved, cancel };
}
