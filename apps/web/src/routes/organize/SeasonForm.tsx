// The season form: a new season, or an existing one's name, league and dates.
import { useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { dayLabel } from "../../events/events";
import type { Season } from "../../events/season";
import { leaguesIRun, NOT_LISTED, RUNS_NO_LEAGUE, runsAnything, runsLeague, whatIRun, type League } from "../../leagues/leagues";
import { usePerson } from "../../leagues/useWhatIRun";
import {
  NOT_ORGANIZER,
  refusedInWords,
  roleTakenAway,
  checkSeason,
  EVENT_NAME_MAX,
  type OrganizerNight,
  type OrganizerStore,
  type SeasonDraft,
  type SeasonProblem,
} from "../../organize/organize";
import { useLoaded } from "../../lib/useLoaded";
import { Waiting } from "../../lib/Waiting";
import { SAVE_FAILED, showFirstProblem, useShownFailure, withoutProblems } from "./form-parts";
import { Field, FormTop } from "./FormParts";
import type { OrganizeProps as Props } from "./Organize";

const realNow = () => new Date();

const SEASON_PROBLEMS: Record<SeasonProblem, string> = {
  "name-length": `A name needs 1 to ${EVENT_NAME_MAX} characters.`,
  "name-taken": "There's already a season by that name. Give this one a name of its own.",
  league: "Pick the league this season is in.",
  date: "Pick a date.",
  "date-order": "The last day can't be before the first.",
  // Said with the night: the line in SeasonFields.
  "night-outside": "A meetup of this season is outside these days. Keep the days around it, or move it to another season first.",
};

/** The season form, once what it starts from has loaded. */
function SeasonFields({
  organize,
  id,
  initial,
  seasons,
  nights,
  leagues,
  now,
}: {
  organize: OrganizerStore;
  id: string | null;
  initial: SeasonDraft;
  /** The leagues to pick from: already filled in, so one league asks nothing. */
  leagues: readonly League[];
  /** The other seasons, whose names this one can't take. */
  seasons: readonly Season[];
  /** The nights, which a season's new days must still hold. */
  nights: readonly OrganizerNight[];
  now: () => Date;
}) {
  const navigate = useNavigate();
  const [draft, setDraft] = useState(initial);
  const [problems, setProblems] = useState<Partial<Record<keyof SeasonDraft, SeasonProblem>>>({});
  /** The night the new days would leave out, which the problem names. */
  const [leftOut, setLeftOut] = useState<Pick<OrganizerNight, "name" | "startsAt"> | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const failure = useShownFailure(failed);
  /** A season with a night in it keeps its format: the night was made as one or the other. */
  const hasNights = id !== null && nights.some((night) => night.seasonId === id);
  const problem = (field: keyof SeasonDraft) => {
    const kind = problems[field];
    if (!kind) return null;
    if (kind === "night-outside" && leftOut) {
      return `${leftOut.name}, on ${dayLabel(leftOut.startsAt, now())}, is in this season. Keep the days around it, or move the meetup to another season first.`;
    }
    return SEASON_PROBLEMS[kind];
  };
  const input = (field: keyof SeasonDraft, type: string) => (
    <input
      id={`season-${field}`}
      type={type}
      value={draft[field]}
      onChange={(event) => {
        setDraft((before) => ({ ...before, [field]: event.target.value }));
        // A night left out is put right from either day.
        const days = field === "startsOn" || field === "endsOn" ? (["startsOn", "endsOn"] as const).filter((day) => problems[day] === "night-outside") : [];
        setProblems((before) => withoutProblems(before, [field, ...days]));
      }}
      aria-invalid={Boolean(problems[field])}
      aria-describedby={problems[field] ? `season-${field}-problem` : undefined}
      {...(type === "text" ? { maxLength: 80, autoComplete: "off" } : {})}
    />
  );

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const checked = checkSeason(draft, { id, seasons, nights, leagues });
    if (!checked.ok) {
      setProblems(checked.problems);
      setLeftOut(checked.leftOut ?? null);
      showFirstProblem(event.currentTarget, "season", checked.problems);
      return;
    }
    setProblems({});
    setBusy(true);
    setFailed(null);
    try {
      if (id) await organize.updateSeason(id, checked.fields);
      else await organize.createSeason(checked.fields);
      await navigate("/organize");
    } catch (error) {
      console.error("Could not save the season", error);
      setFailed((await roleTakenAway(organize, error)) ? NOT_ORGANIZER : (refusedInWords(error) ?? SAVE_FAILED));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(event) => void save(event)} noValidate>
      <Field id="season-name" label="Name" problem={problem("name")}>
        {input("name", "text")}
      </Field>
      {leagues.length > 0 && (
        <Field id="season-leagueId" label="League" problem={problem("leagueId")}>
          <select
            id="season-leagueId"
            value={draft.leagueId}
            onChange={(event) => {
              const leagueId = event.target.value;
              setDraft((before) => ({ ...before, leagueId }));
              // A name taken in one league may be free in another.
              setProblems((before) => withoutProblems(before, ["leagueId", "name"]));
            }}
            aria-invalid={Boolean(problems.leagueId)}
            aria-describedby={problems.leagueId ? "season-leagueId-problem" : undefined}
          >
            {leagues.map((league) => (
              <option key={league.id} value={league.id}>
                {league.name}
              </option>
            ))}
          </select>
        </Field>
      )}
      <Field id="season-startsOn" label="First day" problem={problem("startsOn")}>
        {input("startsOn", "date")}
      </Field>
      <Field id="season-endsOn" label="Last day" problem={problem("endsOn")}>
        {input("endsOn", "date")}
      </Field>
      {/* Swiss or the Ladder. The season's nights follow it, so once one is
          made the format stays: a night can't change format under its players, and the database holds
          that too. */}
      <fieldset className="format-choice" aria-describedby="season-format-note">
        <legend>Format</legend>
        {(["swiss", "ladder"] as const).map((format) => (
          <label key={format}>
            <input
              type="radio"
              name="season-format"
              value={format}
              checked={(draft.format ?? "swiss") === format}
              disabled={hasNights}
              onChange={() => setDraft((before) => ({ ...before, format }))}
            />{" "}
            {format === "swiss" ? "Swiss" : "The Ladder"}
          </label>
        ))}
        <p className="small muted" id="season-format-note">
          {hasNights
            ? "This season has meetups, so its format stays as it is."
            : (draft.format ?? "swiss") === "ladder"
              ? "Quads of four by the ladder, three games each. Winners move up a quad and last places down, week to week."
              : "Every meetup is its own Swiss: rounds paired from the results, fresh each week."}
        </p>
      </fieldset>
      <button type="submit" className="button button-primary" disabled={busy}>
        {busy ? "Saving" : "Save"}
      </button>
      {failed && (
        <p className="problem" role="alert" tabIndex={-1} ref={failure}>
          {failed}
        </p>
      )}
    </form>
  );
}

/** Use inside RequireRole(canOrganize). A new season, or an existing one's name and dates. */
export function SeasonFormRoute({ organize, events, leagues = null, now = realNow }: Props) {
  const { id = null } = useParams();
  // A new season from a league's page starts in that league.
  const [params] = useSearchParams();
  const askedLeague = params.get("league");
  const person = usePerson();
  // The nights too: a season's new days must still hold every night in it.
  const load = useMemo(
    () =>
      organize && events
        ? async () => {
            const [seasons, nights, leagueList, runs] = await Promise.all([
              events.loadSeasons(),
              organize.loadNights(),
              leagues ? leagues.loadLeagues() : Promise.resolve([]),
              whatIRun(leagues, person),
            ]);
            // The form offers only the leagues the viewer runs; every season stays,
            // for the names already taken.
            return { seasons, nights, leagues: leaguesIRun(leagueList, runs), runs };
          }
        : null,
    [organize, events, leagues, person],
  );
  const loaded = useLoaded(load, "the seasons");
  if (!organize || !events) return null;
  const heading = id ? "Change the season" : "New season";
  // The same top as the night form's: "Cancel" back to Organize, the heading small.
  const top = <FormTop heading={heading} back="/organize" backTo="Organize" />;
  if (loaded.name !== "ready") {
    return (
      <section className="panel">
        {top}
        <Waiting loaded={loaded} what={id ? "the season" : "the seasons"} />
      </section>
    );
  }
  const season = id ? (loaded.value.seasons.find((candidate) => candidate.id === id) ?? null) : null;
  if (id && !season) {
    return (
      <section className="panel">
        <h1>No such season</h1>
        <p className="muted">
          <Link to="/organize">Back to the seasons</Link>
        </p>
      </section>
    );
  }
  // A season of a league they don't run, or no league to make one in.
  if (season ? !runsLeague(loaded.value.runs, season.leagueId) : !runsAnything(loaded.value.runs)) {
    return (
      <section className="panel">
        <h1>{season ? season.name : heading}</h1>
        <p className="muted">{season ? NOT_LISTED : RUNS_NO_LEAGUE}</p>
        <p className="muted">
          <Link to="/organize">Back to the seasons</Link>
        </p>
      </section>
    );
  }
  const leagueList = loaded.value.leagues;
  // A new season starts in the league asked for, or the club's first: one league asks nothing.
  const startLeague = leagueList.find((league) => league.slug === askedLeague) ?? leagueList[0];
  const initial: SeasonDraft = season
    ? { name: season.name, leagueId: season.leagueId, startsOn: season.startsOn, endsOn: season.endsOn, format: season.format ?? "swiss" }
    : { name: "", leagueId: startLeague?.id ?? "", startsOn: "", endsOn: "", format: "swiss" };
  return (
    <section className="panel">
      {top}
      <SeasonFields
        key={id ?? "new"}
        organize={organize}
        id={id}
        initial={initial}
        seasons={loaded.value.seasons}
        nights={loaded.value.nights}
        leagues={leagueList}
        now={now}
      />
    </section>
  );
}
