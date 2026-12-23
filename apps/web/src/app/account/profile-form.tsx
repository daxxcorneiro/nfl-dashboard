"use client";

import { useActionState, useEffect, useState } from "react";
import { updateProfile, type ProfileFormState } from "@/app/account/actions";
import { DISPLAY_NAME_MAX, DISPLAY_NAME_MIN } from "@/lib/auth/limits";

// Client component for instant feedback; the server action re-validates everything with the
// same zod schema, and the database CHECK constraints are the last line.
// No maxLength on the input: browsers count UTF-16 units, so "🏈" would count as 2 there but 1
// in the schema and in Postgres.

type TeamOption = { id: string; label: string; conference: string };

const initialState: ProfileFormState = { status: "idle" };

export function ProfileForm(props: { displayName: string; favoriteTeamId: string | null; teams: TeamOption[] }) {
  const [state, formAction, pending] = useActionState(updateProfile, initialState);
  // React resets the form's fields after every action. Remembering what was submitted keeps the
  // user's input on screen when the server rejects it.
  const [submitted, setSubmitted] = useState<FormData | null>(null);

  const saved = state.status === "saved" ? state : null;
  const fieldErrors = state.status === "invalid" ? state.fieldErrors : {};
  const requestId = state.status === "invalid" || state.status === "error" ? state.requestId : null;
  const displayName = saved ? saved.displayName : (submitted?.get("displayName")?.toString() ?? props.displayName);
  const favoriteTeamId = saved ? saved.favoriteTeamId : (submitted?.get("favoriteTeamId")?.toString() ?? props.favoriteTeamId);
  const conferences = [...new Set(props.teams.map((team) => team.conference))];

  // The re-mount below replaces the focused Save button, so focus would fall to the page body.
  // After each result, move it to where the user needs to look: the first invalid field, or the
  // status line. Runs after the re-mount, so the ids point at the new elements.
  useEffect(() => {
    if (state.status === "idle") return;
    const firstInvalid = (["displayName", "favoriteTeamId"] as const).find((field) => fieldErrors[field]);
    document.getElementById(firstInvalid ?? "profile-status")?.focus();
  }, [state]); // eslint-disable-line react-hooks/exhaustive-deps -- fieldErrors derives from state

  return (
    // key: when the values to show change (saved, or submitted and rejected), re-mount the fields
    // with them as defaults. A <select> ignores a changed defaultValue, so only a re-mount works.
    <form key={`${displayName}|${favoriteTeamId}`} action={formAction} onSubmit={(event) => setSubmitted(new FormData(event.currentTarget))} className="flex flex-col gap-4" noValidate>
      <div className="flex flex-col gap-1">
        <label htmlFor="displayName" className="font-medium">
          Display name
        </label>
        <input
          id="displayName"
          name="displayName"
          defaultValue={displayName}
          required
          aria-invalid={fieldErrors.displayName ? true : undefined}
          aria-describedby={fieldErrors.displayName ? "displayName-hint displayName-error" : "displayName-hint"}
          className="rounded-md border border-zinc-400 bg-transparent px-3 py-2 focus-visible:outline-2 focus-visible:outline-offset-2 aria-invalid:border-red-700"
        />
        <p id="displayName-hint" className="text-sm text-zinc-600 dark:text-zinc-400">
          {DISPLAY_NAME_MIN}–{DISPLAY_NAME_MAX} characters. Everyone can see it on the leaderboard.
        </p>
        {fieldErrors.displayName && (
          <p id="displayName-error" className="text-sm text-red-700 dark:text-red-400">
            {fieldErrors.displayName}
          </p>
        )}
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor="favoriteTeamId" className="font-medium">
          Favourite team
        </label>
        <select
          id="favoriteTeamId"
          name="favoriteTeamId"
          defaultValue={favoriteTeamId ?? ""}
          aria-invalid={fieldErrors.favoriteTeamId ? true : undefined}
          aria-describedby={fieldErrors.favoriteTeamId ? "favoriteTeamId-error" : undefined}
          className="rounded-md border border-zinc-400 bg-background px-3 py-2 focus-visible:outline-2 focus-visible:outline-offset-2"
        >
          <option value="">No favourite</option>
          {conferences.map((conference) => (
            <optgroup key={conference} label={conference}>
              {props.teams
                .filter((team) => team.conference === conference)
                .map((team) => (
                  <option key={team.id} value={team.id}>
                    {team.label}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
        {fieldErrors.favoriteTeamId && (
          <p id="favoriteTeamId-error" className="text-sm text-red-700 dark:text-red-400">
            {fieldErrors.favoriteTeamId}
          </p>
        )}
      </div>

      <button
        type="submit"
        disabled={pending}
        className="w-fit rounded-md bg-foreground px-4 py-2 font-medium text-background hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60"
      >
        {pending ? "Saving…" : "Save"}
      </button>

      {/* Announced by screen readers when it changes. */}
      <p id="profile-status" role="status" tabIndex={-1} className="text-sm focus-visible:outline-2">
        {saved && "Saved."}
        {state.status === "error" && (
          <span className="text-red-700 dark:text-red-400">
            {state.message} (ref {requestId})
          </span>
        )}
        {state.status === "invalid" && <span className="text-red-700 dark:text-red-400">Fix the highlighted field (ref {requestId}).</span>}
      </p>
    </form>
  );
}
