"use client";

import { useId, useState } from "react";
import { errorMessage } from "@/lib/api/error-message";
import { useSaveDisplayName } from "@/hooks/useDisplayName";
import { useT } from "@/lib/i18n";
import { DISPLAY_NAME_MAX, DISPLAY_NAME_MIN, DisplayNameSchema } from "@/lib/schemas/display-name";

interface DisplayNameFormProps {
  /** The name saved now, null for none. */
  current: string | null;
  submitLabel: string;
  /** Called with the saved name. */
  onSaved?: (name: string) => void;
  /** In a dialog: the field takes the focus (useDialogFocus reads the mark). */
  autoFocus?: boolean;
  /** Extra buttons next to the save button (the dialog's cancel). */
  children?: React.ReactNode;
}

/**
 * The display name field: checked with the schema the API uses before it is
 * sent, and a name another account has comes back as a coded error, shown
 * under the field in the player's language.
 */
export function DisplayNameForm({ current, submitLabel, onSaved, autoFocus, children }: DisplayNameFormProps) {
  const { t } = useT();
  const save = useSaveDisplayName();
  const [name, setName] = useState(current ?? "");
  const [invalid, setInvalid] = useState(false);
  const errorId = useId();
  const inputId = useId();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = DisplayNameSchema.safeParse(name);
    if (!parsed.success) {
      setInvalid(true);
      return;
    }
    save.mutate({ displayName: parsed.data }, { onSuccess: (saved) => onSaved?.(saved.displayName ?? parsed.data) });
  }

  const error = invalid
    ? t("apiError.displayNameInvalid", { min: DISPLAY_NAME_MIN, max: DISPLAY_NAME_MAX })
    : save.error
      ? errorMessage(save.error)
      : null;

  return (
    <form onSubmit={submit} className="space-y-3">
      <div>
        <label htmlFor={inputId} className="block text-sm font-medium text-text-muted mb-1">
          {t("displayName.label")}
        </label>
        <input
          id={inputId}
          type="text"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setInvalid(false);
            if (save.error) save.reset();
          }}
          maxLength={DISPLAY_NAME_MAX + 10}
          autoComplete="nickname"
          data-autofocus={autoFocus ? true : undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className="w-full rounded-lg border border-border bg-bg-base px-3 py-2 text-text-base placeholder:text-text-faint focus:border-accent-gold focus:outline-none focus:ring-1 focus:ring-accent-gold"
        />
        {error && (
          <p id={errorId} role="alert" className="mt-1 text-sm text-accent-red">
            {error}
          </p>
        )}
      </div>
      <div className="flex justify-end gap-2">
        {children}
        <button
          type="submit"
          disabled={save.isPending}
          className="min-h-11 rounded-lg bg-accent-gold px-4 text-sm font-semibold text-bg-base transition-colors hover:bg-accent-gold/80 disabled:opacity-50"
        >
          {save.isPending ? t("common.saving") : submitLabel}
        </button>
      </div>
    </form>
  );
}
