import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import type { CallbackFailure } from "@/app/auth/callback/route";
import { resolveRequestId } from "@/lib/request-id";

export const metadata: Metadata = { title: "Sign-in problem · NFL Dashboard" };

const MESSAGES: Record<CallbackFailure, string> = {
  expired: "That sign-in link has expired or was already used. Links work once, for one hour.",
  missing_code: "That sign-in link is incomplete. Request a new one.",
  exchange_failed: "We couldn't finish signing you in. Open the link in the same browser you requested it from, or request a new one.",
};

// Object.hasOwn, not `in`: `in` also finds inherited keys, so ?reason=__proto__ or
// ?reason=constructor would "match" and render a non-string, which crashes the page.
function isReason(value: unknown): value is CallbackFailure {
  return typeof value === "string" && Object.hasOwn(MESSAGES, value);
}

export default function AuthErrorPage({ searchParams }: PageProps<"/auth/error">) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 px-6 py-16">
      <h1 className="text-3xl font-bold tracking-tight">Sign-in problem</h1>
      <Suspense fallback={null}>
        <Details searchParams={searchParams} />
      </Suspense>
      <Link
        href="/login"
        className="w-fit rounded-md bg-foreground px-4 py-2 font-medium text-background hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        Back to sign in
      </Link>
    </main>
  );
}

async function Details({ searchParams }: Pick<PageProps<"/auth/error">, "searchParams">) {
  const { reason, rid } = await searchParams;
  const message = isReason(reason) ? MESSAGES[reason] : MESSAGES.exchange_failed;
  // Only show an id that looks like one of ours, so the page can't be used to display arbitrary text.
  const requestId = typeof rid === "string" ? resolveRequestId(rid, () => "") : "";
  return (
    <>
      <p>{message}</p>
      {requestId && (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          If you report this, include reference <code data-testid="request-id">{requestId}</code>.
        </p>
      )}
    </>
  );
}
