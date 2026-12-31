"use client"; // It holds a live connection and updates in place, which only browser code can do.

import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { GameCard } from "@/components/game-card";
import { applyChange, groupByDay, isSettled, SERVER_TIME_ZONE, type Game, type GameChange } from "@/lib/games/game";

// The server sends the games as finished HTML, so scores show before this component's code or the
// Realtime library has loaded. It then listens for changes and redraws only the games that changed.

const CONNECT_TIMEOUT_MS = 8_000;

const noSubscription = () => () => {};
const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export function LiveScoreboard({ season, week, games: loaded }: { season: number; week: number; games: Game[] }) {
  // The server and the first browser render must match, so both use Eastern Time; React then
  // re-renders with the visitor's own zone.
  const timeZone = useSyncExternalStore(noSubscription, browserTimeZone, () => SERVER_TIME_ZONE);

  // Changes are kept apart from the loaded games and merged by updated_at, so a refetch and a
  // live message can arrive in either order and the newer one wins.
  const [changes, setChanges] = useState<Record<number, GameChange>>({});
  const games = loaded.map((game) => applyChange(game, changes[game.id]));

  // Once every game is over there's nothing to wait for: skip the connection (the free plan
  // allows 200 at a time).
  const wantsLive = games.some((game) => !isSettled(game));
  const { state, latest } = useLiveChanges(wantsLive, season, week, (change) => setChanges((all) => ({ ...all, [change.id]: change })));
  const updated = games.find((game) => game.id === latest);

  return (
    <>
      <p role="status" className="min-h-6 text-sm">
        {wantsLive && state === "paused" && (
          <span className="rounded bg-amber-100 px-2 py-1 font-medium text-amber-950">Live updates paused. Reconnecting… Scores may be out of date.</span>
        )}
        {wantsLive && state === "live" && <span className="text-zinc-600 dark:text-zinc-400">Scores update live</span>}
      </p>
      {/* Screen readers hear each change; sighted visitors see it in the card. */}
      <p role="log" className="sr-only">
        {updated && `${updated.away.name} ${updated.awayScore ?? 0}, ${updated.home.name} ${updated.homeScore ?? 0}`}
      </p>
      {groupByDay(games, timeZone).map(({ day, games: dayGames }) => (
        <section key={day} aria-label={day} className="mt-6">
          <h2 className="mb-3 text-lg font-semibold">{day}</h2>
          <ul className="grid gap-4 md:grid-cols-2">
            {dayGames.map((game) => (
              <li key={game.id}>
                <GameCard game={game} timeZone={timeZone} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

type Connection = "connecting" | "live" | "paused";

function useLiveChanges(enabled: boolean, season: number, week: number, onChange: (change: GameChange) => void) {
  const router = useRouter();
  const [state, setState] = useState<Connection>("connecting");
  const [latest, setLatest] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    let paused = false;
    let unsubscribe = () => {};

    const pause = (reason: string) => {
      if (stopped || paused) return; // log once per outage, not once per retry
      paused = true;
      setState("paused");
      console.warn("scores.live_paused", { season, week, reason });
    };
    const timer = setTimeout(() => pause("connect_timeout"), CONNECT_TIMEOUT_MS);

    // Loaded on demand: the Realtime library isn't needed to show the scores.
    Promise.all([import("@/lib/games/live-games"), import("@/lib/supabase/realtime-client")])
      .then(([{ subscribeToWeek }, { getRealtimeClient }]) => {
        if (stopped) return;
        unsubscribe = subscribeToWeek(getRealtimeClient(), { season, week }, {
          onConnected() {
            clearTimeout(timer);
            if (paused) console.info("scores.live_resumed", { season, week });
            paused = false;
            setState("live");
            // Scores that changed before we were listening (or while we were cut off) sent us
            // nothing, so ask the server for the current ones.
            router.refresh();
          },
          onDisconnected: pause,
          onChange(change) {
            onChange(change);
            setLatest(change.id);
          },
          onNewGame: () => router.refresh(),
        });
      })
      .catch((error: unknown) => pause(error instanceof Error ? error.message : "load_failed"));

    // Losing Wi-Fi doesn't close the socket; the browser's own signal is much faster than
    // waiting for a missed heartbeat. Back online: start a fresh connection.
    const wentOffline = () => pause("offline");
    const cameOnline = () => setAttempt((n) => n + 1);
    window.addEventListener("offline", wentOffline);
    window.addEventListener("online", cameOnline);

    return () => {
      stopped = true;
      clearTimeout(timer);
      unsubscribe();
      window.removeEventListener("offline", wentOffline);
      window.removeEventListener("online", cameOnline);
    };
    // onChange is a new function each render but only calls a state setter, so the first is fine.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, season, week, attempt, router]);

  return { state, latest };
}
