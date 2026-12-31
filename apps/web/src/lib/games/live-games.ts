import { REALTIME_SUBSCRIBE_STATES, type RealtimeClient } from "@supabase/supabase-js";
import type { GameChange } from "./game";

// Realtime: Supabase watches Postgres and pushes each changed games row over a WebSocket. The
// same RLS policy that lets anyone read games decides who receives them. The client library
// reconnects by itself; this only reports the state so the page can say when scores may be stale.

export type LiveHandlers = {
  /** Live. Called again after every reconnect: anything missed meanwhile must be refetched. */
  onConnected: () => void;
  onDisconnected: (reason: string) => void;
  onChange: (change: GameChange) => void;
  /** A game was added to the week; it needs team details the message doesn't have. */
  onNewGame: () => void;
};

type GameRow = GameChange & { season: number };

let subscriptions = 0;

/** Starts listening to one week's games. Returns the function that stops it. */
export function subscribeToWeek(client: RealtimeClient, week: { season: number; week: number }, handlers: LiveHandlers): () => void {
  let stopped = false;
  // Realtime takes one filter per listener, so the season is checked here.
  const filter = { schema: "public", table: "games", filter: `week=eq.${week.week}` } as const;
  const channel = client
    // Unique per call: asking for a name that's still closing would return the old channel.
    .channel(`games:${week.season}:${week.week}:${++subscriptions}`)
    .on<GameRow>("postgres_changes", { event: "UPDATE", ...filter }, ({ new: row }) => {
      if (row.season === week.season) handlers.onChange(row);
    })
    .on<GameRow>("postgres_changes", { event: "INSERT", ...filter }, ({ new: row }) => {
      if (row.season === week.season) handlers.onNewGame();
    })
    .subscribe((status, error) => {
      if (stopped) return; // our own cleanup also reports CLOSED
      if (status === REALTIME_SUBSCRIBE_STATES.SUBSCRIBED) handlers.onConnected();
      else handlers.onDisconnected(error?.message ?? status);
    });

  return () => {
    stopped = true;
    void client.removeChannel(channel);
  };
}
