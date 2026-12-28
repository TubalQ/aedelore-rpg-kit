"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Pencil } from "lucide-react";
import { useRenameDraft } from "@/hooks/useRenameDraft";
import { CHARACTER_NAME_MAX } from "@/lib/character/name";
import { useT } from "@/lib/i18n";

interface SheetNameProps {
  character: { id: number; name: string; campaignId: number | null };
  /** The campaign's DM looking at a player's sheet. */
  viewerIsDm: boolean;
}

/**
 * The sheet's heading. Outside a campaign the owner renames the character
 * right here; inside one only the DM does, from the campaign's party panel
 * (the API refuses the owner), so the owner is told so.
 */
export function SheetName({ character, viewerIsDm }: SheetNameProps) {
  const { t } = useT();
  if (character.campaignId === null && !viewerIsDm) return <EditableName character={character} />;
  return (
    <>
      <h1 className="cs-name">{character.name}</h1>
      {!viewerIsDm && <p className="text-xs text-text-muted">{t("character.renameByDm")}</p>}
    </>
  );
}

function EditableName({ character }: { character: SheetNameProps["character"] }) {
  const { t } = useT();
  const rename = useRenameDraft(character);
  const [editing, setEditing] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  // Escape closes the field, and the blur that follows must not save.
  const cancelled = useRef(false);
  // Where focus goes once the field closes: back to the heading after Enter
  // or Escape, left alone after a click elsewhere.
  const refocus = useRef(false);
  const ids = useId();
  const helpId = `${ids}-help`;
  const errorId = `${ids}-error`;

  useEffect(() => {
    if (editing) {
      input.current?.focus();
      input.current?.select();
    } else if (refocus.current) {
      refocus.current = false;
      button.current?.focus();
    }
  }, [editing]);

  function open(): void {
    cancelled.current = false;
    setEditing(true);
  }

  function close(focusHeading: boolean): void {
    refocus.current = focusHeading;
    setEditing(false);
  }

  if (!editing) {
    return (
      <h1 className="cs-name">
        <button
          ref={button}
          type="button"
          onClick={open}
          title={t("character.renameButton")}
          className="group inline-flex max-w-full items-center gap-2 rounded px-1 [overflow-wrap:anywhere] hover:bg-accent-gold/10 focus-visible:outline-2 focus-visible:outline-accent-gold"
        >
          {character.name}
          <Pencil size={16} aria-hidden="true" className="shrink-0 opacity-50 group-hover:opacity-100" />
          <span className="sr-only">{`, ${t("character.renameButton")}`}</span>
        </button>
      </h1>
    );
  }

  return (
    <form
      className="mx-auto grid w-full max-w-md gap-1"
      onSubmit={(e) => {
        e.preventDefault();
        rename.submit(() => close(true));
      }}
    >
      <label htmlFor={`${ids}-input`} className="sr-only">
        {t("character.characterName")}
      </label>
      <input
        id={`${ids}-input`}
        ref={input}
        type="text"
        value={rename.draft}
        maxLength={CHARACTER_NAME_MAX}
        onChange={(e) => rename.setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.preventDefault();
          cancelled.current = true;
          rename.reset();
          close(true);
        }}
        onBlur={() => {
          if (cancelled.current) return;
          rename.submit(() => close(false));
        }}
        aria-invalid={rename.error ? true : undefined}
        aria-describedby={rename.error ? `${errorId} ${helpId}` : helpId}
        aria-busy={rename.pending || undefined}
        readOnly={rename.pending}
        className="cs-name w-full border-b border-accent-gold/60 bg-transparent text-center focus:border-accent-gold focus:outline-none"
      />
      <p id={helpId} className="text-xs text-text-muted">
        {t("character.renameHelp")}
      </p>
      {rename.error && (
        <p id={errorId} role="alert" className="text-sm text-accent-red">
          {rename.error}
        </p>
      )}
    </form>
  );
}
