"use client";

import { useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { SendHorizontal } from "lucide-react";
import { useT } from "@/lib/i18n";
import { CHAT_MESSAGE_MAX } from "@/lib/schemas/chat";

interface ChatComposerProps {
  sending: boolean;
  disabled?: boolean;
  /** Sends the text with the draft's clientId; throws when it was not sent (the text stays). */
  onSend: (body: string, clientId: string) => Promise<void>;
}

/** Characters left are shown from here on. */
const SHOW_LEFT_BELOW = 200;

/**
 * The box to write in. Enter sends, Shift+Enter adds a line. The box is
 * emptied at once, and what is written meanwhile is never lost: the sends
 * go one after the other, in the order written. A send that fails puts its
 * text back (when the box is empty) with its clientId, so sending it again
 * never makes the message twice; changing the text gives a new one.
 */
export function ChatComposer({ sending, disabled = false, onSend }: ChatComposerProps) {
  const { t } = useT();
  const [text, setText] = useState("");
  const clientId = useRef<string | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const hintId = useId();
  const left = CHAT_MESSAGE_MAX - text.length;
  const empty = text.trim().length === 0;

  const submit = (): void => {
    if (empty || disabled || left < 0) return;
    const body = text;
    const id = clientId.current ?? crypto.randomUUID();
    setText("");
    clientId.current = null;
    queue.current = queue.current.then(async () => {
      try {
        await onSend(body, id);
      } catch {
        // The hook has shown the error. The text comes back to send again,
        // unless something new is being written.
        setText((now) => {
          if (now !== "") return now;
          clientId.current = id;
          return body;
        });
      }
    });
  };
  const onSubmit = (e: FormEvent): void => {
    e.preventDefault();
    submit();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  return (
    <form onSubmit={onSubmit} className="border-t border-border p-2">
      <div className="flex items-end gap-2">
        <textarea
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            clientId.current = null;
          }}
          onKeyDown={onKeyDown}
          rows={2}
          disabled={disabled}
          placeholder={t("chat.placeholder")}
          aria-label={t("chat.placeholder")}
          aria-describedby={hintId}
          data-autofocus
          aria-invalid={left < 0}
          className="min-h-11 max-h-60 flex-1 resize-none rounded-lg border border-border bg-bg-base px-3 py-2 text-sm text-text-base [field-sizing:content] placeholder:text-text-faint focus:border-accent-gold/60 focus:outline-none disabled:opacity-50 aria-invalid:border-accent-red"
        />
        <button
          type="submit"
          disabled={empty || disabled || left < 0}
          aria-busy={sending}
          aria-label={t("chat.send")}
          className="flex min-h-11 min-w-11 items-center justify-center rounded-lg bg-accent-gold text-bg-base hover:bg-accent-gold/90 disabled:opacity-50"
        >
          <SendHorizontal size={18} aria-hidden="true" />
        </button>
      </div>
      <p id={hintId} className="mt-1 flex justify-between px-1 text-xs text-text-faint">
        <span className="hidden pointer-fine:inline">{t("chat.composerHint")}</span>
        {left < 0 ? (
          <span role="status" className="ml-auto text-accent-red">{t(left === -1 ? "chat.charsOverOne" : "chat.charsOver", { count: -left })}</span>
        ) : (
          left < SHOW_LEFT_BELOW && <span className="ml-auto">{t(left === 1 ? "chat.charsLeftOne" : "chat.charsLeft", { count: left })}</span>
        )}
      </p>
    </form>
  );
}
