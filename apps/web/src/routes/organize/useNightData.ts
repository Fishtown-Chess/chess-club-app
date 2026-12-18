// What the organizer's night page reads: the night, its rounds and people, whether the
// next round can be paired, and who settled each game. It looks again every twenty seconds, and as
// soon as the night's channel says something changed.
import { closingReadiness, ladderClosingReadiness, type ClosingBlocker, type LadderClosingBlocker } from "@fscc/rules";
import { useCallback, useMemo } from "react";
import type { EventStore, Tonight } from "../../events/events";
import { FunctionError, type ClubFunctions, type NightStatus } from "../../functions/functions";
import { usePolledLoad } from "../../lib/usePolledLoad";
import type { OrganizerNight, OrganizerStore } from "../../organize/organize";
import type { Settled } from "../../organize/settled";
import { NOT_ORGANIZER_PAIRING, PAIRING_UNKNOWN } from "./organize-night";

/** The night as the screen shows it. */
export interface NightData {
  night: OrganizerNight | null;
  details: Tonight | null;
  status: NightStatus | null;
  /** The latest organizer action on each game, from the audit log, by game id. */
  settled: ReadonlyMap<string, Settled>;
  /**
   * The server that pairs and closes didn't answer when asked about the next round. The rest of
   * the page comes straight from the database, so check-in and results still work.
   */
  pairingUnknown: string | null;
  /** When this look at the night started, in milliseconds. */
  lookedAt: number;
}

/**
 * The night `id`, as usePolledLoad gives it, and what holds up closing it (`closing`), worked out
 * from what was read with the server's rule.
 */
export function useNightData(
  organize: OrganizerStore | null,
  events: EventStore | null,
  functions: ClubFunctions | null,
  id: string,
  now: () => Date,
) {
  /** The night, its rounds and people, and whether the next round can be paired. */
  const read = useMemo(() => {
    if (!organize || !events || !functions) return null;
    return async (): Promise<NightData> => {
      const lookedAt = now().getTime();
      const night = await organize.loadNight(id);
      // The pairing server is asked on its own: if it doesn't answer, the page still shows who is
      // here and the results, which come from the database, and says pairing can't be asked about.
      let pairingUnknown: string | null = null;
      const [details, status] = await Promise.all([
        night && night.status !== "draft" ? events.loadNight(id) : Promise.resolve(null),
        night && night.status === "open"
          ? functions.nightStatus(id).catch((error: unknown) => {
              console.error("Could not ask whether the next round can be paired", error);
              const said = error instanceof FunctionError && error.code !== "unreachable" && error.code !== "server-error";
              // Only staff may ask: an organizer whose role was taken away is told that, plainly.
              pairingUnknown =
                error instanceof FunctionError && error.code === "not-staff"
                  ? NOT_ORGANIZER_PAIRING
                  : said
                    ? `${PAIRING_UNKNOWN} It said: ${error.message}`
                    : PAIRING_UNKNOWN;
              return null;
            })
          : Promise.resolve(null),
      ]);
      // Who settled what is a note under each game: the board stands without it if it can't be read.
      const gameIds = details?.rounds.flatMap((round) => round.boards.filter((board) => board.black !== null).map((board) => board.gameId)) ?? [];
      const settled = await organize.loadSettled(gameIds).catch((error: unknown) => {
        console.error("Could not read who settled the games", error);
        return new Map<string, Settled>();
      });
      return { night, details, status, settled, pairingUnknown, lookedAt };
    };
  }, [organize, events, functions, id, now]);

  // Players report results from their phones, so it looks again every twenty seconds. A failed look
  // again keeps what the screen had, saying it may be out of date.
  // While the night's channel is joined, a report shows here as soon as it is made, and the
  // timer only backs it up.
  const eventOf = useCallback(() => id, [id]);
  const { loaded, reload: load, updatedAt, live } = usePolledLoad(read, "the meetup", () => now().getTime(), { watcher: events, eventOf });

  // What holds up closing, worked out from the page's own data with the server's rule, so the
  // button can say so before it is tapped. The server still decides when it is tapped.
  const closing = useMemo((): { canClose: boolean; blockers: (ClosingBlocker | LadderClosingBlocker)[] } | null => {
    const night = loaded.name === "ready" ? loaded.value.night : null;
    const details = loaded.name === "ready" ? loaded.value.details : null;
    if (!night || !details) return null;
    // A Ladder night closes by its quads, with the same rule close-night uses.
    if (night.format === "ladder") {
      return ladderClosingReadiness({
        status: night.status,
        format: night.format,
        quads: (details.quads ?? []).map((quad) => ({ ids: quad.players, pick: quad.pick })),
        games: details.rounds.flatMap((round) =>
          round.boards.flatMap((board) =>
            board.black === null || board.quad === undefined
              ? []
              : [
                  {
                    quad: board.quad,
                    round: round.number,
                    board: board.board,
                    white: board.white.userId,
                    black: board.black.userId,
                    result: board.result,
                    status: board.status,
                    claimed: board.noShowClaim !== null,
                    ...((board.disputedBy ?? null) !== null ? { disputed: true } : {}),
                  },
                ],
          ),
        ),
      });
    }
    return closingReadiness({
      status: night.status,
      format: night.format,
      roundsPaired: details.rounds.length,
      games: details.rounds.flatMap((round) =>
        round.boards.map((board) => ({
          round: round.number,
          board: board.board,
          status: board.status,
          claimed: board.noShowClaim !== null,
          ...((board.disputedBy ?? null) !== null ? { disputed: true } : {}),
        })),
      ),
    });
  }, [loaded]);

  return { loaded, load, updatedAt, live, closing };
}
