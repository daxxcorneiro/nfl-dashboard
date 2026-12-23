import type { Metadata } from "next";
import { Suspense } from "react";
import { getProfile, requireUserId } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Picks · NFL Dashboard" };

// Placeholder until M5. It already proves the gate: signed-out visitors never see it.
export default function PicksPage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 px-6 py-12">
      <h1 className="text-3xl font-bold tracking-tight">Picks</h1>
      <Suspense fallback={<p className="text-zinc-600 dark:text-zinc-400">Loading…</p>}>
        <Picks />
      </Suspense>
    </main>
  );
}

async function Picks() {
  const userId = await requireUserId("/picks");
  const profile = await getProfile(userId);
  return <p>Welcome, {profile?.display_name ?? "fan"}. Weekly picks open in a later update.</p>;
}
