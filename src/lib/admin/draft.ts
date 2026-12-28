// An admin page's editable copy of server data. The copy is dirty
// when it differs from what it was taken from (the server copy, or what this
// page last saved). A new server copy (a refetch on window focus, the answer
// after a save) replaces a clean copy, and is only offered for a dirty one:
// it used to replace the whole draft while the admin was typing.

/** Whether the draft differs from its base (compared as JSON, like it is sent). */
export function draftDiffers(draft: unknown, base: unknown): boolean {
  return JSON.stringify(draft) !== JSON.stringify(base);
}

/**
 * Whether a new server copy may replace the draft: nothing is being edited,
 * or the server already has what the draft says.
 */
export function draftTakesServerCopy(draft: unknown, base: unknown, incoming: unknown): boolean {
  if (draft === null || base === null) return true;
  return !draftDiffers(draft, base) || !draftDiffers(draft, incoming);
}
