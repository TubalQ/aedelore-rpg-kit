import { z } from "zod";

// ---------------------------------------------------------------------------
// The display name: the one name the other
// members of a campaign, and any AI client a member connects, see for an
// account. The account chooses it; the name from the sign-in (Keycloak's first
// and last name, users.name) is never shown to anyone else. Stored in
// users.username, the column the v1 accounts already had their names in, with
// a unique index on its lower case (drizzle/*_display_name.sql). Without one,
// others see the name of the account's character there, else "Player".
// ---------------------------------------------------------------------------

export const DISPLAY_NAME_MIN = 2;
export const DISPLAY_NAME_MAX = 24;

/** A display name as it is saved: trimmed, 2 to 24 characters, no "@" (no email address by mistake). */
export const DisplayNameSchema = z
  .string()
  .trim()
  .min(DISPLAY_NAME_MIN)
  .max(DISPLAY_NAME_MAX)
  .refine((name) => !name.includes("@"));

export const UpdateDisplayNameSchema = z.object({ displayName: DisplayNameSchema });
export type UpdateDisplayNameInput = z.infer<typeof UpdateDisplayNameSchema>;

/** What GET and PUT /api/account/display-name answer: the account's own display name, null while it has none. */
export interface DisplayNameState {
  displayName: string | null;
}
