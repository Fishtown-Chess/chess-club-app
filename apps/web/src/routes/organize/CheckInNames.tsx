// A name on the check-in list, with the quiet marks beside it: a rating the player hid,
// a ban, a first night, no rating given, and having left. The name opens the
// player's sheet to change it where the organizer can.
import { withRatingForStaff, type Attendee, type BoardPlayer } from "../../events/events";

/**
 * A note beside a rating the player hid: the organizer sees it to run the night, and knows
 * not to read it out or leave it on a screen the room can see.
 */
export function HiddenNote({ person }: { person: { hiddenRating?: number | null } }) {
  return person.hiddenRating != null ? <span className="small muted"> · hidden from players</span> : null;
}

/** The quiet mark beside a banned player's name: that they are banned, and nothing more. */
export function BannedNote({ banned }: { banned: boolean }) {
  return banned ? <span className="small muted"> · banned</span> : null;
}

/** Someone whose name the organizer can change: anyone on the list, or found by the search. */
export type Named = BoardPlayer & { hiddenRating?: number | null };

/**
 * A name on the check-in list, with the club rating, that opens the player's sheet to change it:
 * a made-up "Player d5fe865d", a typo, or a name the room can't tell from another's. It looks
 * as the name always has, and is read out as what a tap does. Plain words when the name can't be
 * changed from here.
 */
export function Name({ who, onName }: { who: Named; onName: ((who: Named) => void) | undefined }) {
  const shown = withRatingForStaff(who);
  if (!onName) return <>{shown}</>;
  return (
    <button type="button" className="person-name" aria-label={`${shown}, change the name`} onClick={() => onName(who)}>
      {shown}
    </button>
  );
}

/**
 * A name with the club rating, a hidden one too, marked when the player hid it, is on their
 * first night, gave no rating of their own, has left or is banned.
 */
export function Person({
  person,
  first = false,
  banned = false,
  onName,
}: {
  person: Attendee;
  first?: boolean;
  banned?: boolean;
  onName?: ((who: Named) => void) | undefined;
}) {
  return (
    <span>
      <Name who={person} onName={onName} />
      <HiddenNote person={person} />
      <BannedNote banned={banned} />
      {first && <span className="small first-night"> · first meetup</span>}
      {person.ratingGiven === false && <span className="small muted"> · no rating given</span>}
      {person.leftAfterRound != null && <span className="small muted"> · left after round {person.leftAfterRound}</span>}
    </span>
  );
}
