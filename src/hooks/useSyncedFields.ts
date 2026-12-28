import { useState } from "react";

/**
 * A form's editable copy of a server record, field by field. `saved` is each
 * field as the server last had it (as loaded, or as this form last saved it).
 * A refetch (after a save, or on window focus) updates only the fields the
 * user has not changed since: resetting them all made what was typed in
 * another field while a save ran jump back to the saved value. Done during
 * render (React's pattern for state derived from a changing prop). A record
 * with another `id` starts over.
 */
export function useSyncedFields<F extends Record<string, unknown>>(
  server: F | null,
  record: { id: number } | undefined,
): {
  fields: F | null;
  setField: <K extends keyof F>(key: K, value: F[K]) => void;
  dirty: boolean;
  markSaved: (sent: F) => void;
} {
  const [fields, setFields] = useState<F | null>(null);
  const [saved, setSaved] = useState<F | null>(null);
  const [synced, setSynced] = useState<{ id: number } | undefined>(undefined);

  if (server && record && record !== synced) {
    const fresh = !saved || !fields || synced?.id !== record.id;
    const nextFields = { ...server };
    const nextSaved = { ...server };
    if (!fresh) {
      for (const key of Object.keys(server) as (keyof F)[]) {
        if (fields[key] === saved[key]) continue;
        nextFields[key] = fields[key];
        nextSaved[key] = saved[key];
      }
    }
    setFields(nextFields);
    setSaved(nextSaved);
    setSynced(record);
  }

  const dirty = !!fields && !!saved && (Object.keys(fields) as (keyof F)[]).some((key) => fields[key] !== saved[key]);

  return {
    fields,
    setField: (key, value) => setFields((prev) => (prev ? { ...prev, [key]: value } : prev)),
    dirty,
    markSaved: setSaved,
  };
}
