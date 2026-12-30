// A player's trophies and season awards on their card, and so on their own profile: each trophy
// with its metal and the season it was for, by name and dates, linking to that season's table with
// the player's row marked. A card with none shows nothing extra. It reads on its own, so the card
// never waits for it.
import { useId, useMemo } from "react";
import { Link } from "react-router";
import { seasonDates } from "../events/season";
import { useAnswer } from "../lib/useAnswer";
import { seasonPathFor } from "../profile/card";
import { AWARD_TITLES, metalOf, NO_HONOURS, trophyName, type CardSeasonRef, type PlayerHonours, type TrophyStore } from "../trophies/trophies";
import { Trophy } from "./Trophy";

interface Props {
  /** Null in a build with no backend. */
  trophies: TrophyStore | null;
  userId: string;
}

const datesOf = (season: CardSeasonRef) => seasonDates({ startsOn: season.startsOn, endsOn: season.endsOn });

export function TrophiesRow({ trophies, userId }: Props) {
  const ask = useMemo(() => (trophies ? () => trophies.loadPlayerHonours(userId) : null), [trophies, userId]);
  const honours = useAnswer<PlayerHonours>(ask, NO_HONOURS, "Could not load the player's trophies");
  const trophiesId = useId();
  const awardsId = useId();
  return (
    <>
      {honours.trophies.length > 0 && (
        <section className="card-seasons card-trophies" aria-labelledby={trophiesId}>
          <h2 className="label" id={trophiesId}>
            Trophies
          </h2>
          <ul>
            {honours.trophies.map(({ season, place }) => (
              <li key={season.id}>
                <Link className="season-row trophy-row" to={seasonPathFor(season.id, userId)}>
                  <Trophy metal={metalOf(place)} size={32} />
                  <span className="trophy-row-words">
                    <span className="season-row-name">
                      {trophyName(metalOf(place))} · {season.name}
                    </span>{" "}
                    <span className="season-line">{datesOf(season)}</span>
                  </span>
                  <span className="chevron" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {honours.awards.length > 0 && (
        <section className="card-seasons card-awards" aria-labelledby={awardsId}>
          <h2 className="label" id={awardsId}>
            Season awards
          </h2>
          <ul>
            {honours.awards.map(({ season, award }) => (
              <li key={`${season.id} ${award}`}>
                <Link className="season-row" to={seasonPathFor(season.id, userId)}>
                  <span className="season-row-name">{AWARD_TITLES[award]}</span> <span className="season-line">{season.name}</span>
                  <span className="chevron" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
