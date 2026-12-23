import { z } from "zod";
import { DISPLAY_NAME_MAX, DISPLAY_NAME_MIN } from "./limits";

// One schema per form, used by the server action (the real check). Client components import
// the limits from ./limits instead, which keeps zod out of the browser bundle. The database
// repeats the hard limits as CHECK constraints, so even a bypassed action can't store bad data.

export { DISPLAY_NAME_MAX, DISPLAY_NAME_MIN };

// Counts characters the way Postgres char_length does (code points). String .length counts
// UTF-16 units, so "🏈" would pass a min(2) here and then fail the database's CHECK.
const charCount = (value: string) => [...value].length;

export const EmailInput = z.object({
  email: z
    .string()
    .trim()
    .pipe(z.email({ error: "Enter a valid email address." }).max(254, { error: "That email is too long." })),
});
export type EmailInput = z.infer<typeof EmailInput>;

// Team ids are checked for shape here; the foreign key to public.teams decides if it exists,
// so the list of 32 teams lives in one place (the database).
export const TeamId = z.string().regex(/^[A-Z]{2,3}$/, { error: "Pick a team from the list." });

export const ProfileInput = z.object({
  displayName: z
    .string()
    .trim()
    .refine((name) => charCount(name) >= DISPLAY_NAME_MIN, { error: `Use at least ${DISPLAY_NAME_MIN} characters.` })
    .refine((name) => charCount(name) <= DISPLAY_NAME_MAX, { error: `Use at most ${DISPLAY_NAME_MAX} characters.` })
    .regex(/^[^\p{Cc}]*$/u, { error: "Remove special control characters." }),
  // "" means "no favourite team".
  favoriteTeamId: z.union([z.literal(""), TeamId]).transform((id) => (id === "" ? null : id)),
});
export type ProfileInput = z.infer<typeof ProfileInput>;
