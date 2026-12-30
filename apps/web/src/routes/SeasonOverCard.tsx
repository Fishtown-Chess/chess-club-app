// The card on Home that points to a season's trophies: "[Season] is over. See who won." It shows
// for the season awarded most recently until this device has watched its reveal, and reads on its
// own: the meetup above never waits for it, and a failed read shows nothing.
import { useMemo } from "react";
import { Link } from "react-router";
import { useAuth } from "../auth/auth";
import { useAnswer } from "../lib/useAnswer";
import { deviceStorage, homeCardDue, seasonPath, type AwardedSeason, type TrophyStore } from "../trophies/trophies";

const realNow = () => new Date();

interface Props {
  /** Null in a build with no backend. */
  trophies: TrophyStore | null;
  /** Where watched reveals are remembered. Left out, the device's own storage. */
  storage?: Pick<Storage, "getItem" | "setItem"> | null;
  /** The time, for the tests. */
  now?: () => Date;
}

/** Use inside RequireSession, with the home screen's other cards. */
export function SeasonOverCard({ trophies, storage, now = realNow }: Props) {
  const { state } = useAuth();
  const userId = state.status === "signed-in" ? state.session.user.id : null;
  // Asked again for another player: someone else's answer is never shown.
  const ask = useMemo(() => (trophies && userId ? () => trophies.loadLatestAwarded() : null), [trophies, userId]);
  const latest = useAnswer<AwardedSeason | null>(ask, null, "Could not load the season that was awarded last");
  const kept = storage === undefined ? deviceStorage() : storage;
  if (!latest || !userId || !homeCardDue(latest, kept, now())) return null;
  return (
    <div className="home-cards">
      <section className="club-card" aria-label={`${latest.name} is over`}>
        <p className="card-question">{latest.name} is over. See who won.</p>
        <Link className="button" to={seasonPath(latest.seasonId)}>
          See who won
        </Link>
      </section>
    </div>
  );
}
