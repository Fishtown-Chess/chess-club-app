// A night's facts: the date, the time, the venue and what is played, so a player picks out
// when and where at a glance. One list wherever a night is headed: Meetup before a round is paired,
// the homepage's cards, a past night's page and the organizer's page. Each fact has an icon before
// it where it had a word: the date and the time share a line, then the venue,
// then what is played. The words "Date", "Time", "Venue" and "Format" are still there for a screen
// reader, which says "Date: Thursday, November 19".
import { clockTime, describeNight, venueName, whenDay, type Night } from "../events/events";
import { Icon, type IconName } from "../lib/Icon";
import { Venue } from "./Venue";

/** A fact's name: its icon for the eye, its word for a screen reader. */
function Fact({ icon, name }: { icon: IconName; name: string }) {
  return (
    <dt>
      <Icon name={icon} />
      <span className="visually-hidden">{name}</span>
    </dt>
  );
}

/** What the list reads. The homepage's nights carry no address, check-in time or status. */
type Facts = Pick<Night, "startsAt" | "location" | "format" | "rounds" | "timeControl"> &
  Partial<Pick<Night, "address" | "checkinOpensAt" | "status">>;

/**
 * Date, Time, Venue and Format, as a description list: a screen reader says "Date: Thursday,
 * November 19". A night with no place, or only "TBD", says "To be announced". `format` replaces
 * the night's own words for what is played, where a screen adds to them.
 */
export function NightFacts({
  night,
  now,
  format = describeNight(night),
  checkIn: withCheckIn = false,
}: {
  night: Facts;
  now: Date;
  format?: string;
  /**
   * Say when check-in opens beside the time, until the night is over: for the organizer's page.
   * A player's screen says it once, on their own card.
   */
  checkIn?: boolean;
}) {
  const location = venueName(night.location);
  const placed = Boolean(location?.trim() || night.address?.trim());
  const over = night.status === "closed" || night.status === "cancelled";
  const checkIn = withCheckIn && night.checkinOpensAt && night.checkinOpensAt !== night.startsAt && !over ? clockTime(night.checkinOpensAt) : null;
  return (
    <dl className="night-facts">
      <div>
        <Fact icon="date" name="Date" />
        <dd>{whenDay(night.startsAt, now)}</dd>
      </div>
      <div>
        <Fact icon="time" name="Time" />
        <dd>
          {clockTime(night.startsAt)}
          {checkIn && ` · check-in from ${checkIn}`}
        </dd>
      </div>
      <div className="night-fact-line">
        <Fact icon="venue" name="Venue" />
        <dd>{placed ? <Venue night={{ location, address: night.address ?? null }} /> : <span className="muted">To be announced</span>}</dd>
      </div>
      <div className="night-fact-line">
        <Fact icon="meetup" name="Format" />
        <dd>{format}</dd>
      </div>
    </dl>
  );
}
