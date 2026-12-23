"use client";

import { useActionState, useState } from "react";
import { signInWithEmail, type EmailSignInState } from "@/app/auth/actions";

// A client component: this code also runs in the browser, so the form can show "Sending…" and
// the result without a full page reload. The real work still happens on the server, in the
// signInWithEmail server action; the browser only sends the form and shows the answer.
// Without JavaScript the form still works: it posts and the server renders the result.

const initialState: EmailSignInState = { status: "idle" };

export function EmailSignInForm({ next }: { next: string }) {
  const [state, formAction, pending] = useActionState(signInWithEmail, initialState);
  // React clears the form after every action; this keeps a rejected address on screen to fix.
  const [submittedEmail, setSubmittedEmail] = useState("");

  if (state.status === "sent") {
    return (
      <div role="status" className="rounded-md border border-green-700 p-4">
        <p className="font-medium">Check your inbox</p>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          We sent you a sign-in link. Open it in this browser to finish signing in.
        </p>
      </div>
    );
  }

  const error = state.status === "error" ? state : null;
  return (
    <form
      action={formAction}
      onSubmit={(event) => setSubmittedEmail(new FormData(event.currentTarget).get("email")?.toString() ?? "")}
      className="flex flex-col gap-3"
      noValidate
    >
      <input type="hidden" name="next" value={next} />
      <label htmlFor="email" className="font-medium">
        Email
      </label>
      <input
        id="email"
        name="email"
        type="email"
        autoComplete="email"
        defaultValue={submittedEmail}
        required
        aria-invalid={error?.error === "invalid_email" || undefined}
        aria-describedby={error ? "email-error" : undefined}
        className="rounded-md border border-zinc-400 bg-transparent px-3 py-2 focus-visible:outline-2 focus-visible:outline-offset-2 aria-invalid:border-red-700"
      />
      {error && (
        <p id="email-error" role="alert" className="text-sm text-red-700 dark:text-red-400">
          {error.message} <span className="text-zinc-600 dark:text-zinc-400">(ref {error.requestId})</span>
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="rounded-md bg-foreground px-4 py-2 font-medium text-background hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60"
      >
        {pending ? "Sending…" : "Email me a sign-in link"}
      </button>
    </form>
  );
}
