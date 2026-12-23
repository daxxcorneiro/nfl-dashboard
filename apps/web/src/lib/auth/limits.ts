// Mirrors the CHECK constraints on public.profiles.display_name.
// Kept apart from schema.ts so client components can show the limits without importing zod
// (importing anything from schema.ts pulls all of zod, ~32 KB gzip, into the browser bundle).
export const DISPLAY_NAME_MIN = 2;
export const DISPLAY_NAME_MAX = 30;
