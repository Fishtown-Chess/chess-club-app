// The night's heading on the home screen. In full before round 1: its name, then when, where
// and what is played as labelled lines. Once the night is closed it folds to "Finished", the
// day and the place over the name. While a round is in play the player has
// come to find their board, so the heading folds to one small line, where and which round, and the
// board comes next.
import { Link } from "react-router";
import { describeNight, timeControlNote, venueName, whenDay, type Night } from "../events/events";
import { AddToCalendar } from "./AddToCalendar";
import { NightFacts } from "./NightFacts";
import { Venue } from "./Venue";

/**
 * The organizer's way to the night's own page from the home screen. Once the night is closed
 * there is nothing left to run, but a result found wrong can still be corrected there.
 */
export function RunThisNight({ night }: { night: Night }) {
  return (
    <Link className="button" to={`/organize/nights/${night.id}`}>
      {night.status === "closed" ? "Correct a result" : "Run this meetup"}
    </Link>
  );
}

/** "Round 2 of 5", or "Round 2" for a night that does not say how many it has. A casual meetup has no rounds to count: "Under way". */
function roundOf(night: Night, round: number): string {
  if (night.format === "casual") return "Under way";
  return night.rounds === null ? `Round ${round}` : `Round ${round} of ${night.rounds}`;
}

/** The heading. On an open night the organizer's link is left out: the screen puts it under the player's card. */
export function NightHeading({
  night,
  now,
  organizer,
  round,
  calendar = false,
  league = null,
}: {
  night: Night;
  now: Date;
  organizer: boolean;
  /** Offer the night for the player's calendar, under its place: offersCalendar() says when. */
  calendar?: boolean;
  /**
   * The round in play: the night is open and this round, the latest, is paired. Null before that,
   * when the heading is all there is to read, and on a closed night, when nobody is looking for a
   * board.
   */
  round: number | null;
  /** The night's league, named for a player who plays in more than one. */
  league?: string | null;
}) {
  if (round !== null) {
    // One small line above the card: the place and "Today" on the left, the round on the
    // right, in red because it is what is live tonight (rule 2). The night's name stays the page's
    // heading, for the browser's title and a screen reader, out of sight.
    return (
      <div className="tonight-line">
        <h1 className="visually-hidden">{night.name}</h1>
        <p className="label">
          <span>{night.location || night.address ? <Venue night={night} after=" · Today" /> : "Today"}</span>{" "}
          {/* The round in play is what is live: a chip with the red dot (rule 2). */}
          <span className="tonight-round chip chip-live">{roundOf(night, round)}</span>
        </p>
      </div>
    );
  }
  if (night.status === "closed") {
    // Over: when and where are behind the player now, so they fold to one label over the
    // name, "Finished" first. The screen goes on to the result and to what is coming up.
    return (
      <>
        <p className="label">{["Finished", whenDay(night.startsAt, now), venueName(night.location)].filter(Boolean).join(" · ")}</p>
        <h1>{night.name}</h1>
        {organizer && <RunThisNight night={night} />}
      </>
    );
  }
  // Players see the note the organizer saw when the night was made.
  // A casual night sets no time control, so there is nothing to warn about.
  const timeNote = night.format === "casual" ? null : timeControlNote(night.timeControl.minutes, night.timeControl.increment);
  return (
    <>
      <h1>{night.name}</h1>
      {/* The league, for a player in more than one, sits with what is played. */}
      <NightFacts night={night} now={now} format={league ? `${describeNight(night)} · ${league}` : describeNight(night)} />
      {timeNote && <p className="small muted">{timeNote}</p>}
      {calendar && <AddToCalendar night={night} now={now} />}
    </>
  );
}
