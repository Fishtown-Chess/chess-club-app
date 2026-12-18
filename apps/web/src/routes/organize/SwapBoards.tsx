// Swapping two players' boards, or flipping a board's colours, on the organizer's night page:
// under the latest round's boards, while some of them have not been played
// on. Two lists pick the players, and the inline question says what will happen before it does. The
// swap is the database's (swap_players()); the lists offer only what it allows, from swapSeats().
import { useRef, useState, type FormEvent } from "react";
import type { Round } from "../../events/events";
import { Confirm } from "../../lib/Confirm";
import { flipsColours, sameSection, seatLabel, swapQuestion, swapSeats, type Act, type Seat } from "../../organize/organize";
import type { KeyboardTo } from "./useKeyboardAfterTap";

export function SwapBoards({
  round,
  busy,
  act,
  swap,
  asking,
  setAsking,
  toBoards,
}: {
  round: Round;
  busy: string | null;
  act: Act;
  swap: (first: Seat, second: Seat) => Promise<void>;
  asking: string | null;
  setAsking: (asking: "swap" | null) => void;
  /** Where the keyboard goes once the swap is made: the boards, which show it. */
  toBoards: KeyboardTo;
}) {
  const [open, setOpen] = useState(false);
  const [first, setFirst] = useState("");
  const [second, setSecond] = useState("");
  const opener = useRef<HTMLButtonElement>(null);
  const goAhead = useRef<HTMLButtonElement>(null);
  const seats = swapSeats(round);
  // A seat by its value in a list: the game and the player, as the screen sees them now.
  const key = (seat: Seat) => `${seat.gameId}:${seat.userId}`;
  const chosen = seats.find((seat) => key(seat) === first) ?? null;
  const other = seats.find((seat) => key(seat) === second) ?? null;
  if (seats.length < 2) return null;

  if (!open) {
    return (
      <button ref={opener} type="button" className="button button-quiet" onClick={() => setOpen(true)}>
        Swap two players
      </button>
    );
  }

  const ask = (event: FormEvent) => {
    event.preventDefault();
    if (chosen && other) setAsking("swap");
  };
  const close = () => {
    setOpen(false);
    setFirst("");
    setSecond("");
    setAsking(null);
    requestAnimationFrame(() => opener.current?.focus());
  };

  return (
    <div className="swap-boards">
      {asking === "swap" && chosen && other ? (
        <Confirm
          yes={flipsColours(chosen, other) ? "Yes, flip them" : "Yes, swap them"}
          primary={false}
          disabled={busy !== null}
          onYes={() =>
            act(
              "swap",
              async () => {
                await swap({ gameId: chosen.gameId, userId: chosen.userId }, { gameId: other.gameId, userId: other.userId });
                setOpen(false);
                setFirst("");
                setSecond("");
              },
              undefined,
              undefined,
              toBoards,
            )
          }
          onBack={() => setAsking(null)}
          returnTo={goAhead}
        >
          <p>{swapQuestion(chosen, other)}</p>
        </Confirm>
      ) : (
        <form className="swap-boards-form" onSubmit={ask}>
          <label htmlFor="swap-first">Swap</label>
          <select
            id="swap-first"
            value={first}
            onChange={(event) => {
              setFirst(event.target.value);
              if (event.target.value === second) setSecond("");
            }}
          >
            <option value="">Who</option>
            {seats.map((seat) => (
              <option key={key(seat)} value={key(seat)}>
                {seatLabel(seat)}
              </option>
            ))}
          </select>
          <label htmlFor="swap-second">With</label>
          <select id="swap-second" value={second} disabled={chosen === null} onChange={(event) => setSecond(event.target.value)}>
            <option value="">Who</option>
            {seats
              // On a night in sections, a swap stays inside the first player's section.
              .filter((seat) => key(seat) !== first && (chosen === null || sameSection(chosen, seat)))
              .map((seat) => (
                <option key={key(seat)} value={key(seat)}>
                  {seatLabel(seat)}
                  {chosen && flipsColours(chosen, seat) ? " (flip colours)" : ""}
                </option>
              ))}
          </select>
          <p className="small muted">Each takes the other&apos;s board and colour. Pick the two players of one board to flip its colours.</p>
          <button ref={goAhead} type="submit" className="button" disabled={busy !== null || chosen === null || other === null}>
            {chosen && other && flipsColours(chosen, other) ? "Flip colours" : "Swap them"}
          </button>
          <button type="button" className="button button-quiet" onClick={close}>
            Not now
          </button>
        </form>
      )}
    </div>
  );
}
