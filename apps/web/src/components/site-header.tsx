import Link from "next/link";
import { Suspense } from "react";
import { signOut } from "@/app/auth/actions";
import { getProfile, getSessionUserId } from "@/lib/auth/session";

// A server component: it runs on the server and sends plain HTML, with no JavaScript for the
// browser. The logo and nav are static (part of the prerendered shell); only UserMenu reads the
// session cookie, so it streams in behind <Suspense> (required with Cache Components).

const navLink = "rounded px-2 py-1 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2";

export function SiteHeader() {
  return (
    <header className="border-b border-zinc-200 dark:border-zinc-800">
      <nav aria-label="Main" className="mx-auto flex w-full max-w-5xl items-center gap-4 px-6 py-3">
        <Link href="/" className={`${navLink} font-bold`}>
          NFL Dashboard
        </Link>
        <Link href="/teams" className={navLink}>
          Teams
        </Link>
        <Link href="/picks" className={navLink}>
          Picks
        </Link>
        <div className="ml-auto flex items-center gap-3">
          <Suspense fallback={<span className="h-8 w-20" aria-hidden="true" />}>
            <UserMenu />
          </Suspense>
        </div>
      </nav>
    </header>
  );
}

async function UserMenu() {
  const userId = await getSessionUserId();
  if (!userId) {
    return (
      <Link href="/login" className={`${navLink} font-medium`}>
        Sign in
      </Link>
    );
  }

  const displayName = (await getProfile(userId))?.display_name ?? "Your account";
  return (
    <>
      <Link href="/account" className={navLink}>
        {displayName}
      </Link>
      {/* A form, not a link: signing out changes state, so it must be a POST (a GET link could be
          triggered by an <img> on another site or by a link prefetch). */}
      <form action={signOut}>
        <button type="submit" className={`${navLink} text-zinc-600 dark:text-zinc-400`}>
          Sign out
        </button>
      </form>
    </>
  );
}
