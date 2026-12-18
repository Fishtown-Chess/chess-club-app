// The league form: a new league, which only an admin makes, or an existing one's
// name, place, description and who runs it, which its own organizers and the admins change. An
// organizer listed runs the league's seasons and nights, and players see the list to know who to ask.
import { useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import {
  checkLeague,
  draftOfLeague,
  LEAGUE_DESCRIPTION_MAX,
  LEAGUE_NAME_MAX,
  LEAGUE_PLACE_MAX,
  leaguePath,
  type League,
  type LeagueDraft,
  type LeagueOrganizer,
  type LeagueProblem,
  type LeagueStore,
  NOT_LISTED,
  runsLeague,
  whatIRun,
} from "../../leagues/leagues";
import { usePerson } from "../../leagues/useWhatIRun";
import { NOT_ORGANIZER, refusedInWords, roleTakenAway, type OrganizerStore } from "../../organize/organize";
import { useLoaded } from "../../lib/useLoaded";
import { Waiting } from "../../lib/Waiting";
import { SAVE_FAILED, showFirstProblem, useShownFailure, withoutProblems } from "./form-parts";
import { Field, FormTop } from "./FormParts";

// Copy follows design/design-system/README.md: plain words, say what happens, no exclamation marks.
const LEAGUE_PROBLEMS: Record<LeagueProblem, string> = {
  "name-length": `A name needs 1 to ${LEAGUE_NAME_MAX} characters.`,
  "name-taken": "There's already a league by that name. Give this one a name of its own.",
  "place-length": `Keep the place to ${LEAGUE_PLACE_MAX} characters.`,
  "description-length": `Keep this to ${LEAGUE_DESCRIPTION_MAX} characters.`,
};

/** The league form, once what it starts from has loaded. */
function LeagueFields({
  leagues,
  organize,
  league,
  initial,
  others,
  staff,
}: {
  leagues: LeagueStore;
  organize: OrganizerStore;
  /** The league being changed; null for a new one. */
  league: League | null;
  initial: LeagueDraft;
  /** Every league, whose names this one can't take. */
  others: readonly League[];
  /** Who can be listed as running it: the organizers and admins. */
  staff: readonly LeagueOrganizer[];
}) {
  const navigate = useNavigate();
  const [draft, setDraft] = useState(initial);
  const [problems, setProblems] = useState<Partial<Record<keyof LeagueDraft, LeagueProblem>>>({});
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const failure = useShownFailure(failed);
  const problem = (field: keyof LeagueDraft) => {
    const kind = problems[field];
    return kind ? LEAGUE_PROBLEMS[kind] : null;
  };
  const change = (field: "name" | "place" | "description", value: string) => {
    setDraft((before) => ({ ...before, [field]: value }));
    setProblems((before) => withoutProblems(before, [field]));
  };
  const described = (field: keyof LeagueDraft, hint?: string) => (problems[field] ? `league-${field}-problem` : hint);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const checked = checkLeague(draft, { id: league?.id ?? null, leagues: others });
    if (!checked.ok) {
      setProblems(checked.problems);
      showFirstProblem(event.currentTarget, "league", checked.problems);
      return;
    }
    setProblems({});
    setBusy(true);
    setFailed(null);
    try {
      let slug = league?.slug;
      if (league) await leagues.updateLeague(league.id, checked.fields);
      else slug = (await leagues.createLeague(checked.fields)).slug;
      await navigate(leaguePath(slug!));
    } catch (error) {
      console.error("Could not save the league", error);
      setFailed((await roleTakenAway(organize, error)) ? NOT_ORGANIZER : (refusedInWords(error) ?? SAVE_FAILED));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(event) => void save(event)} noValidate>
      <Field id="league-name" label="Name" problem={problem("name")}>
        <input
          id="league-name"
          type="text"
          value={draft.name}
          maxLength={LEAGUE_NAME_MAX}
          autoComplete="off"
          onChange={(event) => change("name", event.target.value)}
          aria-invalid={Boolean(problems.name)}
          aria-describedby={described("name")}
        />
      </Field>
      <Field id="league-place" label="Where it plays" problem={problem("place")}>
        <input
          id="league-place"
          type="text"
          value={draft.place}
          maxLength={LEAGUE_PLACE_MAX}
          autoComplete="off"
          onChange={(event) => change("place", event.target.value)}
          aria-invalid={Boolean(problems.place)}
          aria-describedby={described("place")}
        />
      </Field>
      <Field id="league-description" label="About it" problem={problem("description")}>
        <textarea
          id="league-description"
          rows={4}
          value={draft.description}
          maxLength={LEAGUE_DESCRIPTION_MAX}
          onChange={(event) => change("description", event.target.value)}
          aria-invalid={Boolean(problems.description)}
          aria-describedby={described("description", "league-description-hint")}
        />
      </Field>
      <p className="small muted" id="league-description-hint">
        A few sentences for the league&apos;s page: who it is for, and when it plays. Both are optional.
      </p>
      <fieldset className="format-choice">
        <legend>Who runs it</legend>
        {staff.length === 0 ? (
          <p className="small muted">Nobody is an organizer yet.</p>
        ) : (
          staff.map((person) => (
            <label key={person.userId}>
              <input
                type="checkbox"
                checked={draft.organizers.includes(person.userId)}
                onChange={(event) => {
                  const on = event.target.checked;
                  setDraft((before) => ({
                    ...before,
                    organizers: on ? [...before.organizers, person.userId] : before.organizers.filter((id) => id !== person.userId),
                  }));
                }}
              />{" "}
              {person.displayName}
            </label>
          ))
        )}
        <p className="small muted">The organizers ticked run its seasons and meetups; admins run every league. Shown on the league&apos;s page, so players know who to ask.</p>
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

interface Props {
  /** Null only in a build with no backend, where nobody can be signed in. */
  leagues: LeagueStore | null;
  organize: OrganizerStore | null;
}

/** Use inside RequireRole(canOrganize). A new league, or an existing one by its slug. */
export function LeagueFormRoute({ leagues, organize }: Props) {
  const { slug = null } = useParams();
  const person = usePerson();
  const load = useMemo(
    () =>
      leagues
        ? async () => {
            const [all, staff, details, runs] = await Promise.all([
              leagues.loadLeagues(),
              leagues.loadStaff(),
              slug ? leagues.loadLeague(slug) : Promise.resolve(null),
              whatIRun(leagues, person),
            ]);
            return { all, staff, details, runs };
          }
        : null,
    [leagues, slug, person],
  );
  const loaded = useLoaded(load, "the league");
  if (!leagues || !organize) return null;
  const heading = slug ? "Change the league" : "New league";
  const top = <FormTop heading={heading} back={slug ? leaguePath(slug) : "/organize"} backTo={slug ? "the league" : "Organize"} />;
  if (loaded.name !== "ready") {
    return (
      <section className="panel">
        {top}
        <Waiting loaded={loaded} what="the league" />
      </section>
    );
  }
  const { all, staff, details, runs } = loaded.value;
  if (slug && !details) {
    return (
      <section className="panel">
        <h1>No such league</h1>
        <p className="muted">
          <Link to="/organize">Back to Organize</Link>
        </p>
      </section>
    );
  }
  // Only an admin makes a league, and only its organizers and the admins change one.
  if (details ? !runsLeague(runs, details.league.id) : !runs.admin) {
    return (
      <section className="panel">
        <h1>{details ? details.league.name : heading}</h1>
        <p className="muted">{details ? NOT_LISTED : "Only an admin makes a new league. Ask one, and they can list you as running it."}</p>
        <p className="muted">
          <Link to={details ? leaguePath(details.league.slug) : "/organize"}>{details ? "Back to the league" : "Back to Organize"}</Link>
        </p>
      </section>
    );
  }
  return (
    <section className="panel">
      {top}
      <LeagueFields
        key={slug ?? "new"}
        leagues={leagues}
        organize={organize}
        league={details?.league ?? null}
        initial={draftOfLeague(details)}
        others={all}
        staff={staff}
      />
    </section>
  );
}
