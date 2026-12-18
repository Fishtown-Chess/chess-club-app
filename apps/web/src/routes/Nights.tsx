import { useMemo } from "react";
import { Link, useParams } from "react-router";
import { useAuth } from "../auth/auth";
import { dayLabel, forPlayers, type EventStore, type Night, type Tonight } from "../events/events";
import { LinkRow } from "../lib/LinkRow";
import { nightCells } from "../lib/nightColumns";
import { WideHead } from "../lib/WideHead";
import { STATUS_WORDS } from "../organize/organize";
import { useLoaded } from "../lib/useLoaded";
import { Waiting } from "../lib/Waiting";
import { ClosedNight } from "./NightTables";
import { offersCalendar } from "../events/calendar";
import { AddToCalendar } from "./AddToCalendar";
import { NightFacts } from "./NightFacts";

const realNow = () => new Date();

interface Props {
  /** Null only in a build with no Supabase settings, where nobody can be signed in. */
  events: EventStore | null;
  /** The time, for the tests. */
  now?: () => Date;
}

/** Use inside RequireSession. Every night that has been played and closed, newest first. */
export function PastNights({ events, now = realNow }: Props) {
  const load = useMemo(() => (events ? () => events.loadPastNights() : null), [events]);
  const loaded = useLoaded<Night[]>(load, "past meetups");
  if (!events) return null;
  // History, so on a laptop the list takes the shell's whole width, with a column for the day, the
  // format, the rounds and the status. The list reads the nights alone, not who
  // came, so it has no players' column: the organizer's list, which reads the counts, has one.
  return (
    <section className="tonight wide">
      <h1>Past meetups</h1>
      {loaded.name !== "ready" ? (
        <Waiting loaded={loaded} what="past meetups" />
      ) : loaded.value.length === 0 ? (
        <p className="muted">No meetup has finished yet. Once one is closed, its table is here.</p>
      ) : (
        <>
          <WideHead
            className="goes-wide night-columns without-players"
            cells={["Date", "Meetup", "Format", { text: "Rounds", number: true }, "Status", ""]}
          />
          <ul className="past-nights goes-wide night-columns without-players">
            {loaded.value.map((night) => {
              const day = dayLabel(night.startsAt, now());
              return (
                <LinkRow
                  key={night.id}
                  to={`/nights/${night.id}`}
                  name={night.name}
                  detail={day}
                  wide={{ when: { shown: day }, cells: [...nightCells(night), { key: "status", text: STATUS_WORDS[night.status] }] }}
                />
              );
            })}
          </ul>
        </>
      )}
      <p className="past-link">
        <Link to="/">Meetup</Link>
      </p>
    </section>
  );
}

/** One night's page: its final table and pairings once it is closed. */
function NightPage({ events, id, now = realNow }: Props & { id: string }) {
  const { state } = useAuth();
  const userId = state.status === "signed-in" ? state.session.user.id : null;
  const load = useMemo(() => (events ? () => events.loadNight(id) : null), [events, id]);
  // A correction, or the close, changes a night: its page hears its channel and reads it again.
  const loaded = useLoaded<Tonight | null>(load, "a meetup", { watcher: events, eventOf: (night) => night?.night.id });
  if (!events || !userId) return null;

  // A night still to come, or under way, is not a past night: its page says it is on the Tonight
  // screen, and the way back goes there.
  const open = loaded.name === "ready" && loaded.value?.night.status === "open";
  const way = open ? <Link to="/">Meetup</Link> : <Link to="/nights">All past meetups</Link>;
  const back = <p className="past-link">{way}</p>;
  // The way back at the top as well: a night's tables are long on a phone.
  const backTop = <p className="back-link">{way}</p>;
  if (loaded.name !== "ready") {
    return (
      <section className="tonight">
        <Waiting loaded={loaded} what="the meetup" />
        {back}
      </section>
    );
  }
  const shown = loaded.value && forPlayers(loaded.value);
  if (!shown) {
    return (
      <section className="tonight">
        {backTop}
        <h1>No such meetup</h1>
        <p className="muted">The link may be wrong. Every meetup that has finished is in the list.</p>
        {back}
      </section>
    );
  }
  const { night } = shown;
  // A night still to come that the player has a place on goes in their calendar from here.
  const coming = shown.attendees.some((person) => person.userId === userId && person.signedUp && !person.checkedIn);
  // History, so on a laptop the table and the pairings take the shell's whole width.
  // Tonight, which shows the same tables while a night is played, keeps the phone's column.
  return (
    <section className="tonight wide">
      {backTop}
      <h1>{night.name}</h1>
      <NightFacts night={night} now={now()} />
      {offersCalendar(night, coming, now()) && <AddToCalendar night={night} now={now()} />}
      {night.status === "closed" ? (
        <ClosedNight tonight={shown} me={userId} wide />
      ) : (
        <p className="notice" role="status">
          {night.status === "cancelled"
            ? "This meetup was cancelled."
            : // A night a week away has not started: it has no standings yet.
              shown.rounds.length > 0 || Date.parse(night.startsAt) <= now().getTime()
              ? "This meetup isn't over yet. Its standings are on the Meetup screen."
              : "This meetup hasn't started yet. It's on the Meetup screen once it's the next one."}
        </p>
      )}
      {/* For a TV or a projector at the front of the room. */}
      {night.status !== "cancelled" && (
        <p className="past-link">
          <Link to={`/nights/${night.id}/big-screen`}>Show it on the big screen</Link>
        </p>
      )}
      {back}
    </section>
  );
}

/** The night named in the address. Keyed by it, so another night's page starts afresh. */
export function NightRoute({ events, now }: Props) {
  const { id = "" } = useParams();
  return <NightPage key={id} events={events} id={id} {...(now ? { now } : {})} />;
}
