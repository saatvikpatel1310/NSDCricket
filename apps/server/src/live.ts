import type { MatchEvent, Side } from "@crease/engine";
import type { Player } from "./store.ts";

/**
 * Messages pushed to everyone watching a match. Clients run the same engine
 * as the server, so a ball travels as a ~100 byte event, not a whole scorecard.
 */
export type LiveMessage =
  | { type: "event"; version: number; event: MatchEvent }
  | { type: "undo"; version: number }
  | { type: "player"; side: Side; player: Player };

type Listener = (message: LiveMessage) => void;

/** In-process pub/sub keyed by match id. */
export class LiveHub {
  private readonly channels = new Map<string, Set<Listener>>();

  subscribe(matchId: string, listener: Listener): () => void {
    let listeners = this.channels.get(matchId);
    if (!listeners) {
      listeners = new Set();
      this.channels.set(matchId, listeners);
    }
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) this.channels.delete(matchId);
    };
  }

  publish(matchId: string, message: LiveMessage): void {
    for (const listener of this.channels.get(matchId) ?? []) {
      try {
        listener(message);
      } catch {
        // One broken connection must never stop the others hearing about a ball.
      }
    }
  }

  watchers(matchId: string): number {
    return this.channels.get(matchId)?.size ?? 0;
  }
}
