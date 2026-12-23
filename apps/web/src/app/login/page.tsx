import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { signInWithGoogle } from "@/app/auth/actions";
import { safeNext } from "@/lib/auth/safe-next";
import { getSessionUserId } from "@/lib/auth/session";
import { EmailSignInForm } from "./email-sign-in-form";

export const metadata: Metadata = { title: "Sign in · NFL Dashboard" };

// Server component. The heading is static; the forms need `?next=` and the session, both only
// known per request, so they render inside <Suspense>.
export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col gap-6 px-6 py-16">
      <h1 className="text-3xl font-bold tracking-tight">Sign in</h1>
      <Suspense fallback={<p className="text-zinc-600 dark:text-zinc-400">Loading…</p>}>
        <SignInOptions searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function SignInOptions({ searchParams }: Pick<PageProps<"/login">, "searchParams">) {
  const raw = (await searchParams).next;
  const next = safeNext(typeof raw === "string" ? raw : null);

  // Already signed in: go where they were heading instead of showing the form again.
  if (await getSessionUserId()) redirect(next);

  // Google stays hidden until its OAuth client exists (checkpoint M1-2 sets this to "true").
  const googleEnabled = process.env.AUTH_GOOGLE_ENABLED === "true";

  return (
    <>
      <EmailSignInForm next={next} />
      {googleEnabled && (
        <>
          <p className="text-center text-sm text-zinc-600 dark:text-zinc-400">or</p>
          <form action={signInWithGoogle}>
            <input type="hidden" name="next" value={next} />
            <button
              type="submit"
              className="w-full rounded-md border border-zinc-300 px-4 py-2 font-medium hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-offset-2 dark:border-zinc-700 dark:hover:bg-zinc-900"
            >
              Continue with Google
            </button>
          </form>
        </>
      )}
    </>
  );
}
