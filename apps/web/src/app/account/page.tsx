import type { Metadata } from "next";
import { Suspense } from "react";
import { getProfile, requireUserId } from "@/lib/auth/session";
import { getTeams } from "@/lib/data/teams";
import { getRequestId } from "@/lib/request-id";
import { ProfileForm } from "./profile-form";

export const metadata: Metadata = { title: "Your account · NFL Dashboard" };

export default function AccountPage() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col gap-6 px-6 py-12">
      <h1 className="text-3xl font-bold tracking-tight">Your account</h1>
      <Suspense fallback={<p className="text-zinc-600 dark:text-zinc-400">Loading your profile…</p>}>
        <Account />
      </Suspense>
    </main>
  );
}

async function Account() {
  const userId = await requireUserId("/account");

  // Both reads start together instead of one after the other. The teams list is cached, and
  // the header's read of the same profile is shared with this one (see getProfile).
  const [profile, teams] = await Promise.all([getProfile(userId), getTeams()]);

  if (!profile) {
    const requestId = await getRequestId(); // getProfile has logged the cause
    return (
      <p role="alert">
        We couldn&apos;t load your profile. Try again in a moment (ref <code>{requestId}</code>).
      </p>
    );
  }

  return (
    <ProfileForm
      displayName={profile.display_name}
      favoriteTeamId={profile.favorite_team_id}
      teams={teams.map(({ id, city, name, conference }) => ({ id, label: `${city} ${name}`, conference }))}
    />
  );
}
