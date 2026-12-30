import { useId, useMemo, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router";
import { useAuth } from "../auth/auth";
import { canOrganize } from "../auth/roles";
import { dayLabel, formatPoints, ordinal, shortDayLabel } from "../events/events";
import { PlayerLink } from "../lib/PlayerLink";
import { useLoaded } from "../lib/useLoaded";
import { SettingUp } from "../lib/Waiting";
import {
  cardResult,
  gameShown,
  percentOf,
  ratingNote,
  RATING_HIDDEN,
  seasonPathFor,
  shownTo,
  type CardGame,
  type CardRating,
  type CardSeason,
  type PlayerRecord,
  type RecordLine,
  type ShownCard,
} from "../profile/card";
import { byNight, outcomeOf, outcomeWords, ratingChange } from "../profile/history";
import { formatChange, type ProfileStore } from "../profile/profile";
import type { NightPoint } from "../profile/trend";
import { RatingTrend } from "./RatingTrend";
import { TrophiesRow } from "./TrophiesRow";
import type { TrophyStore } from "../trophies/trophies";

// Copy follows design/design-system/README.md: plain words, say what happens, no exclamation marks.
const LOAD_FAILED = "We couldn't fetch this player's card. Check your connection and reload.";
const GAMES_FAILED = "We couldn't fetch the games. Check your connection and try again.";

const realNow = () => new Date();

/** "86 pts", "1 pt", "½ pt": points with the word agreeing with the number. */
function ptsOf(points: number): string {
  const written = formatPoints(points);
  return `${written} ${written === "1" || written === "½" ? "pt" : "pts"}`;
}

/**
 * The club rating: the number in the display face, "Provisional" beside it while it
 * applies, and how many rated games it rests on; then the line of it night by night. For a viewer
 * the player hid it from, "Rating hidden" in place of all of that. `tonight` and
 * `children` are the profile's own: what tonight did to it, and the link down to the games.
 */
export function ClubRating({
  rating,
  hidden,
  nights,
  name,
  now,
  tonight,
  children,
}: {
  rating: CardRating | null;
  hidden: boolean;
  /** Null while the nights have not arrived: no line yet, and no sentence about one. */
  nights: readonly NightPoint[] | null;
  /** Null for the player's own: "your". */
  name: string | null;
  now: Date;
  tonight?: ReactNode;
  children?: ReactNode;
}) {
  const id = useId();
  return (
    <section className="your-rating" aria-labelledby={id}>
      <h2 className="label" id={id}>
        Club rating
      </h2>
      {hidden ? (
        <p className="rating-line">
          <span className="rating-hidden">{RATING_HIDDEN}</span>
        </p>
      ) : (
        <>
          <p className="rating-line">
            <span>
              <span className="rating-number">{rating?.rating ?? "None yet"}</span>
              {rating?.provisional && rating.gamesPlayed > 0 && (
                <>
                  {" "}
                  <span className="label rating-provisional">Provisional</span>
                </>
              )}
            </span>
            {tonight}
          </p>
          {rating && <p className="muted">{ratingNote(rating, name === null)}</p>}
          {nights && <RatingTrend nights={nights} name={name} now={now} />}
        </>
      )}
      {children}
    </section>
  );
}

/** W, D, L: the record's rows, the letter shown and the word a screen reader hears. */
const RESULT_ROWS = [
  ["W", "Won", "wins"],
  ["D", "Drew", "draws"],
  ["L", "Lost", "losses"],
] as const;

const COLUMNS = [
  ["Total", "total"],
  ["White", "white"],
  ["Black", "black"],
] as const;

/** A count and its share of the column's games, the share on a line of its own so 320px holds it. */
function CountCell({ count, games }: { count: number; games: number }) {
  const share = count === 0 ? null : percentOf(count, games);
  return (
    <td className="number">
      {count}
      {share && <span className="record-share">{share}</span>}
    </td>
  );
}

/**
 * The record: a real table, games played to a result in total and by colour, won, drew and
 * lost with each one's share, and the rating change those games added up to. White and Black are
 * written in full, so neither reads as a win. Byes and forfeits are not games, and are counted on a
 * line underneath.
 */
export function RecordSection({ record, hidden }: { record: PlayerRecord; hidden: boolean }) {
  const id = useId();
  const line = (column: (typeof COLUMNS)[number][1]): RecordLine => record[column];
  const { byes, opponentAbsent, absent } = record;
  return (
    <section className="card-record" aria-labelledby={id}>
      <h2 className="label" id={id}>
        Record
      </h2>
      {record.total.games === 0 ? (
        <p className="muted">No games played to a result yet.</p>
      ) : (
        <table className="record-table">
          <thead>
            <tr>
              <td />
              {COLUMNS.map(([header]) => (
                <th key={header} scope="col" className="number">
                  {header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Games</th>
              {COLUMNS.map(([header, column]) => (
                <td key={header} className="number">
                  {line(column).games}
                </td>
              ))}
            </tr>
            {RESULT_ROWS.map(([letter, word, key]) => (
              <tr key={letter}>
                <th scope="row">
                  <span aria-hidden="true">{letter}</span>
                  <span className="visually-hidden">{word}</span>
                </th>
                {COLUMNS.map(([header, column]) => (
                  <CountCell key={header} count={line(column)[key]} games={line(column).games} />
                ))}
              </tr>
            ))}
            <tr>
              <th scope="row">Rating change</th>
              {hidden ? (
                <td colSpan={COLUMNS.length} className="record-hidden">
                  {RATING_HIDDEN}
                </td>
              ) : (
                COLUMNS.map(([header, column]) => (
                  <td key={header} className="number">
                    {formatChange(line(column).change)}
                  </td>
                ))
              )}
            </tr>
          </tbody>
        </table>
      )}
      {byes + opponentAbsent + absent > 0 && (
        <p className="small muted record-apart">
          Byes {byes} · Opponent didn&apos;t come {opponentAbsent} · Not there {absent}
        </p>
      )}
    </section>
  );
}

/** One row per season the player took part in, the latest first, each a link to its table with their row marked. */
export function SeasonsSection({ seasons, userId }: { seasons: readonly CardSeason[]; userId: string }) {
  const id = useId();
  return (
    <section className="card-seasons" aria-labelledby={id}>
      <h2 className="label" id={id}>
        Seasons
      </h2>
      {seasons.length === 0 ? (
        <p className="muted">No season yet. A season counts once its first meetup is closed.</p>
      ) : (
        <ul>
          {seasons.map(({ season, place, points, nightsPlayed }) => (
            <li key={season.id}>
              <Link className="season-row" to={seasonPathFor(season.id, userId)}>
                <span className="season-row-name">{season.name}</span>{" "}
                <span className="season-line">
                  {ordinal(place)} · {ptsOf(points)} · {nightsPlayed} {nightsPlayed === 1 ? "meetup" : "meetups"}
                </span>
                <span className="chevron" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const COLOUR_WORDS = { white: "White", black: "Black" } as const;

/** W, D or L with its word for a screen reader; a bye or a forfeit in the list's words. */
function ResultOf({ game }: { game: CardGame }) {
  const result = cardResult(game);
  if (!result) return <>{outcomeWords(game)}</>;
  return (
    <>
      <span aria-hidden="true">{result.letter}</span>
      <span className="visually-hidden">{result.words}</span>
      {game.kind !== "regular" && ", not rated"}
    </>
  );
}

/** The opponent, a link to their card, and their rating at the time in mono. Nothing for a bye. */
function Opponent({ game }: { game: CardGame }) {
  if (!game.opponent) return null;
  return (
    <>
      <PlayerLink userId={game.opponent.userId}>{game.opponent.displayName}</PlayerLink>
      {game.opponentRating !== null && (
        <>
          {" "}
          <span className="card-game-rating">({game.opponentRating})</span>
        </>
      )}
    </>
  );
}

/**
 * "1st · 3½ pts": the player's place and points that night, from its table. On a night in sections
 * the place is in theirs, which it names: "1st in Under 1000 · 3½ pts".
 */
function nightLine(game: CardGame): string | null {
  const section = game.section === undefined ? "" : ` in ${game.section}`;
  if (!game.nightResult) return game.section ?? null;
  return `${ordinal(game.nightResult.place)}${section} · ${ptsOf(game.nightResult.points)}`;
}

type GamesState =
  | { name: "closed" }
  | { name: "loading"; games: CardGame[]; total: number }
  | { name: "ready"; games: CardGame[]; total: number }
  | { name: "failed"; games: CardGame[]; total: number };

/**
 * Every game, behind a fold that starts closed, "All games · 222": newest first, grouped by
 * night, the first fifty and then "Show more". Each night's heading links to its final table, with
 * the player's place and points that night; each game is the round, the colour in full, W, D or L,
 * the rating change and the opponent with their rating at the time. Byes and forfeits are there
 * too, with no change. The games are read only once the fold is opened.
 *
 * On a laptop the same games are a table with a column each: the stylesheet shows
 * one or the other, so a screen reader hears each game once.
 */
function CardGames({
  profiles,
  userId,
  count,
  hidden,
  now,
}: {
  profiles: Pick<ProfileStore, "loadCardGames">;
  userId: string;
  count: number;
  hidden: boolean;
  now: Date;
}) {
  const id = useId();
  const [state, setState] = useState<GamesState>({ name: "closed" });

  const more = (games: CardGame[], total: number) => {
    if (!profiles.loadCardGames) return;
    setState({ name: "loading", games, total });
    profiles.loadCardGames(userId, games.length).then(
      (page) => setState({ name: "ready", games: [...games, ...page.games.map((game) => gameShown(game, hidden))], total: page.total || total }),
      (error: unknown) => {
        console.error("Could not load the games", error);
        setState({ name: "failed", games, total });
      },
    );
  };
  const opened = (open: boolean) => {
    if (open && state.name === "closed") more([], count);
  };

  const games = state.name === "closed" ? [] : state.games;
  const total = state.name === "closed" ? count : state.total;
  const unmoved = games.some((game) => ratingChange(game) === null);
  return (
    <section className="card-games" aria-labelledby={id}>
      <details className="earlier" onToggle={(event) => opened(event.currentTarget.open)}>
        <summary>
          <h2 className="label" id={id}>
            All games · {count}
          </h2>
        </summary>
        {count === 0 && <p className="muted">No games yet. Each one shows up here once its result is final.</p>}
        {state.name === "loading" && games.length === 0 && <SettingUp what="the games" />}
        {hidden && games.length > 0 && <p className="small muted">{RATING_HIDDEN}: no rating changes.</p>}
        {games.length > 0 && (
          <>
            <div className="card-game-list">
              {byNight(games).map(({ night, games: ofNight }) => {
                const said = nightLine(ofNight[0]!);
                return (
                  <section key={night.id} className="history-night" aria-label={night.name}>
                    <h3 className="label">
                      <Link to={`/nights/${night.id}`}>{night.name}</Link>{" "}
                      <span className="history-when">
                        {dayLabel(night.startsAt, now)}
                        {said && ` · ${said}`}
                      </span>
                    </h3>
                    <ol>
                      {ofNight.map((game) => (
                        <CardGameRow key={game.gameId} game={game} />
                      ))}
                    </ol>
                  </section>
                );
              })}
            </div>
            <CardGamesTable games={games} now={now} />
            {unmoved && !hidden && <p className="small muted">Byes, forfeits and unrated games don&apos;t move a rating.</p>}
          </>
        )}
        {state.name === "failed" && (
          <p className="problem" role="alert">
            {GAMES_FAILED}
          </p>
        )}
        {(state.name === "ready" || state.name === "failed" || (state.name === "loading" && games.length > 0)) && games.length < total && (
          <button type="button" className="button" disabled={state.name === "loading"} onClick={() => more(games, total)}>
            {state.name === "loading" ? "Loading" : "Show more"}
          </button>
        )}
        {games.length > 0 && (
          <p className="small muted" role="status">
            {games.length < total ? `${games.length} of ${total} games.` : `All ${total} ${total === 1 ? "game" : "games"}.`}
          </p>
        )}
      </details>
    </section>
  );
}

/** One game on a phone: "Round 2 · White · W · +14 · Eli (1146)". */
function CardGameRow({ game }: { game: CardGame }) {
  const outcome = outcomeOf(game);
  const change = ratingChange(game);
  if (outcome === "bye" || outcome === "requested-bye") {
    return (
      <li className="card-game">
        <span className="muted">Round {game.round}</span> <span className="card-game-result">{outcomeWords(game)}</span>
      </li>
    );
  }
  return (
    <li className="card-game">
      <span className="muted">Round {game.round}</span> <span>{COLOUR_WORDS[game.colour]}</span>{" "}
      <span className="card-game-result">
        <ResultOf game={game} />
      </span>{" "}
      <span className="rating-change">{change === null ? "" : formatChange(change)}</span>{" "}
      <span className="card-game-opponent">
        <Opponent game={game} />
      </span>
    </li>
  );
}

/** The same games as a table, for a laptop. */
function CardGamesTable({ games, now }: { games: readonly CardGame[]; now: Date }) {
  return (
    <table className="history-table card-games-table">
      <thead>
        <tr>
          <th scope="col" className="history-date">
            Date
          </th>
          <th scope="col" className="history-night-name">
            Meetup
          </th>
          <th scope="col" className="number history-round">
            <span aria-hidden="true">Rd</span>
            <span className="visually-hidden">Round</span>
          </th>
          <th scope="col" className="history-colour">
            Colour
          </th>
          <th scope="col" className="history-result">
            Result
          </th>
          <th scope="col" className="number history-change">
            <span aria-hidden="true">Change</span>
            <span className="visually-hidden">Rating change</span>
          </th>
          <th scope="col">Opponent</th>
        </tr>
      </thead>
      {byNight(games).map(({ night, games: ofNight }) => {
        const said = nightLine(ofNight[0]!);
        return (
          <tbody key={night.id}>
            {ofNight.map((game, index) => {
              const outcome = outcomeOf(game);
              const bye = outcome === "bye" || outcome === "requested-bye";
              const change = ratingChange(game);
              return (
                <tr key={game.gameId}>
                  {index === 0 && (
                    <>
                      <td className="history-date" rowSpan={ofNight.length}>
                        {shortDayLabel(night.startsAt, now)}
                      </td>
                      <th scope="rowgroup" className="history-night-name" rowSpan={ofNight.length}>
                        <Link to={`/nights/${night.id}`}>{night.name}</Link>
                        {said && <span className="history-season">{said}</span>}
                      </th>
                    </>
                  )}
                  <td className="number history-round">{game.round}</td>
                  {/* Nobody sat across the board from a bye, so it had no colour. */}
                  <td className="history-colour">{bye ? "" : COLOUR_WORDS[game.colour]}</td>
                  <td className="history-result">
                    <ResultOf game={game} />
                  </td>
                  <td className="number history-change">{change === null ? "" : formatChange(change)}</td>
                  <td className="history-opponent">
                    <Opponent game={game} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        );
      })}
    </table>
  );
}

interface Props {
  /** Null only in a build with no Supabase settings, where nobody can be signed in. */
  profiles: ProfileStore | null;
  /** The player's trophies and season awards. Left out, the card shows none. */
  trophies?: TrophyStore | null;
  /** The time, for the tests. */
  now?: () => Date;
}

/**
 * Use inside RequireName. A player's card, for any signed-in member: their name, club rating
 * and its line night by night, their record, their seasons, and every game behind a fold. Never an
 * email; a removed player is their placeholder and nothing more; a
 * hidden rating is "Rating hidden" to everyone but the player and staff. On a
 * laptop, the games are a pane of their own beside the rest, as on the profile.
 */
function PlayerCardPage({ profiles, trophies = null, playerId, now = realNow }: Props & { playerId: string }) {
  const { state } = useAuth();
  const session = state.status === "signed-in" ? state.session : null;
  const load = useMemo(() => (profiles?.loadCard ? () => profiles.loadCard!(playerId) : null), [profiles, playerId]);
  const loaded = useLoaded(load, "the player's card");

  if (!session || !profiles?.loadCard) return null;
  if (loaded.name === "loading") return <SettingUp what="the player's card" />;
  if (loaded.name === "failed") {
    return (
      <section className="panel">
        <h1>Player</h1>
        <p className="problem" role="alert">
          {LOAD_FAILED}
        </p>
      </section>
    );
  }
  if (loaded.value === null) {
    return (
      <section className="panel">
        <h1>No such player</h1>
        <p className="muted">The link may be wrong. Every player is in the season&apos;s table.</p>
        <p>
          <Link to="/season">The season</Link>
        </p>
      </section>
    );
  }
  const card: ShownCard = shownTo(loaded.value, { userId: session.user.id, staff: canOrganize(session.roles) });
  const today = now();
  const you = card.player.userId === session.user.id;
  if (card.player.removed) {
    return (
      <section className="panel">
        <h1>{card.player.displayName}</h1>
        <p className="muted">This player&apos;s account was removed. Their games stay in each meetup&apos;s table under this name.</p>
      </section>
    );
  }
  return (
    <section className="panel profile wide player-card">
      <h1>
        {card.player.displayName}
        {you && (
          <>
            {" "}
            <span className="muted">(you)</span>
          </>
        )}
      </h1>
      <ClubRating rating={card.rating} hidden={card.hidden} nights={card.nights} name={you ? null : card.player.displayName} now={today}>
        {you && (
          <p>
            <Link to="/me">Your profile</Link>
          </p>
        )}
      </ClubRating>
      <RecordSection record={card.record} hidden={card.hidden} />
      <TrophiesRow trophies={trophies} userId={card.player.userId} />
      <SeasonsSection seasons={card.seasons} userId={card.player.userId} />
      <CardGames profiles={profiles} userId={card.player.userId} count={card.gameCount} hidden={card.hidden} now={today} />
    </section>
  );
}

/** The player in the address. Keyed by them, so another player's card starts afresh. */
export function PlayerCardRoute({ profiles, trophies = null, now }: Props) {
  const { id = "" } = useParams();
  return <PlayerCardPage key={id} profiles={profiles} trophies={trophies} playerId={id} {...(now ? { now } : {})} />;
}
