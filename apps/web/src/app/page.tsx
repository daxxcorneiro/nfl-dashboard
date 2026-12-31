import Link from "next/link";
import { Suspense } from "react";
import { LiveScoreboard } from "@/components/live-scoreboard";
import { WeekPicker } from "@/components/week-picker";
import { getCurrentWeek, getWeekGames } from "@/lib/data/games";
import { weekName } from "@/lib/games/game";
import { parseWeekParams } from "@/lib/games/week-params";

// The frame is static; the scores depend on the URL and the database, so they stream in after it
// in the same response. A small inline script moves them into place, so they need JavaScript.
export default function HomePage({ searchParams }: PageProps<"/">) {
  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-6 py-10">
      <Suspense fallback={<p className="text-zinc-600 dark:text-zinc-400">Loading scores…</p>}>
        <WeekScores searchParams={searchParams} />
      </Suspense>
      <noscript>Scores need JavaScript. Please turn it on in your browser settings.</noscript>
    </main>
  );
}

async function WeekScores({ searchParams }: Pick<PageProps<"/">, "searchParams">) {
  const asked = parseWeekParams(await searchParams);
  if (asked === "invalid") {
    return (
      <Message title="That week doesn't exist">
        Weeks run from 1 to 18, then 19 to 22 for the playoffs.{" "}
        <Link href="/" className="underline">Go to the current week</Link>
      </Message>
    );
  }

  const shown = asked ?? (await getCurrentWeek());
  if (!shown) return <Message title="No games yet">Scores appear here once the season&apos;s schedule is published.</Message>;

  const { season, week } = shown;
  const games = await getWeekGames(shown);
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">{weekName(week)}</h1>
          <p className="text-zinc-600 dark:text-zinc-400">{season} season</p>
        </div>
        <WeekPicker season={season} week={week} />
      </div>
      <div className="mt-4">
        {games.length > 0 ? (
          <LiveScoreboard key={`${season}-${week}`} season={season} week={week} games={games} />
        ) : (
          <p className="mt-6">No games are scheduled for {weekName(week)} of the {season} season yet.</p>
        )}
      </div>
    </>
  );
}

function Message({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
      <p className="mt-4">{children}</p>
    </>
  );
}
