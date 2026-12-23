import Link from "next/link";
import { readableTextColor } from "@/lib/color";
import { CONFERENCES, DIVISIONS, getTeams } from "@/lib/data/teams";

export default async function TeamsPage() {
  const teams = await getTeams();

  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-6 py-12">
      <Link href="/" className="text-sm text-zinc-600 underline dark:text-zinc-400">
        ← Home
      </Link>
      <h1 className="mt-4 text-3xl font-bold tracking-tight">All 32 teams</h1>

      {CONFERENCES.map((conference) => (
        <section key={conference} aria-labelledby={`conf-${conference}`} className="mt-10">
          <h2 id={`conf-${conference}`} className="text-2xl font-semibold">{conference}</h2>
          <div className="mt-4 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {DIVISIONS.map((division) => (
              <div key={division}>
                <h3 className="mb-2 font-medium text-zinc-600 dark:text-zinc-400">
                  {conference} {division}
                </h3>
                <ul className="flex flex-col gap-2">
                  {teams
                    .filter((t) => t.conference === conference && t.division === division)
                    .map((team) => (
                      <li key={team.id} className="flex items-center gap-3">
                        <span
                          className="inline-flex h-9 w-12 items-center justify-center rounded-md text-sm font-bold"
                          style={{ backgroundColor: team.primary_color, color: readableTextColor(team.primary_color) }}
                          aria-hidden="true"
                        >
                          {team.id}
                        </span>
                        <span>
                          {team.city} {team.name}
                        </span>
                      </li>
                    ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      ))}
    </main>
  );
}
