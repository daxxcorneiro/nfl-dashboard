"use server";

import { refresh } from "next/cache";
import { ProfileInput } from "@/lib/auth/schema";
import { log } from "@/lib/log";
import { getRequestId } from "@/lib/request-id";
import { sessionErrorLevel } from "@/lib/supabase/proxy";
import { createSupabaseServerClient } from "@/lib/supabase/server";

type ProfileField = "displayName" | "favoriteTeamId";

export type ProfileFormState =
  | { status: "idle" }
  | { status: "saved"; displayName: string; favoriteTeamId: string | null }
  | { status: "invalid"; fieldErrors: Partial<Record<ProfileField, string>>; requestId: string }
  | { status: "error"; message: string; requestId: string };

// Postgres error codes the database's own rules return (see the profiles migration).
const FOREIGN_KEY_VIOLATION = "23503";
const CHECK_VIOLATION = "23514";

export async function updateProfile(_previous: ProfileFormState, formData: FormData): Promise<ProfileFormState> {
  const requestId = await getRequestId();
  const parsed = ProfileInput.safeParse({
    displayName: formData.get("displayName") ?? "",
    favoriteTeamId: formData.get("favoriteTeamId") ?? "",
  });
  if (!parsed.success) {
    const fieldErrors: Partial<Record<ProfileField, string>> = {};
    for (const issue of parsed.error.issues) {
      const field = issue.path[0] as ProfileField;
      fieldErrors[field] ??= issue.message;
    }
    log.info({ event: "profile.invalid", requestId, fields: Object.keys(fieldErrors) });
    return { status: "invalid", fieldErrors, requestId };
  }

  const supabase = await createSupabaseServerClient();
  const { data: auth, error: authError } = await supabase.auth.getClaims();
  const userId = auth?.claims.sub;
  // An outage or timeout while checking the session is not "signed out": say so, and keep the cause.
  if (!userId && authError && sessionErrorLevel(authError) === "warn") {
    log.warn({ event: "profile.update_failed", requestId, cause: authError.code ?? authError.name, err: authError });
    return { status: "error", message: "Saving failed. Try again.", requestId };
  }
  if (!userId) {
    log.info({ event: "profile.unauthenticated", requestId });
    return { status: "error", message: "Your session ended. Sign in again.", requestId };
  }

  // RLS also limits this to the caller's own row; the filter just says which row we mean.
  const { data, error } = await supabase
    .from("profiles")
    .update({ display_name: parsed.data.displayName, favorite_team_id: parsed.data.favoriteTeamId })
    .eq("user_id", userId)
    .select("display_name, favorite_team_id")
    .single();

  if (error) {
    if (error.code === FOREIGN_KEY_VIOLATION) {
      log.info({ event: "profile.invalid", requestId, fields: ["favoriteTeamId"] });
      return { status: "invalid", fieldErrors: { favoriteTeamId: "Pick a team from the list." }, requestId };
    }
    if (error.code === CHECK_VIOLATION) {
      log.info({ event: "profile.invalid", requestId, fields: ["displayName"] });
      return { status: "invalid", fieldErrors: { displayName: "That display name isn't allowed." }, requestId };
    }
    log.error({ event: "profile.update_failed", requestId, userId, cause: error.code, err: error });
    return { status: "error", message: "Saving failed. Try again.", requestId };
  }

  log.info({ event: "profile.updated", requestId, userId });
  // Re-render this page so the header shows the new name. Not revalidatePath("/", "layout"):
  // that would expire every cached page for everyone, though no cached page shows profiles.
  refresh();
  return { status: "saved", displayName: data.display_name, favoriteTeamId: data.favorite_team_id };
}
