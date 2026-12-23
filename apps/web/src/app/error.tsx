"use client"; // Error boundaries must be client components: they catch errors while React renders.

import { useEffect } from "react";
import { digestOf } from "@/lib/error-digest";

// Shown when any page below the root layout throws (e.g. Supabase is down while loading teams).
// In production Next.js hides the server's error message from the browser and sends only a
// digest: a short hash that also appears next to the error in the server log. Showing it as the
// reference lets a user's report lead straight to the log line.

export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = digestOf(error);

  useEffect(() => {
    // Client-side diagnostics: the digest only, never the message (it can carry server details).
    console.error("page.render_failed", { digest });
  }, [digest]);

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 px-6 py-16">
      <h1 className="text-3xl font-bold tracking-tight">Something went wrong</h1>
      <p>This page couldn&apos;t load. It may be a temporary problem.</p>
      {digest && (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          If you report this, include reference <code>{digest}</code>.
        </p>
      )}
      <button
        type="button"
        onClick={() => retry()}
        className="w-fit rounded-md bg-foreground px-4 py-2 font-medium text-background hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        Try again
      </button>
    </main>
  );
}
