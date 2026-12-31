import type { RealtimeClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { subscribeToWeek } from "./live-games";

type Listener = (payload: { new: object }) => void;

function fakeClient() {
  const listeners: Record<string, Listener> = {};
  let status: (state: string, error?: Error) => void = () => {};
  const channel = {
    on: (_type: string, options: { event: string; filter: string }, listener: Listener) => {
      expect(options.filter).toBe("week=eq.17");
      listeners[options.event] = listener;
      return channel;
    },
    subscribe: (callback: typeof status) => {
      status = callback;
      return channel;
    },
  };
  const client = { channel: vi.fn(() => channel), removeChannel: vi.fn() };
  return { client, listeners, status: (state: string, error?: Error) => status(state, error) };
}

function start() {
  const fake = fakeClient();
  const handlers = { onConnected: vi.fn(), onDisconnected: vi.fn(), onChange: vi.fn(), onNewGame: vi.fn() };
  const stop = subscribeToWeek(fake.client as unknown as RealtimeClient, { season: 2026, week: 17 }, handlers);
  return { ...fake, handlers, stop };
}

describe("subscribeToWeek", () => {
  it("passes on changes for this season only", () => {
    const { listeners, handlers } = start();
    listeners.UPDATE!({ new: { id: 1, season: 2025 } });
    listeners.INSERT!({ new: { id: 2, season: 2025 } });
    expect(handlers.onChange).not.toHaveBeenCalled();
    expect(handlers.onNewGame).not.toHaveBeenCalled();
    listeners.UPDATE!({ new: { id: 1, season: 2026 } });
    listeners.INSERT!({ new: { id: 2, season: 2026 } });
    expect(handlers.onChange).toHaveBeenCalledWith({ id: 1, season: 2026 });
    expect(handlers.onNewGame).toHaveBeenCalledOnce();
  });

  it("reports a lost connection with its reason, then the reconnect", () => {
    const { status, handlers } = start();
    status("SUBSCRIBED");
    status("CHANNEL_ERROR", new Error("socket closed"));
    status("SUBSCRIBED");
    expect(handlers.onDisconnected).toHaveBeenCalledExactlyOnceWith("socket closed");
    expect(handlers.onConnected).toHaveBeenCalledTimes(2);
  });

  it("stays quiet about the CLOSED its own stop causes, and frees the channel", () => {
    const { client, status, handlers, stop } = start();
    stop();
    status("CLOSED");
    expect(handlers.onDisconnected).not.toHaveBeenCalled();
    expect(client.removeChannel).toHaveBeenCalledOnce();
  });
});
