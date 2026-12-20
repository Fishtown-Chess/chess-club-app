// The night form: a new night, or an existing one's changes, on about one screen.
import { useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { MAX_SWISS_ROUNDS, MAX_TIME_CONTROL_INCREMENT, MAX_TIME_CONTROL_MINUTES, DEFAULT_SPLIT_RATING, SPLIT_RATING_MAX, SPLIT_RATING_MIN } from "@fscc/rules";
import { useClub } from "../../club/useClub";
import { clubDate, clockTime, mapsUrl } from "../../events/events";
import { seasonDates, type Season } from "../../events/season";
import { leagueName, leaguesIRun, NOT_LISTED, RUNS_NO_LEAGUE, runsAnything, runsLeague, whatIRun, type League } from "../../leagues/leagues";
import { usePerson } from "../../leagues/useWhatIRun";
import {
  NOT_ORGANIZER,
  acceleratedHint,
  sectionsHint,
  checkinClosesNextDay,
  clubTimeToIso,
  isLadderSeason,
  nextDay,
  noSuchTimeLine,
  refusedInWords,
  roleTakenAway,
  seasonOn,
  checkNight,
  draftOfNight,
  lastPlace,
  newNightDraft,
  nightDurationNote,
  spacesNote,
  EVENT_NAME_MAX,
  MAX_BOARDS,
  MAX_SPACES,
  MAX_SPACES_GRACE_MINUTES,
  SPACES_GRACE_HINT,
  StaleError,
  timeControlNote,
  type NightDraft,
  type NightProblem,
  type OrganizerStore,
} from "../../organize/organize";
import { useLoaded } from "../../lib/useLoaded";
import { Waiting } from "../../lib/Waiting";
import { SAVE_FAILED, showFirstProblem, useShownFailure, withoutProblems } from "./form-parts";
import { Field, FieldRow, FormTop } from "./FormParts";
import type { OrganizeProps as Props } from "./Organize";

const NIGHT_MOVED_ON = "That meetup changed on another phone: it may have been closed or cancelled. Nothing was saved.";

const realNow = () => new Date();

const NIGHT_PROBLEMS: Record<NightProblem, string> = {
  "name-length": `A name needs 1 to ${EVENT_NAME_MAX} characters.`,
  date: "Pick the meetup's date.",
  start: "Pick when the meetup starts.",
  "checkin-opens": "Pick when check-in opens.",
  "checkin-closes": "Pick when check-in closes.",
  "checkin-order": "Check-in has to close after it opens.",
  rounds: `Rounds are a whole number from 1 to ${MAX_SWISS_ROUNDS}.`,
  "rounds-paired": "A meetup can't have fewer rounds than it has already paired.",
  minutes: `Minutes are a whole number from 1 to ${MAX_TIME_CONTROL_MINUTES}.`,
  increment: `Seconds a move are a whole number from 0 to ${MAX_TIME_CONTROL_INCREMENT}.`,
  spaces: `Spaces are a whole number from 1 to ${MAX_SPACES}, or blank for no limit.`,
  "spaces-grace": `Minutes to hold spaces are a whole number from 0 to ${MAX_SPACES_GRACE_MINUTES}.`,
  boards: `Boards are a whole number from 1 to ${MAX_BOARDS}, or blank to pair once at the start.`,
  "split-rating": `The split is a club rating, a whole number from ${SPLIT_RATING_MIN} to ${SPLIT_RATING_MAX}.`,
  "date-past": "That date has passed. Pick today or a day to come.",
  // Said with the time and the day: noSuchTimeLine().
  "no-such-time": "That time isn't on the clock that day. Pick another time.",
  // Said with the season's days: seasonDatesLine().
  "season-dates": "This meetup isn't on one of the season's days. Pick the season it is in, or No season.",
};

/** What the form says when the night isn't on one of its season's days. */
function seasonDatesLine(season: Season): string {
  return `${season.name} runs from ${seasonDates(season)}, and this meetup isn't on one of its days. Pick the season it is in, or No season.`;
}

/** The night form's text fields: the two choices are not typed in. */
type TextField = Exclude<keyof NightDraft, "format" | "autoRounds" | "accelerated" | "sections">;

/** What the form says under the games for a casual night, in place of how long the rounds take. */
const CASUAL_NOTE = "Social: one board each at the start, and a board for whoever checks in later. Then play whoever's free. No set time control: players pick their own speed.";
/** Under a seated Ladder night's season: why it can't be changed, and what would let it. */
export const SEATED_SEASON =
  "The quads are seated from this season's ladder, so the meetup stays in it. To move it, take the seating back first, while nobody has played.";

const LADDER_NOTE = "The Ladder: three games each in a quad of four, about 75 to 90 minutes.";

/** The night form, once what it starts from has loaded. */
function NightFields({
  organize,
  id,
  initial,
  seasons,
  leagues = [],
  today,
  roundsPaired = 0,
  open = false,
  seated = false,
}: {
  organize: OrganizerStore;
  id: string | null;
  initial: NightDraft;
  seasons: Season[];
  /**
   * The leagues. With two or more, a night in no season says which it is in, and
   * each season says whose it is. With one, nothing asks.
   */
  leagues?: readonly League[];
  /** Today on the club's clock: a new date can't be before it. */
  today: string;
  /** Rounds already paired: the date and times are fixed once there is one. */
  roundsPaired?: number;
  /** The night is open: players can see it already. */
  open?: boolean;
  /** A Ladder night with its quads seated: its season is fixed, as the database has it. */
  seated?: boolean;
}) {
  const club = useClub();
  const navigate = useNavigate();
  const [draft, setDraft] = useState(initial);
  const [problems, setProblems] = useState<Partial<Record<keyof NightDraft, NightProblem>>>({});
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const failure = useShownFailure(failed);
  const change = (part: Partial<NightDraft>) => {
    setDraft((before) => ({ ...before, ...part }));
    // A check-in that closes before it opens is put right from either time.
    const changed = Object.keys(part);
    if ("checkinOpens" in part && problems.checkinCloses === "checkin-order") changed.push("checkinCloses");
    // A night outside its season is put right from either the season or the date.
    if ("date" in part && problems.seasonId === "season-dates") changed.push("seasonId");
    setProblems((before) => withoutProblems(before, changed));
  };
  const severalLeagues = leagues.length > 1;
  // Check-in that closes earlier on the clock than it opens closes the next morning.
  const nextMorning = checkinClosesNextDay(draft.checkinOpens, draft.checkinCloses);
  const problem = (field: TextField) => {
    const kind = problems[field];
    if (!kind) return null;
    if (kind === "no-such-time") return noSuchTimeLine(field === "checkinCloses" && nextMorning ? nextDay(draft.date) : draft.date, draft[field] ?? "");
    const season = seasons.find((candidate) => candidate.id === draft.seasonId);
    if (kind === "season-dates" && season) return seasonDatesLine(season);
    return NIGHT_PROBLEMS[kind];
  };
  // Ratings are worked out in the order nights started, so a night's date and times are fixed once
  // its first round is paired.
  // A night's sections are fixed with round 1 too: everyone was placed by it.
  const fixed = roundsPaired > 0 ? new Set<keyof NightDraft>(["date", "start", "checkinOpens", "checkinCloses", "splitRating"]) : new Set();
  const input = (field: TextField, type: string, extra: Record<string, string> = {}) => (
    <input
      id={`night-${field}`}
      type={type}
      disabled={fixed.has(field)}
      value={draft[field] ?? ""}
      onChange={(event) => change({ [field]: event.target.value })}
      aria-invalid={Boolean(problems[field])}
      aria-describedby={problems[field] ? `night-${field}-problem` : undefined}
      {...extra}
    />
  );
  const minutes = Number(draft.minutes);
  const increment = Number(draft.increment);
  const note = Number.isFinite(minutes) && Number.isFinite(increment) && draft.minutes !== "" ? timeControlNote(minutes, increment || 0) : null;
  // An odd number of spaces leaves a bye on a full night: said, never insisted on.
  const evenNote = spacesNote(draft.spaces);
  // The grace is asked only of a night with a limit.
  const limited = draft.spaces.trim() !== "";
  const casual = draft.format === "casual";
  const rooms = organize.roomTap !== undefined;
  // A night in a Ladder season is a Ladder night: quads, and no rounds to plan.
  const ladder = !casual && isLadderSeason(draft.seasonId, seasons);
  const duration = casual ? CASUAL_NOTE : ladder ? LADDER_NOTE : nightDurationNote(draft, { open });

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const checked = checkNight(draft, roundsPaired, { today, savedDate: id ? initial.date : null, seasons });
    if (!checked.ok) {
      setProblems(checked.problems);
      showFirstProblem(event.currentTarget, "night", checked.problems);
      return;
    }
    setProblems({});
    setBusy(true);
    setFailed(null);
    try {
      const saved = id ?? (await organize.createNight(checked.fields));
      if (id) await organize.updateNight(id, checked.fields);
      await navigate(`/organize/nights/${saved}`);
    } catch (error) {
      console.error("Could not save the meetup", error);
      // An admin may have taken the organizer's role away meanwhile: then that is what is said.
      const taken = await roleTakenAway(organize, error);
      setFailed(taken ? NOT_ORGANIZER : error instanceof StaleError ? NIGHT_MOVED_ON : (refusedInWords(error) ?? SAVE_FAILED));
      setBusy(false);
    }
  }

  // The night form on about one screen: the name, then the place and the
  // season side by side, then "When" two across, then "Games" three across, and Save at the foot of
  // the screen.
  return (
    <form className="night-form" onSubmit={(event) => void save(event)} noValidate>
      <Field id="night-name" label="Name" problem={problem("name")}>
        {input("name", "text", { maxLength: "80", autoComplete: "off" })}
      </Field>
      {/* Where it is: the venue's name, and its street, which opens the place in Google Maps for players. */}
      <Field id="night-location" label="Venue" problem={null}>
        {input("location", "text", { maxLength: "120", autoComplete: "off" })}
      </Field>
      <Field id="night-address" label="Address" problem={null}>
        {input("address", "text", { maxLength: "200", autoComplete: "street-address" })}
      </Field>
      {mapsUrl(draft.location, draft.address) ? (
        <p className="small">
          <a href={mapsUrl(draft.location, draft.address)!} target="_blank" rel="noopener noreferrer">
            Check on Google Maps
          </a>{" "}
          <span className="muted">that it finds the right place. Players tap the venue to open it there.</span>
        </p>
      ) : (
        <p className="small muted">With an address, players can tap the venue to open it in Google Maps.</p>
      )}
      {/* Swiss or casual, side by side. A night's kind is fixed once a round is paired. */}
      <fieldset className="field-group night-kind">
        <legend>Kind of meetup</legend>
        <div className="choices" role="radiogroup" aria-label="Kind of meetup">
          {(["swiss", "casual"] as const).map((format) => (
            <label key={format} className="choice">
              <input
                type="radio"
                name="night-format"
                value={format}
                checked={draft.format === format}
                disabled={roundsPaired > 0}
                onChange={() => change({ format })}
              />{" "}
              {format === "casual" ? "Social" : ladder ? "The Ladder" : "Swiss"}
            </label>
          ))}
        </div>
        <p className="small muted">
          {casual
            ? "Everyone checked in gets a board at the start, by club rating, and whoever checks in later is paired with the next arrival. Then play whoever's free. No results, no ratings, no season."
            : ladder
              ? "Its season is played as the Ladder: quads seated from the ladder, three games each, winners up and last places down."
              : "Rounds paired from the results, a table, and ratings."}
        </p>
      </fieldset>
      {!casual && (
        <Field id="night-seasonId" label="Season" problem={problem("seasonId")}>
          <select
            id="night-seasonId"
            value={draft.seasonId}
            onChange={(event) => {
              // A night in a season is in its league: the league field, if it comes back, starts there.
              const seasonId = event.target.value;
              const league = seasons.find((season) => season.id === seasonId)?.leagueId;
              change({ seasonId, ...(league ? { leagueId: league } : {}) });
            }}
            disabled={seated}
            aria-invalid={Boolean(problems.seasonId)}
            aria-describedby={problems.seasonId ? "night-seasonId-problem" : seated ? "night-seasonId-seated" : undefined}
          >
            <option value="">No season</option>
            {seasons.map((season) => (
              <option key={season.id} value={season.id}>
                {severalLeagues ? `${season.name} (${leagueName(leagues, season.leagueId) ?? "no league"})` : season.name}
              </option>
            ))}
          </select>
          {seated && (
            <p className="small muted" id="night-seasonId-seated">
              {SEATED_SEASON}
            </p>
          )}
        </Field>
      )}
      {/* A night in no season, a casual one too, still belongs to a league. */}
      {severalLeagues && (casual || draft.seasonId === "") && (
        <Field id="night-leagueId" label="League" problem={null}>
          <select id="night-leagueId" value={draft.leagueId} onChange={(event) => change({ leagueId: event.target.value })}>
            {leagues.map((league) => (
              <option key={league.id} value={league.id}>
                {league.name}
              </option>
            ))}
            {initial.leagueId === "" && <option value="">No league</option>}
          </select>
        </Field>
      )}
      {!casual && draft.seasonId === "" && (
        <p className="notice" role="note" aria-label="No season">
          {seasons.length === 0 ? "There's no season yet. " : ""}A meetup in no season is played and rated, but its points count toward no
          season table, and a closed meetup can&apos;t be moved into a season. <Link to="/organize/seasons/new">Make a season</Link>
          {seasons.length === 0 ? " first, then come back." : ", or pick one above."}
        </p>
      )}
      {/* Two across, not three: it leaves room for "4:00 PM" at 320px. */}
      <fieldset className="field-group">
        <legend>When</legend>
        <FieldRow
          fields={[
            { id: "night-date", label: "Date", problem: problem("date"), input: input("date", "date") },
            { id: "night-start", label: "Starts", problem: problem("start"), input: input("start", "time") },
          ]}
        />
        <FieldRow
          fields={[
            { id: "night-checkinOpens", label: "Check-in opens", problem: problem("checkinOpens"), input: input("checkinOpens", "time") },
            {
              id: "night-checkinCloses",
              label: (
                <>
                  <span className="visually-hidden">Check-in</span> closes
                </>
              ),
              problem: problem("checkinCloses"),
              input: input("checkinCloses", "time"),
            },
          ]}
        />
        {/* A late night's check-in can run past midnight: said, so it is never a surprise. */}
        {nextMorning && !problems.checkinCloses && (
          <p className="small" role="note">
            Check-in closes the next morning, at {clockTime(clubTimeToIso(nextDay(draft.date), draft.checkinCloses))}.
          </p>
        )}
      </fieldset>
      <fieldset className="field-group">
        <legend>Time control</legend>
        {/* A casual night asks for no time control: players pick their own speed. */}
        {!casual && (
          <FieldRow
            fields={[
              ...(ladder
                ? []
                : [{ id: "night-rounds", label: "Rounds", problem: problem("rounds"), input: input("rounds", "text", { inputMode: "numeric", maxLength: "1" }) }]),
              { id: "night-minutes", label: "Minutes", problem: problem("minutes"), input: input("minutes", "text", { inputMode: "numeric", maxLength: "3" }) },
              {
                id: "night-increment",
                label: (
                  <>
                    + sec<span className="visually-hidden">, added a move</span>
                  </>
                ),
                problem: problem("increment"),
                input: input("increment", "text", { inputMode: "numeric", maxLength: "3" }),
              },
            ]}
          />
        )}
        {/* How long the night will run, live as the fields change. */}
        {duration && (
          <p className="small muted" aria-live="polite">
            {duration}
          </p>
        )}
        {!casual && note && (
          <p className="notice" role="note">
            {note}
          </p>
        )}
        {/* The next round pairs itself as soon as the last result is in, unless turned off. */}
        {!casual && !ladder && (
          <label className="check-line">
            <input type="checkbox" checked={draft.autoRounds} onChange={(event) => change({ autoRounds: event.target.checked })} /> Start the next round
            by itself
          </label>
        )}
        {!casual && !ladder && (
          <p className="small muted">
            {draft.autoRounds
              ? "As soon as a round's last result is in, the next one is paired. You can hold it and pair it yourself."
              : "You pair each round yourself."}
          </p>
        )}
        {/* Accelerated pairings, a Swiss night's: off unless ticked, fixed once round 1 is paired. */}
        {!casual && !ladder && (
          <label className="check-line">
            <input
              type="checkbox"
              checked={draft.accelerated}
              disabled={roundsPaired > 0}
              aria-describedby="night-accelerated-hint"
              onChange={(event) => change({ accelerated: event.target.checked })}
            />{" "}
            Accelerated pairings for a big room
          </label>
        )}
        {!casual && !ladder && (
          <p className="small muted" id="night-accelerated-hint">
            {acceleratedHint(roundsPaired)}
          </p>
        )}
      </fieldset>
      {/* Rating sections, a Swiss night's: one, or two split at a club rating, fixed once round 1 is paired. */}
      {!casual && !ladder && (
        <fieldset className="field-group night-sections">
          <legend>Sections</legend>
          <div className="choices" role="radiogroup" aria-label="Sections">
            {(["one", "two"] as const).map((sections) => (
              <label key={sections} className="choice">
                <input
                  type="radio"
                  name="night-sections"
                  value={sections}
                  checked={(draft.sections ?? "one") === sections}
                  disabled={roundsPaired > 0}
                  onChange={() => change({ sections, ...(draft.splitRating === undefined ? { splitRating: String(DEFAULT_SPLIT_RATING) } : {}) })}
                />{" "}
                {sections === "one" ? "One section" : "Two, split at a club rating"}
              </label>
            ))}
          </div>
          {draft.sections === "two" && (
            <Field id="night-splitRating" label="Split at" problem={problem("splitRating")}>
              {input("splitRating", "text", { inputMode: "numeric", maxLength: "4", autoComplete: "off" })}
            </Field>
          )}
          <p className="small muted" aria-live="polite">
            {sectionsHint(draft, roundsPaired)}
          </p>
        </fieldset>
      )}
      {/* A social meetup's board count: with one, the app keeps finding games all evening. Asked
          only where the club runs the meetup rooms that hold the line. */}
      {casual && rooms && (
        <Field id="night-boards" label="Boards in the room" problem={problem("boards")}>
          {input("boards", "text", {
            inputMode: "numeric",
            maxLength: "2",
            autoComplete: "off",
            "aria-describedby": problems.boards ? "night-boards-problem night-boards-hint" : "night-boards-hint",
          })}
        </Field>
      )}
      {casual && rooms && (
        <p className="small muted" id="night-boards-hint">
          With a number, the app keeps finding games after the first one. Blank, everyone is paired once at the start.
        </p>
      )}
      {/* How many the venue has room for: blank for no limit. Lowering it bumps nobody. */}
      <Field id="night-spaces" label="Spaces" problem={problem("spaces")}>
        {input("spaces", "text", { inputMode: "numeric", maxLength: "3", autoComplete: "off" })}
      </Field>
      <p className="small muted">How many can come. Blank for no limit. When it is full, players can join a waitlist.</p>
      {/* A suggestion, not a warning: no red edge (rule 2). */}
      {evenNote && (
        <p className="small" role="note">
          {evenNote}
        </p>
      )}
      {/* How long a night with a limit holds a space for someone who is not checked in. */}
      {limited && (
        <Field id="night-spacesGrace" label="Hold spaces after the start" problem={problem("spacesGrace")}>
          {input("spacesGrace", "text", {
            inputMode: "numeric",
            maxLength: "2",
            autoComplete: "off",
            // The label names no unit: the hint under it does, so it is read with the field.
            "aria-describedby": problems.spacesGrace ? "night-spacesGrace-problem night-spacesGrace-hint" : "night-spacesGrace-hint",
          })}
        </Field>
      )}
      {limited && (
        <p className="small muted" id="night-spacesGrace-hint">
          {SPACES_GRACE_HINT}
        </p>
      )}
      <p className="small muted">
        {roundsPaired > 0
          ? "The date and times are fixed once round 1 is paired: ratings are worked out in the order meetups started."
          : `Times are the club's, in ${club.timeZoneName}. A new meetup is a draft until you open it.`}
      </p>
      {/* Kept in view at the foot of the screen, however far down the form is scrolled. */}
      <div className="form-foot">
        {failed && (
          <p className="problem" role="alert" tabIndex={-1} ref={failure}>
            {failed}
          </p>
        )}
        <button type="submit" className="button button-primary" disabled={busy}>
          {busy ? "Saving" : id ? "Save" : "Save as draft"}
        </button>
      </div>
    </form>
  );
}

/** A new night, or an existing one's changes. */
function NightFormPage({ organize, events, leagues = null, id, now = realNow }: Props & { id: string | null }) {
  const person = usePerson();
  const load = useMemo(
    () =>
      organize && events
        ? async () => {
            const [night, seasons, nights, leagueList, runs] = await Promise.all([
              id ? organize.loadNight(id) : Promise.resolve(null),
              events.loadSeasons(),
              // A new night starts in the last night's room. A list that fails to load leaves the boxes empty.
              id ? Promise.resolve([]) : organize.loadNights().catch(() => []),
              leagues ? leagues.loadLeagues() : Promise.resolve([]),
              whatIRun(leagues, person),
            ]);
            // An open night's rounds: once one is paired, its date and times are fixed.
            const details = night?.status === "open" ? await events.loadNight(night.id) : null;
            return {
              night,
              // The form offers only the seasons and leagues the viewer runs.
              seasons: seasons.filter((season) => runsLeague(runs, season.leagueId)),
              leagues: leaguesIRun(leagueList, runs),
              runs,
              roundsPaired: details?.rounds.length ?? 0,
              // A Ladder night's quads, once seated, fix its season.
              seated: (details?.quads?.length ?? 0) > 0,
              place: lastPlace(nights),
            };
          }
        : null,
    [organize, events, leagues, id, person],
  );
  const loaded = useLoaded(load, "the meetup");
  if (!organize || !events) return null;
  const heading = id ? "Change the meetup" : "New meetup";
  // "Cancel" goes back where the form was opened from: the night being changed, or the list.
  const top = <FormTop heading={heading} back={id ? `/organize/nights/${id}` : "/organize"} backTo={id ? "the meetup" : "Organize"} />;
  if (loaded.name !== "ready") {
    return (
      <section className="panel">
        {top}
        <Waiting loaded={loaded} what={id ? "the meetup" : "the seasons"} />
      </section>
    );
  }
  const { night, seasons, roundsPaired } = loaded.value;
  if (id && !night) {
    return (
      <section className="panel">
        <h1>No such meetup</h1>
        <p className="muted">
          <Link to="/organize">Back to the meetups</Link>
        </p>
      </section>
    );
  }
  // A night of a league they don't run, or nothing to make one in.
  if (night ? !runsLeague(loaded.value.runs, night.leagueId) : !runsAnything(loaded.value.runs)) {
    return (
      <section className="panel">
        <h1>{night ? night.name : heading}</h1>
        <p className="muted">{night ? NOT_LISTED : RUNS_NO_LEAGUE}</p>
        <p className="muted">
          <Link to="/organize">Back to the meetups</Link>
        </p>
      </section>
    );
  }
  if (night && (night.status === "closed" || night.status === "cancelled")) {
    return (
      <section className="panel">
        <h1>{night.name}</h1>
        <p className="muted">
          {night.status === "closed"
            ? "A closed meetup can't be changed: its table and the season's points are written. A result can still be corrected from its page."
            : "A cancelled meetup can't be changed. Reopen it from its page first."}
        </p>
        <p className="muted">
          <Link to={`/organize/nights/${night.id}`}>Back to the meetup</Link>
        </p>
      </section>
    );
  }
  // A new night starts in the season that holds today, or in none: never in a season that has
  // ended, which a night of today's would fall outside.
  const today = clubDate(now());
  // A new night's league is its season's, or the club's first.
  const startSeason = seasonOn(seasons, today);
  const leagueList = loaded.value.leagues;
  const initial = night
    ? draftOfNight(night)
    : { ...newNightDraft(now(), startSeason?.id ?? null, startSeason?.leagueId ?? leagueList[0]?.id ?? null), ...loaded.value.place };
  return (
    <section className="panel">
      {top}
      <NightFields
        key={id ?? "new"}
        organize={organize}
        id={id}
        initial={initial}
        seasons={seasons}
        leagues={leagueList}
        today={today}
        roundsPaired={roundsPaired}
        open={night?.status === "open"}
        seated={loaded.value.seated}
      />
    </section>
  );
}

/**
 * Use inside RequireRole(canOrganize). The night in the address, or a new one. Keyed by it, so going
 * straight from one night's form to another's starts afresh.
 */
export function NightFormRoute({ organize, events, leagues = null, now }: Props) {
  const { id = null } = useParams();
  return <NightFormPage key={id ?? "new"} organize={organize} events={events} leagues={leagues} id={id} {...(now ? { now } : {})} />;
}
