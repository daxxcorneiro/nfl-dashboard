import { TeamBadge } from "@/components/team-badge";
import { isLive, statusLabel, type Game, type GameTeam } from "@/lib/games/game";

// One game as a small table: a row per team, a column per quarter, then the total.

const cell = "w-7 py-1 text-center tabular-nums";

export function GameCard({ game, timeZone }: { game: Game; timeZone: string }) {
  const { home, away, linescore } = game;
  const quarters = linescore ? Math.max(4, linescore.home.length, linescore.away.length) : 0;
  const overtime = linescore?.homeOt != null || linescore?.awayOt != null;
  const hasScore = game.homeScore !== null && game.awayScore !== null;
  const matchup = `${away.city} ${away.name} at ${home.city} ${home.name}`;

  const row = (team: GameTeam, score: number | null, other: number | null, line: number[] | undefined, ot: number | null | undefined) => (
    <tr key={team.id}>
      <th scope="row" className="py-1 pr-2 text-left font-medium">
        <span className="flex items-center gap-3">
          <TeamBadge id={team.id} color={team.primaryColor} />
          <span>
            <span className="sr-only sm:not-sr-only">{team.city} </span>
            {team.name}
          </span>
        </span>
      </th>
      {Array.from({ length: quarters }, (_, index) => (
        <td key={index} className={`${cell} text-zinc-600 dark:text-zinc-400`}>
          {line?.[index] ?? <NotPlayed />}
        </td>
      ))}
      {overtime && <td className={`${cell} text-zinc-600 dark:text-zinc-400`}>{ot ?? <NotPlayed />}</td>}
      {hasScore && (
        <td className={`w-10 py-1 text-right text-xl tabular-nums ${game.status === "final" && (score ?? 0) < (other ?? 0) ? "" : "font-bold"}`}>{score}</td>
      )}
    </tr>
  );

  return (
    <article aria-label={matchup} data-game-id={game.id} className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
      <p className={`mb-2 text-sm font-medium ${isLive(game) ? "text-red-700 dark:text-red-400" : "text-zinc-600 dark:text-zinc-400"}`}>
        {isLive(game) && <span aria-hidden="true">● </span>}
        {statusLabel(game, timeZone)}
        {game.venue && <span className="font-normal text-zinc-600 dark:text-zinc-400"> · {game.venue}</span>}
      </p>
      <table className="w-full">
        <caption className="sr-only">{matchup}</caption>
        <thead className={hasScore || quarters > 0 ? "text-xs text-zinc-600 dark:text-zinc-400" : "sr-only"}>
          <tr>
            <th scope="col" className="text-left font-normal"><span className="sr-only">Team</span></th>
            {Array.from({ length: quarters }, (_, index) => (
              <th key={index} scope="col" className="font-normal"><span className="sr-only">Quarter </span>{index + 1}</th>
            ))}
            {overtime && <th scope="col" className="font-normal"><abbr title="Overtime" className="no-underline">OT</abbr></th>}
            {hasScore && <th scope="col" className="text-right font-normal">Total</th>}
          </tr>
        </thead>
        <tbody>
          {row(away, game.awayScore, game.homeScore, linescore?.away, linescore?.awayOt)}
          {row(home, game.homeScore, game.awayScore, linescore?.home, linescore?.homeOt)}
        </tbody>
      </table>
    </article>
  );
}

function NotPlayed() {
  return (
    <>
      <span aria-hidden="true">–</span>
      <span className="sr-only">not played</span>
    </>
  );
}
