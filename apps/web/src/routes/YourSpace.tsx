// Where the player stands on a night with a limit, on the home screen: a
// space, a place on the waitlist, or room to say they're coming, with the one thing to do about it.
// The database decides every place; this says what it decided, in the club's words.
import type { ReactNode } from "react";
import { clockTime, type NightPhase, type Tonight } from "../events/events";
import { spacesFree, waitlistLine, waitsOnceReleased, yourSpace, type Spaces } from "../events/spaces";
import { NOT_ON_THE_LIST } from "../lib/useNotOnList";
import { ListCard, NotComingCard, OnListRow } from "./ListCard";
import { BACK_IN_LINE } from "./back-in";

/**
 * What the block's buttons do; Tonight makes them, so a tap goes through its one way of writing.
 * "off-waitlist" is "withdraw" by the waitlist's name: the same write, which the card afterwards
 * words as what the player did.
 */
export type SpaceAction = "sign-up" | "withdraw" | "off-waitlist" | "check-in";

interface Props {
  tonight: Tonight & { spaces: Spaces };
  userId: string;
  phase: Exclude<NightPhase, "cancelled">;
  /** A button for an action, as Tonight draws its own: the label, what it says while working, and whether it is the next move. */
  button: (action: SpaceAction, label: string, working: string, primary?: boolean) => ReactNode;
  /** They said they can't make it, and nothing since: before check-in, the quiet card that says so. */
  notComing?: boolean;
  /** That "no" was "Take me off the waitlist", tapped on this screen just now: the card says so. */
  offWaitlist?: boolean;
  /** Set once the player has left with "I'm leaving": "You left after round 2. ...", said in place of the spaces. */
  gone?: string | null;
  /**
   * The night has started and still holds this player's space: they check
   * themselves in until the release, though check-in has closed. `holdsSpaceInGrace()` says so.
   */
  inGrace?: boolean;
}

/** "2 of 20 spaces left", "1 space left". */
function left(spaces: Spaces): string {
  const free = spacesFree(spaces);
  return `${free} of ${spaces.limit} ${spaces.limit === 1 ? "space" : "spaces"} left.`;
}

/**
 * The block for a player who is not checked in on a night with a limit. Null when there is
 * nothing about spaces to say: they are checked in, which Tonight's own block shows.
 */
export function YourSpace({ tonight, userId, phase, button, notComing = false, offWaitlist = false, gone = null, inGrace = false }: Props) {
  const { spaces, night } = tonight;
  const yours = yourSpace(tonight, userId);
  if (yours.kind === "none") return null;
  const opens = clockTime(night.checkinOpensAt);
  const closes = clockTime(night.checkinClosesAt);
  const release = clockTime(spaces.releasesAt);
  const canCheckIn = phase === "checkin-open";
  const free = spacesFree(spaces) > 0;
  const offTheList = button("off-waitlist", "Take me off the waitlist", "Taking you off");
  const cantMakeIt = button("withdraw", "Can't make it", "Taking you off");
  const checkIn = button("check-in", "Check in", "Checking you in", true);

  // A player who left with "I'm leaving" is told that, as on a night with no limit, and not
  // that spaces were held and the room is full, which is for someone who held one and never came.
  // Coming back is checking in again while the database would take it: check-in
  // open, and a space for them; otherwise an organizer decides, as the line says.
  // A player who left comes back by themselves while the night is open,
  // whatever the window: with a space for them, "I'm back in"; with the room full, an organizer decides.
  if (gone) {
    const room = spaces.released ? free : yours.kind === "in" || yours.kind === "room";
    const back = night.status === "open" && room;
    return (
      <div className="tonight-you">
        <p role="status" className="after-tap" tabIndex={-1}>
          {back ? `${gone} ${BACK_IN_LINE}` : `${gone} The room is full now: find an organizer if you're back.`}
        </p>
        {back && button("check-in", "I'm back in", "Checking you back in", true)}
      </div>
    );
  }

  // From the release the room counts: a space held by someone who isn't here is
  // free, and goes to whoever checks in while one is. The release is the start plus the night's
  // grace, and every line here names it as night_spaces() answered it.
  if (spaces.released) {
    const where = yours.kind === "waiting" ? `${waitlistLine(yours.place)} ` : "";
    // A waiting player in the room checks themselves in from the release, whatever the check-in
    // window says, while a space is free. With the room full there is no
    // button, and the line says why, and that the button comes back if a space opens.
    const fromWaitlist = waitsOnceReleased(tonight, userId);
    if (!free) {
      const full = fromWaitlist
        ? `${where}The room is full now, so there's no space to check in to. If one opens up, you can check in here. Or find an organizer: they decide who else gets in.`
        : `${yours.kind === "in" ? `Spaces were held until ${release}, and the room is full now. ` : where || "The meetup is full. "}Find an organizer: they decide who else gets in.`;
      return (
        <div className="tonight-you">
          <p role="status" className="after-tap" tabIndex={-1}>{full}</p>
          {yours.kind === "waiting" && offTheList}
        </div>
      );
    }
    const mayCheckIn = canCheckIn || fromWaitlist;
    return (
      <div className="tonight-you">
        <p role="status" className="after-tap" tabIndex={-1}>
          {mayCheckIn
            ? `${where}Spaces nobody claimed by ${release} are open now. If you're here, check in.`
            : `${where}Spaces nobody claimed by ${release} are open now. Check-in has closed: find an organizer and they'll add you.`}
        </p>
        {mayCheckIn && checkIn}
        {yours.kind === "waiting" && offTheList}
      </div>
    );
  }

  const moveUp = (
    <p className="small">
      If someone with a space can&apos;t make it, you move up. Spaces nobody has claimed by {release} go to whoever is here.
    </p>
  );

  // Before check-in opens, the card a night with no limit has too: not on the list, with
  // room or without, is the one thing waiting on the player; a space or a place on the waitlist is
  // quiet, since the player has nothing to do.
  if (phase === "before-checkin") {
    if (yours.kind === "waiting") {
      return (
        <ListCard waitingOnYou={false} label="On the waitlist" line={waitlistLine(yours.place)}>
          {moveUp}
          {offTheList}
        </ListCard>
      );
    }
    // Said they can't make it: not on the list, and not asked again. Changing their
    // mind is the same tap as ever: a space while one is free, the waitlist once it is full.
    if (notComing && (yours.kind === "full" || yours.kind === "room")) {
      const full = yours.kind === "full";
      return <NotComingCard full={full} offWaitlist={offWaitlist} change={button("sign-up", full ? "Join the waitlist" : "Count me in", "Adding you")} />;
    }
    // Either way, a member who isn't coming can say so, quietly, under the one thing to do:
    // the same "no" as from a space, with no sign-up to take away.
    const notThisTime = button("withdraw", "Can't make it", "Sending");
    if (yours.kind === "full") {
      return (
        <ListCard waitingOnYou label="Not on the list yet" line="The meetup is full. Join the waitlist, and if a space opens up, it's yours.">
          {button("sign-up", "Join the waitlist", "Adding you", true)}
          <p className="small muted">Check-in opens at {opens}.</p>
          {notThisTime}
        </ListCard>
      );
    }
    if (yours.kind === "room") {
      return (
        <ListCard waitingOnYou label="Not on the list yet" line={NOT_ON_THE_LIST}>
          {button("sign-up", "Count me in", "Adding you", true)}
          <p className="small muted">
            Check-in opens at {opens}. {left(spaces)}
          </p>
          {notThisTime}
        </ListCard>
      );
    }
    return <OnListRow opens={opens} news={yours.movedIn ? "You're in: a space opened up, and it's yours." : undefined}>{cantMakeIt}</OnListRow>;
  }

  if (yours.kind === "waiting") {
    return (
      <div className="tonight-you">
        <p role="status" className="after-tap" tabIndex={-1}>{waitlistLine(yours.place)}</p>
        {moveUp}
        {offTheList}
      </div>
    );
  }

  if (yours.kind === "full") {
    return (
      <div className="tonight-you">
        <p role="status" className="after-tap" tabIndex={-1}>The meetup is full. Join the waitlist, and if a space opens up, it&apos;s yours.</p>
        {phase === "checkin-closed" ? null : button("sign-up", "Join the waitlist", "Adding you", true)}
      </div>
    );
  }

  if (yours.kind === "room") {
    return (
      <div className="tonight-you">
        <p role="status" className="after-tap" tabIndex={-1}>
          {phase === "checkin-open"
            ? `Check-in is open until ${closes}. Tap when you're in the room. ${left(spaces)}`
            : "Check-in has closed. Find an organizer and they'll add you."}
        </p>
        {canCheckIn && checkIn}
      </div>
    );
  }

  // A space of their own, held until the release: the start plus the night's grace.
  // From the start until then they check themselves in though check-in has closed, as the database
  // lets them; before the start, a window that has closed sends them to an organizer, as before.
  const yoursNow = yours.movedIn ? "You're in: a space opened up, and it's yours. " : "";
  return (
    <div className="tonight-you">
      <p role="status" className="after-tap" tabIndex={-1}>
        {phase === "checkin-open"
          ? `${yoursNow}Check in by ${release} to keep your space.`
          : inGrace
            ? `${yoursNow}Your space is held until ${release}. Check in when you're here.`
            : `${yoursNow}Check-in has closed. Find an organizer and they'll add you.`}
      </p>
      {(canCheckIn || inGrace) && checkIn}
      {cantMakeIt}
    </div>
  );
}
