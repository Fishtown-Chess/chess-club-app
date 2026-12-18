// The other open meetups, on the Meetup screen: the screen is one meetup's, and until this
// a signed-in player could see no other. Each is the homepage's card (MeetupCard), with where the
// player stands on it and the one thing to do: count in, join the waitlist, or say they can't make
// it. The same writes as the screen's own night (EventStore.signUp and withdraw). The way to the
// past nights sits in the section's head, so every other meetup is found in one place.
import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import type { EventStore, Tonight } from "../events/events";
import { waitlistLine } from "../events/spaces";
import { RecheckList } from "../lib/useNotOnList";
import { useSettled } from "../lib/useSettled";
import { SETTLE_MS } from "./HomeCards";
import { FULL_LINE, MeetupCard } from "./MeetupCard";
import { comingTo, loadOtherMeetups, standingOn } from "./other-meetups";

// Copy follows design/design-system/README.md: plain words, say what happens, no exclamation marks.
const ACTION_FAILED = "That didn't go through. Check your connection and try again.";
/** Said in place of the list when the meetup on the screen is over and no other is open. */
export const NONE_OPEN = "No other meetup is open yet. The next one shows up here when an organizer opens it.";

interface Props {
  events: EventStore;
  userId: string;
  /** The meetup the screen is showing, which this list leaves out. */
  shown: string;
  /**
   * That meetup is over, so what comes next is the player's next move (rule 1): the list sits
   * under the result, its first "Count me in" is the screen's main button, and it says so when
   * nothing is open. Before that the list is the screen's last section, and is left out when empty.
   */
  over: boolean;
  now: Date;
  /** How long the cards' buttons wait before taking a tap, as the home screen's cards do. */
  settleMs?: number;
}

const pastNights = <Link to="/nights">Past meetups</Link>;

export function OtherMeetups({ events, userId, shown, over, now, settleMs = SETTLE_MS }: Props) {
  // What was read, and for which screen and player: another night's list is never shown.
  const [found, setFound] = useState<{ key: string; meetups: Tonight[] } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  // The meetup whose card has just changed under the player's thumb: its new words take the focus.
  const [changed, setChanged] = useState<string | null>(null);
  const feet = useRef(new Map<string, HTMLElement>());
  const recheckList = useContext(RecheckList);
  const key = `${shown} ${userId}`;
  // Each read takes the next number; only the newest read's answer is used.
  const newest = useRef(0);

  const read = useCallback((): Promise<void> => {
    const mine = ++newest.current;
    return loadOtherMeetups(events, shown).then(
      (meetups) => {
        if (mine === newest.current) setFound({ key: `${shown} ${userId}`, meetups });
      },
      // The night on the screen is what the screen is for: a list that can't be read is left out.
      (error: unknown) => console.error("Could not load the other meetups", error),
    );
  }, [events, shown, userId]);

  useEffect(() => {
    void read();
    return () => {
      newest.current += 1;
    };
  }, [read]);

  useEffect(() => {
    if (changed === null) return;
    feet.current.get(changed)?.querySelector<HTMLElement>(".after-tap, .button")?.focus();
    setChanged(null);
  }, [changed]);

  const meetups = found?.key === key ? found.meetups : null;
  // A card arrives a moment after the screen and moves what is under it: its buttons wait, as the
  // home screen's cards do, so a thumb on its way elsewhere does not land on one.
  const settled = useSettled(settleMs, meetups !== null);

  async function act(meetupId: string, write: "signUp" | "withdraw") {
    if (busy !== null) return;
    setBusy(meetupId);
    setFailed(null);
    try {
      await events[write](meetupId, userId);
    } catch (error) {
      console.error("Could not change the list for another meetup", error);
      setFailed(meetupId);
      setBusy(null);
      return;
    }
    await read();
    // The strip and the dot may have been asking about that meetup.
    recheckList();
    setBusy(null);
    setChanged(meetupId);
  }

  // Nothing else is open, and the night on the screen is still the player's next move: only the way back.
  if (!over && (meetups === null || meetups.length === 0)) return <p className="past-link">{pastNights}</p>;

  const waits = busy !== null || !settled;
  return (
    <section className="other-meetups" aria-labelledby="other-meetups">
      <div className="other-meetups-head">
        <h2 className="label" id="other-meetups">
          {over ? "Coming up" : "Also coming up"}
        </h2>
        {pastNights}
      </div>
      {meetups !== null && meetups.length === 0 && <p className="muted">{NONE_OPEN}</p>}
      {meetups !== null && meetups.length > 0 && (
        <ul className={settled ? "landing-nights" : "landing-nights arriving"}>
          {meetups.map((meetup, index) => {
            const { night } = meetup;
            const standing = standingOn(meetup, userId);
            const working = busy === night.id;
            // Named for its meetup, the visible words first: the screen's own night may offer the same
            // words, and a screen reader must hear which meetup a button is for.
            const button = (write: "signUp" | "withdraw", label: string, workingLabel: string, look: string) => (
              <button type="button" className={look} disabled={waits} aria-label={`${working ? workingLabel : label}, ${night.name}`} onClick={() => void act(night.id, write)}>
                {working ? workingLabel : label}
              </button>
            );
            // The one loud button a finished meetup's screen has: counting in for the next (rule 1).
            const join = over && index === 0 ? "button button-primary" : "button";
            return (
              <MeetupCard key={night.id} night={night} now={now} coming={comingTo(meetup)} spaces={meetup.spaces?.limit ?? null}>
                <div
                  className="meetup-yours"
                  ref={(foot) => {
                    if (foot) feet.current.set(night.id, foot);
                    else feet.current.delete(night.id);
                  }}
                >
                  {standing.kind === "in" && (
                    <>
                      <p className="meetup-standing after-tap" role="status" tabIndex={-1}>
                        <span aria-hidden="true">✓ </span>On the list
                      </p>
                      {button("withdraw", "Can't make it", "Taking you off", "button button-quiet")}
                    </>
                  )}
                  {standing.kind === "waiting" && (
                    <>
                      <p className="meetup-standing">On the waitlist</p>
                      <p className="after-tap" role="status" tabIndex={-1}>
                        {waitlistLine(standing.place)}
                      </p>
                      {button("withdraw", "Take me off the waitlist", "Taking you off", "button button-quiet")}
                    </>
                  )}
                  {(standing.kind === "room" || standing.kind === "full") && (
                    <>
                      {/* They said no to this one: said plainly, with the way to change their mind. */}
                      {meetup.notComing && (
                        <p className="small muted after-tap" role="status" tabIndex={-1}>
                          You said you can&apos;t make it.
                        </p>
                      )}
                      {standing.kind === "full" && <p className="muted">{FULL_LINE}</p>}
                      {button("signUp", standing.kind === "full" ? "Join the waitlist" : "Count me in", "Adding you", join)}
                    </>
                  )}
                  {failed === night.id && (
                    <p className="problem" role="alert">
                      {ACTION_FAILED}
                    </p>
                  )}
                </div>
              </MeetupCard>
            );
          })}
        </ul>
      )}
    </section>
  );
}
