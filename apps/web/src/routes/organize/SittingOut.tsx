// Requested byes on the organizer's night page: who is sitting the next round
// out, and later ones, each with "Take it back", and a way to give anyone in the room a bye. Every
// tap is one tap with "Undo" where it was (rule 5). The rules are the database's; the
// choices offered here come from the same rule (byeChoices()), so it rarely has to say no.
import { useState, type FormEvent } from "react";
import { byeChoices, roundsPairedFor, waitingByes, type ByeRequest, type EventStore, type Tonight } from "../../events/events";
import type { Act, JustDone, OrganizerNight, Undoing } from "../../organize/organize";
import { UndoLine } from "./UndoLine";

type ByeStore = Required<Pick<EventStore, "requestBye" | "withdrawBye">>;

/** A bye tap's key, for its Undo line and the row it stands in for: one player can have several. */
const byeKey = (userId: string, round: number) => `bye-${userId}:${round}`;

export function SittingOut({
  night,
  details,
  busy,
  act,
  events,
  undoing,
}: {
  night: OrganizerNight;
  details: Tonight;
  busy: string | null;
  act: Act;
  events: ByeStore;
  undoing: Undoing;
}) {
  const [who, setWho] = useState("");
  const [round, setRound] = useState("");
  const here = details.attendees.filter((person) => person.checkedIn);
  const nameOf = (userId: string) => details.attendees.find((person) => person.userId === userId)?.displayName ?? "One player";
  const waiting = waitingByes(details);
  // Who could be given one now, and for which rounds, by the database's own rule.
  const choices = here.map((person) => ({ person, open: byeChoices(details, person.userId).open })).filter(({ open }) => open.length > 0);
  const chosen = choices.find(({ person }) => person.userId === who) ?? null;
  const rounds = chosen?.open ?? [];
  const lines = undoing.done.filter((item) => item.key.startsWith("bye-"));

  if (waiting.length === 0 && choices.length === 0 && lines.length === 0) return null;

  const takeBack = (request: ByeRequest) => {
    const name = nameOf(request.userId);
    act(`bye-out-${request.userId}`, () => events.withdrawBye(night.id, request.userId, request.round), name, {
      key: byeKey(request.userId, request.round),
      text: `${name} plays round ${request.round} after all.`,
      detail: `out:${request.round}`,
      name,
    });
  };
  const give = (event: FormEvent) => {
    event.preventDefault();
    const number = Number(round);
    if (!chosen || !rounds.includes(number)) return;
    const { userId, displayName } = chosen.person;
    act(`bye-in-${userId}`, () => events.requestBye(night.id, userId, number), displayName, {
      key: byeKey(userId, number),
      text: `${displayName} sits round ${number} out.`,
      detail: `in:${number}`,
      name: displayName,
    });
    setWho("");
    setRound("");
  };
  /** The line for a tap just made, with the write that takes it back: the bye asked for again, or taken back. */
  const line = (item: JustDone) => {
    const [way, number] = item.detail.split(":") as ["in" | "out", string];
    const userId = item.key.slice("bye-".length, -`:${number}`.length);
    const run = () => (way === "in" ? events.withdrawBye : events.requestBye)(night.id, userId, Number(number));
    return <UndoLine key={item.key} item={item} undoing={undoing} busy={busy} run={run} about={item.name ?? ""} listItem />;
  };
  // Marked, so the night page can put the keyboard on it when an Undo asks for the bye again.
  const row = (request: ByeRequest, label: string) =>
    lines.some((item) => item.key === byeKey(request.userId, request.round)) ? null : (
      <li key={`${request.userId}-${request.round}`} data-row={byeKey(request.userId, request.round)} tabIndex={-1}>
        <span>{label}</span>
        <button
          type="button"
          className="button button-quiet"
          disabled={busy !== null}
          aria-label={`Take it back: ${nameOf(request.userId)}'s bye for round ${request.round}`}
          onClick={() => takeBack(request)}
        >
          Take it back
        </button>
      </li>
    );
  // The next round of the player's own section, on a night in sections.
  const nextFor = (request: ByeRequest) => roundsPairedFor(details, request.userId) + 1;
  const forNext = waiting.filter((request) => request.round === nextFor(request));
  const later = waiting.filter((request) => request.round > nextFor(request));

  return (
    <section className="sitting-out" aria-labelledby="organize-byes">
      <h3 className="label" id="organize-byes">
        Asked to sit out
      </h3>
      {waiting.length === 0 && lines.length === 0 && <p className="muted">Nobody has asked for a bye.</p>}
      {(forNext.length > 0 || later.length > 0 || lines.length > 0) && (
        <ul className="roster">
          {forNext.map((request) => row(request, `${nameOf(request.userId)}, round ${request.round}`))}
          {later.map((request) => row(request, `${nameOf(request.userId)}, round ${request.round}`))}
          {lines.map(line)}
        </ul>
      )}
      {/* The rule, behind a tap: an organizer reads it once. */}
      <details className="more-help">
        <summary>How byes work</summary>
        <p className="small muted">
          A bye asked for is worth no points. Players can ask for any round not yet paired, as many as they like, and take one back until its round is paired.
        </p>
      </details>
      {choices.length > 0 && (
        <form className="give-bye" onSubmit={give}>
          <label htmlFor="give-bye-who">Give someone a bye</label>
          <select
            id="give-bye-who"
            className="give-bye-who"
            value={who}
            onChange={(event) => {
              setWho(event.target.value);
              setRound("");
            }}
          >
            <option value="">Who</option>
            {choices.map(({ person }) => (
              <option key={person.userId} value={person.userId}>
                {person.displayName}
              </option>
            ))}
          </select>
          <select aria-label="Which round" value={round} disabled={chosen === null} onChange={(event) => setRound(event.target.value)}>
            <option value="">Round</option>
            {rounds.map((number) => (
              <option key={number} value={number}>
                Round {number}
              </option>
            ))}
          </select>
          <button type="submit" className="button" disabled={busy !== null || chosen === null || round === ""}>
            {busy?.startsWith("bye-in-") ? "Saving" : "Sit them out"}
          </button>
        </form>
      )}
    </section>
  );
}
