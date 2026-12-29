// A night's columns in a list of nights on a wide screen: the past nights and
// the organizer's nights. The day is the row's own (LinkRow's `wide.when`); these are the cells
// after the name.
import type { Night } from "../events/events";
import type { WideCell } from "./LinkRow";

/** A night's format in a word, for its column. A casual night is "Social" on a screen. */
const FORMAT_WORDS: Record<Night["format"], string> = { swiss: "Swiss", ladder: "Ladder", casual: "Social" };

/**
 * The format, then the players where the list read them ("14 played", "6 coming"; an empty cell
 * for a draft), then the rounds, said in full ("5 rounds") and empty for a format that has none.
 * A list that did not read who came leaves the players out: pass undefined.
 */
export function nightCells(night: Pick<Night, "format" | "rounds">, players?: string | null): WideCell[] {
  return [
    { key: "format", text: FORMAT_WORDS[night.format] },
    ...(players === undefined ? [] : [{ key: "players", text: players ?? "" }]),
    night.rounds === null
      ? { key: "rounds", text: "", number: true }
      : { key: "rounds", text: String(night.rounds), said: night.rounds === 1 ? "round" : "rounds", number: true },
  ];
}
