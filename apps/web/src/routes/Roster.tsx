// The club's roster: everyone in the club, with the club rating at the end of
// each row, by name or, at a tap, by rating. A name opens that player's card.
import { useMemo, useState } from "react";
import { Link, useLocation } from "react-router";
import { useAuth } from "../auth/auth";
import { Avatar } from "../lib/Avatar";
import { Icon } from "../lib/Icon";
import { PlayerLink } from "../lib/PlayerLink";
import { useLoaded } from "../lib/useLoaded";
import { Waiting } from "../lib/Waiting";
import {
  anyUnrated,
  inOrder,
  memberCount,
  orderOf,
  ORDERS,
  ratingCell,
  rosterPath,
  UNRATED_LAST,
  type RosterMember,
  type RosterOrder,
  type RosterStore,
} from "../roster/roster";

interface Props {
  /** Null only in a build with no backend, where nobody can be signed in. */
  roster: RosterStore | null;
}

/** One member: the name, which opens their card, and their rating in a column of its own (rule 4). */
function Row({ member, you }: { member: RosterMember; you: boolean }) {
  const rating = ratingCell(member);
  return (
    <li>
      {/* Their initials, for the eye. */}
      <Avatar name={member.displayName} />
      <span className="club-roster-name">
        <PlayerLink userId={member.userId}>{member.displayName}</PlayerLink>
        {you && <span className="muted"> (you)</span>}
      </span>
      {rating && (
        <>
          {/* The space keeps the name and the rating apart for a screen reader. The row lays them out side by side. */}{" "}
          <span className={rating.hidden ? "club-roster-rating muted" : "club-roster-rating"}>
            <span aria-hidden="true">{rating.shown}</span>
            <span className="visually-hidden">{rating.said}</span>
          </span>
        </>
      )}
    </li>
  );
}

/**
 * The roster's two orders: by name, as it opens, or by club rating. Each is a link
 * to the roster in that order, so the order is in the address and still there on the way back from
 * a card; it replaces the address it is on, so Back leaves the roster in one step. The one showing
 * is underlined in red, as the page a player is on is, and marked for a screen reader.
 */
function Order({ order }: { order: RosterOrder }) {
  return (
    <div className="roster-order" role="group" aria-labelledby="roster-order">
      <span className="label" id="roster-order">
        Order by
      </span>
      {ORDERS.map((choice) => (
        <Link key={choice.order} to={rosterPath(choice.order)} replace {...(choice.order === order ? { "aria-current": "true" as const } : {})}>
          {choice.word}
        </Link>
      ))}
    </div>
  );
}

/** Use inside RequireSession. Everyone in the club, by name or by rating. */
export function Roster({ roster }: Props) {
  const { state } = useAuth();
  const me = state.status === "signed-in" ? state.session.user.id : null;
  const load = useMemo(() => (roster ? () => roster.loadRoster() : null), [roster]);
  const loaded = useLoaded(load, "the roster");
  const order = orderOf(useLocation().search);
  const members = useMemo(() => (loaded.name === "ready" ? inOrder(loaded.value, order) : []), [loaded, order]);
  // Finding one person in a long list: what is typed narrows the names, as it is
  // typed, to those with it anywhere in them, whatever the capitals. Nothing is sent anywhere.
  const [find, setFind] = useState("");
  const wanted = find.trim().toLowerCase();
  const found = useMemo(() => (wanted ? members.filter((member) => member.displayName.toLowerCase().includes(wanted)) : members), [members, wanted]);
  if (!roster) return null;
  return (
    <section className="tonight">
      <h1>Roster</h1>
      {loaded.name !== "ready" ? (
        <Waiting loaded={loaded} what="the roster" />
      ) : members.length === 0 ? (
        <p className="muted">Nobody yet. When someone signs in and saves their name, they show up here.</p>
      ) : (
        <>
          <p className="muted">{memberCount(members.length)}. Tap a name for that player&apos;s card.</p>
          <div className="search-field">
            <Icon name="search" />
            <label className="visually-hidden" htmlFor="roster-find">
              Find a member
            </label>
            <input id="roster-find" type="search" placeholder="Find a member" autoComplete="off" value={find} onChange={(event) => setFind(event.target.value)} />
          </div>
          <Order order={order} />
          {found.length === 0 ? (
            <p className="muted" role="status">
              Nobody by that name.
            </p>
          ) : (
            <ul className="club-roster">
              {found.map((member) => (
                <Row key={member.userId} member={member} you={member.userId === me} />
              ))}
            </ul>
          )}
          {order === "rating" && anyUnrated(members) && <p className="small muted">{UNRATED_LAST}</p>}
        </>
      )}
    </section>
  );
}
