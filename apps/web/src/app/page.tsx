import Link from "next/link";

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-6 py-24">
      <h1 className="text-4xl font-bold tracking-tight">NFL Dashboard</h1>
      <p className="text-lg text-zinc-600 dark:text-zinc-400">
        Live scores, box scores, standings and picks. Work in progress: M0 foundation.
      </p>
      <Link
        href="/teams"
        className="w-fit rounded-full bg-foreground px-5 py-3 font-medium text-background hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        See all 32 teams
      </Link>
    </main>
  );
}
