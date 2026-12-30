import { useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent } from "react";
import { Link, useNavigate } from "react-router";
import { DEFAULT_INITIAL_RATING } from "@fscc/rules";
import type { AccountStore } from "../account/account";
import { useAuth } from "../auth/auth";
import type { CalendarStore } from "../calendar/calendar";
import { HEARD_SOURCES, type HeardSource } from "../came-back/heard";
import { FIRST_RUN_PATH, FIRST_RUN_STATE } from "../first-run/first-run";
import { useLoaded, type Loaded } from "../lib/useLoaded";
import { SettingUp } from "../lib/Waiting";
import { Agreement } from "../terms/Agreement";
import { ClubPages } from "../terms/ClubPages";
import { TERMS_VERSION, TermsChangedError } from "../terms/terms";
import type { PlayerCard } from "../profile/card";
import { GAMES_TITLE, GameHistory } from "./GameHistory";
import { YOUR_GAMES_PATH } from "./YourGames";
import { DeleteAccount } from "./DeleteAccount";
import { ClubRating, RecordSection, SeasonsSection } from "./PlayerCard";
import { YourCalendar } from "./YourCalendar";
import {
  RATING_MAX,
  RATING_MIN,
  RATING_SOURCES,
  checkProfile,
  draftFrom,
  formatChange,
  isDefaultName,
  NAME_MAX,
  NAME_MIN,
  NameTakenError,
  needsProfile,
  tonightChange,
  type ClubRatingRecord,
  type ProfileDraft,
  type ProfileProblem,
  type ProfileSave,
  type ProfileStore,
  type RatingSource,
} from "../profile/profile";

// Copy follows design/design-system/README.md: plain words, say what happens, no exclamation marks.
const PROBLEMS: Record<ProfileProblem, string> = {
  "name-length": `A name needs ${NAME_MIN} to ${NAME_MAX} characters.`,
  "name-taken": "Someone else here already goes by that name. Add a last initial, so the pairings can tell you apart.",
  "rating-range": `A rating is a whole number from ${RATING_MIN} to ${RATING_MAX}. Leave it blank if you don't have one.`,
  "source-missing": "Say where that rating is from.",
};
// A first visit is headed with what it asks. Later the page is headed with the player's name.
const HEADINGS = {
  choosing: "What should we call you?",
  checking: "Is this the name you go by?",
} as const;
const INTROS = {
  choosing: "This is the name on the pairings, so use one the people across the board will recognise.",
  checking:
    "It came with your sign-in. This is the name on the pairings, so change it if the people across the board know you by another.",
} as const;
const LOAD_FAILED = "We couldn't fetch your profile. Check your connection and reload.";
const SAVE_FAILED = "That didn't save. Check your connection and try again.";
// The same clock on every render, so what is read with it is not read again on each one.
const realNow = () => new Date();
const TERMS_CHANGED = "The rules and terms changed while this page was open. Reload the page to read them, then save.";

type Step =
  | { name: "loading" }
  | { name: "load-failed" }
  | { name: "form"; busy: boolean; problems: Partial<Record<"name" | "rating" | "source", ProfileProblem>>; note: "saved" | "failed" | "terms-changed" | null };

const idle: Step = { name: "form", busy: false, problems: {}, note: null };

interface Props {
  /** Null only in a build with no Supabase settings, where nobody can be signed in. */
  profiles: ProfileStore | null;
  /** The player's calendar feed. Left out, or null with no backend, for no "Your calendar". */
  calendar?: CalendarStore | null;
  /** "Delete my account". Left out, or null with no backend, for no button. */
  account?: AccountStore | null;
  /** The time, for the tests. */
  now?: () => Date;
}

/**
 * Down the page to the games, past the form, where the profile shows them: on a laptop. The address
 * stays as it is, as with the skip link. On a phone the games are not on the profile,
 * so the link is followed to their own page.
 */
function toGames(event: MouseEvent) {
  const heading = document.getElementById(GAMES_TITLE);
  const section = heading?.closest("section");
  if (!heading || !section || getComputedStyle(section).display === "none") return;
  event.preventDefault();
  heading.scrollIntoView?.({ block: "start" });
  // So the keyboard and a screen reader carry on from the list, not from the link.
  heading.focus({ preventScroll: true });
}

/**
 * The player's club rating, the card under their name, as it leads their player card:
 * the number, "Provisional" while it is, what tonight did to it, how many rated games it
 * rests on or that it is still settling, the line of it night by night, and a link down to
 * their games. Read-only: the database works ratings out, and replays them after a
 * correction, so this always shows the numbers as they stand. The player always sees their own,
 * hidden or not.
 */
function YourRating({ loaded, card, now }: { loaded: Loaded<ClubRatingRecord>; card: Loaded<PlayerCard | null>; now: () => Date }) {
  const link = (
    // The games are their own read, so the way down to them does not wait on the rating.
    <p>
      <Link to={YOUR_GAMES_PATH} onClick={toGames}>
        Your games
      </Link>
    </p>
  );
  if (loaded.name !== "ready") {
    return (
      <section className="your-rating" aria-labelledby="your-rating-title">
        <h2 className="label" id="your-rating-title">
          Club rating
        </h2>
        {loaded.name === "loading" ? (
          <SettingUp what="your rating" />
        ) : (
          <p className="problem" role="alert">
            We couldn&apos;t fetch your rating. Check your connection and reload.
          </p>
        )}
        {link}
      </section>
    );
  }
  const { rating, gamesPlayed, provisional, recent } = loaded.value;
  const tonight = tonightChange(recent, now());
  return (
    <ClubRating
      rating={{ rating, gamesPlayed, provisional }}
      hidden={false}
      // The line waits for the card, which reads every night; nothing is drawn until it has come.
      nights={card.name === "ready" && card.value ? card.value.nights : null}
      name={null}
      now={now()}
      tonight={tonight !== null && <span className="rating-tonight">{formatChange(tonight)} today</span>}
    >
      {link}
    </ClubRating>
  );
}

/**
 * The rest of the player's card under the rating: their record, and their seasons, each a
 * link to its table with their row marked. Nothing until it has arrived, and nothing if it could
 * not be: the rating and the games stand on their own.
 */
function YourCard({ loaded }: { loaded: Loaded<PlayerCard | null> }) {
  if (loaded.name !== "ready" || loaded.value === null) return null;
  return (
    <>
      <RecordSection record={loaded.value.record} hidden={false} />
      <SeasonsSection seasons={loaded.value.seasons} userId={loaded.value.player.userId} />
    </>
  );
}

/**
 * Where the club rating started, said once the outside rating no longer counts: the outside
 * rating and where it is from, or, with none, the start every player without one gets.
 */
function startedFrom(rating: string, source: RatingSource | ""): string {
  if (rating === "") return `Your club rating started at ${DEFAULT_INITIAL_RATING}.`;
  // "Somewhere else" says nothing in brackets, so it is left out.
  const label = source === "other" ? undefined : RATING_SOURCES.find(({ value }) => value === source)?.label;
  return label ? `Your club rating started from ${rating} (${label}).` : `Your club rating started from ${rating}.`;
}

/**
 * The one line of help under the outside rating: what it is for, then "How ratings work",
 * which opens the rest under the line. Most players never need the rest, and the ones who do are
 * wondering why their two numbers differ. On a first visit the line also says the rating can be
 * left out, which the field's short label no longer does. Once the player has a rated game the
 * fields are gone, and the line says where their club rating started instead.
 */
function RatingHelp({ line }: { line: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <p className="small muted rating-help">
        <span id="me-rating-hint">{line}</span>{" "}
        <button type="button" aria-expanded={open} aria-controls="how-ratings-work" onClick={() => setOpen(!open)}>
          How ratings work
        </button>
      </p>
      <HowRatingsWork open={open} />
    </>
  );
}

/** What the line of help leaves out. */
function HowRatingsWork({ open }: { open: boolean }) {
  return (
    <div className="how-ratings-work" id="how-ratings-work" hidden={!open}>
      <p className="small muted">
        Your club rating is the one we pair by. It starts from your outside rating: your rapid rating from Chess.com or
        Lichess, or your USCF rating. No rating? Leave it blank and you start at {DEFAULT_INITIAL_RATING}.
      </p>
      <p className="small muted">
        Your first few meetups will find your level, and a rating that&apos;s been away a while moves a little faster
        when you&apos;re back.
      </p>
      <p className="small muted">
        After your first rated game here your club rating stands on its own, and changing your outside rating won&apos;t
        move it.
      </p>
    </div>
  );
}

/** Use inside RequireSession. The player's club rating, and their own name and outside rating. */
export function Me({ profiles, calendar = null, account = null, now = realNow }: Props) {
  const { state, refresh } = useAuth();
  const navigate = useNavigate();
  const session = state.status === "signed-in" ? state.session : null;
  const userId = session?.user.id ?? null;

  const [step, setStep] = useState<Step>({ name: "loading" });
  const [draft, setDraft] = useState<ProfileDraft>({ name: "", rating: "", source: "", hidden: false });
  // Asked on the first visit only, and optional.
  const [heard, setHeard] = useState<HeardSource | "">("");
  // Decided once, when the profile arrives. A new account is here for the first time and goes home
  // after saving: "choosing" a name if it has none of its own yet, "checking" the one that came
  // with a Google sign-in. A player editing later stays here and is told it saved.
  const [visit, setVisit] = useState<"choosing" | "checking" | "editing">("editing");
  const firstVisit = visit !== "editing";
  // The name the page is headed with: the saved one, not the one being typed.
  const [savedName, setSavedName] = useState("");
  const nameField = useRef<HTMLInputElement>(null);
  const ratingField = useRef<HTMLInputElement>(null);
  const sourceField = useRef<HTMLSelectElement>(null);
  // On a first visit, the tick that agrees to the rules and terms, which the save must carry.
  const [agree, setAgree] = useState({ ticked: false, problem: false });
  const agreeBox = useRef<HTMLInputElement>(null);
  // Save is held disabled while the save goes, and the keyboard dropped to the top of the page.
  // Once it is done it goes to what the save made: "Saved.", or why it didn't.
  const told = useRef<HTMLParagraphElement>(null);
  const saidAfterSave = step.name === "form" ? step.note : null;
  useEffect(() => {
    if (saidAfterSave) told.current?.focus();
  }, [saidAfterSave]);

  // A first visit is for the name; the rating has nothing to show until a game is played. So the
  // rating is read once the profile has arrived and says the player has been here before.
  const showRating = step.name === "form" && !firstVisit;
  const loadRating = useMemo(
    () => (profiles && userId && showRating ? () => profiles.loadRating(userId) : null),
    [profiles, userId, showRating],
  );
  const rating = useLoaded(loadRating, "the rating");
  // The rest of the player's card: the nights for the line, the record and the seasons.
  const loadCard = useMemo(
    () => (profiles?.loadCard && userId && showRating ? () => profiles.loadCard!(userId) : null),
    [profiles, userId, showRating],
  );
  const card = useLoaded(loadCard, "your card");
  // The outside rating only sets where the club rating starts, so it can be changed until the first
  // rated game and is fixed after it, by the same count the rating
  // card shows. Until the rating has arrived it is not offered either way; if the rating cannot be
  // fetched it is, and the database refuses a change that no longer counts.
  const outside: "open" | "fixed" | "waiting" = !showRating
    ? "open"
    : rating.name === "loading"
      ? "waiting"
      : rating.name === "ready" && rating.value.gamesPlayed > 0
        ? "fixed"
        : "open";

  useEffect(() => {
    if (!profiles || !userId) return;
    let live = true;
    profiles.load(userId).then(
      (profile) => {
        if (!live) return;
        setDraft(draftFrom(profile, userId));
        setSavedName(profile.displayName);
        if (isDefaultName(profile.displayName, userId)) setVisit("choosing");
        else setVisit(needsProfile(profile, userId) ? "checking" : "editing");
        setStep(idle);
      },
      (error: unknown) => {
        console.error("Could not load the profile", error);
        if (live) setStep({ name: "load-failed" });
      },
    );
    return () => {
      live = false;
    };
  }, [profiles, userId]);

  if (!session || !profiles) return null;

  if (step.name === "loading") {
    return (
      <SettingUp what="your profile" />
    );
  }

  if (step.name === "load-failed") {
    return (
      <section className="panel">
        <h1>Your profile</h1>
        <p className="problem" role="alert">
          {LOAD_FAILED}
        </p>
        {/* The header has no Sign out, so this is the only way out of an account whose profile will not load. */}
        <SignOut />
      </section>
    );
  }

  const { busy, problems, note } = step;
  const change = (part: Partial<ProfileDraft>) => {
    setDraft((before) => ({ ...before, ...part }));
    if (note) setStep({ ...step, note: null });
  };

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || !profiles || !userId) return;
    // With the fields not on the form, the outside rating is not checked or sent: it stays as it is.
    const withRating = outside === "open";
    const checked = checkProfile(withRating ? draft : { ...draft, rating: "", source: "" });
    if (!checked.ok) {
      setStep({ name: "form", busy: false, problems: checked.problems, note: null });
      const first = checked.problems.name ? nameField : checked.problems.rating ? ratingField : sourceField;
      first.current?.focus();
      return;
    }
    // A first save carries the agreement to the rules and terms, or is not sent; the
    // database refuses one without it too.
    if (firstVisit && !agree.ticked) {
      setStep({ name: "form", busy: false, problems: {}, note: null });
      setAgree({ ticked: false, problem: true });
      agreeBox.current?.focus();
      return;
    }
    setStep({ name: "form", busy: true, problems: {}, note: null });
    const { displayName, ratingHidden, endOfNightCard, calendarEmails } = checked.profile;
    const written: ProfileSave = withRating
      ? checked.profile
      : {
          displayName,
          ratingHidden,
          ...(endOfNightCard === undefined ? {} : { endOfNightCard }),
          ...(calendarEmails === undefined ? {} : { calendarEmails }),
        };
    try {
      await (firstVisit ? profiles.save(userId, written, TERMS_VERSION) : profiles.save(userId, written));
      if (firstVisit && heard !== "" && profiles.saveHeard) {
        // The answer is optional, so a failure to keep it does not hold the player up.
        await profiles.saveHeard(userId, heard).catch((error: unknown) => console.error("Could not keep how they heard", error));
      }
      // The header and the route guards read the name from the session, so catch it up first.
      await refresh();
      if (firstVisit) {
        // On to "how tonight works", which a new account sees once, after this first save.
        await navigate(FIRST_RUN_PATH, { replace: true, state: FIRST_RUN_STATE });
        return;
      }
      setDraft(withRating ? draftFrom(checked.profile, userId) : { ...draft, name: displayName, hidden: ratingHidden });
      setSavedName(displayName);
      setStep({ name: "form", busy: false, problems: {}, note: "saved" });
    } catch (error) {
      if (error instanceof TermsChangedError) {
        setStep({ name: "form", busy: false, problems: {}, note: "terms-changed" });
        return;
      }
      if (error instanceof NameTakenError) {
        setStep({ name: "form", busy: false, problems: { name: "name-taken" }, note: null });
        nameField.current?.focus();
        return;
      }
      console.error("Could not save the profile", error);
      setStep({ name: "form", busy: false, problems: {}, note: "failed" });
    }
  }

  const problem = (field: "name" | "rating" | "source") =>
    problems[field] && (
      <p className="problem" role="alert" id={`me-${field}-problem`}>
        {PROBLEMS[problems[field]]}
      </p>
    );

  // With the rating and the games, the profile is a summary and a list: on a laptop the games take
  // a pane of their own beside the rest, which keeps the form's 400px column.
  // A first visit is only the form, so it stays narrow.
  return (
    <section className={showRating ? "panel profile wide" : "panel"}>
      <h1>{visit === "editing" ? savedName : HEADINGS[visit]}</h1>
      {/* A returning player comes here for their rating more often than to change their name,
          and it leads with the same card everyone else sees of them. */}
      {showRating && <YourRating loaded={rating} card={card} now={now} />}
      {showRating && <YourCard loaded={card} />}
      {visit !== "editing" && <p>{INTROS[visit]}</p>}

      <form onSubmit={(event) => void save(event)} noValidate>
        <label htmlFor="me-name">Name at the board</label>
        <input
          ref={nameField}
          id="me-name"
          name="name"
          type="text"
          autoComplete="name"
          autoCapitalize="words"
          maxLength={NAME_MAX}
          value={draft.name}
          onChange={(event) => change({ name: event.target.value })}
          aria-invalid={Boolean(problems.name)}
          aria-describedby={problems.name ? "me-name-problem" : undefined}
        />
        {problem("name")}

        {/* The rating and where it is from, side by side on one row, each problem under the row.
            Only while it still counts: after the first rated game, one line says where it started. */}
        {outside === "open" && (
          <>
            <div className="field-row outside-rating">
              <div className="field">
                <label htmlFor="me-rating">Outside rating</label>
                <input
                  ref={ratingField}
                  id="me-rating"
                  name="rating"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={4}
                  value={draft.rating}
                  onChange={(event) => change({ rating: event.target.value })}
                  aria-invalid={Boolean(problems.rating)}
                  aria-describedby={problems.rating ? "me-rating-problem me-rating-hint" : "me-rating-hint"}
                />
              </div>
              <div className="field">
                <label htmlFor="me-source">Where it's from</label>
                <select
                  ref={sourceField}
                  id="me-source"
                  name="source"
                  value={draft.source}
                  onChange={(event) => change({ source: event.target.value as RatingSource | "" })}
                  aria-invalid={Boolean(problems.source)}
                  aria-describedby={problems.source ? "me-source-problem" : undefined}
                >
                  <option value="">Pick one</option>
                  {RATING_SOURCES.map(({ value, label }) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {problem("rating")}
            {problem("source")}

            <RatingHelp line={`${firstVisit ? "Optional. " : ""}Only used to start your club rating.`} />
          </>
        )}
        {outside === "fixed" && <RatingHelp line={startedFrom(draft.rating, draft.source)} />}

        {/* Hide my rating. Saved with the rest of the form. */}
        <label className="switch" htmlFor="me-hidden">
          <input
            id="me-hidden"
            name="hidden"
            type="checkbox"
            checked={draft.hidden}
            onChange={(event) => change({ hidden: event.target.checked })}
            aria-describedby="me-hidden-hint"
          />
          Hide my rating from other players
        </label>
        <p className="small muted" id="me-hidden-hint">
          {/* One line. It was three sentences. */}
          You and organizers still see it, and it still decides who you play.
        </p>

        {/* The end-of-night card. Not on a first visit: there has been no night to end yet. */}
        {visit === "editing" && (
          <>
            <label className="switch" htmlFor="me-card">
              <input
                id="me-card"
                name="card"
                type="checkbox"
                checked={draft.card ?? true}
                onChange={(event) => change({ card: event.target.checked })}
                aria-describedby="me-card-hint"
              />
              Show a card at the end of each meetup
            </label>
            <p className="small muted" id="me-card-hint">
              A recap after your last game: your meetup, and who&apos;s coming next time.
            </p>

            {/* The calendar emails. On for everyone until they turn it off, here
                or with the link in an email. */}
            <label className="switch" htmlFor="me-emails">
              <input
                id="me-emails"
                name="emails"
                type="checkbox"
                checked={draft.emails ?? true}
                onChange={(event) => change({ emails: event.target.checked })}
                aria-describedby="me-emails-hint"
              />
              Send me calendar emails
            </label>
            <p className="small muted" id="me-emails-hint">
              When you sign up, when a space opens up for you, when a meetup of yours moves or is cancelled, and a reminder before a meetup if the club sends one. Sign-in emails come either way.
            </p>
          </>
        )}

        {/* How they heard, on the first visit only. Last, above Save: the rating and its switch
            stay together above it, and an optional question asked once is easiest to leave there. */}
        {firstVisit && (
          <>
            <label htmlFor="me-heard">How did you hear about us?</label>
            <select id="me-heard" name="heard" value={heard} onChange={(event) => setHeard(event.target.value as HeardSource | "")} aria-describedby="me-heard-hint">
              <option value="">Rather not say</option>
              {HEARD_SOURCES.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <p className="small muted" id="me-heard-hint">
              Optional. Only you and the club&apos;s organizers see it, and we ask once.
            </p>
          </>
        )}

        {/* A first save agrees to the rules and terms, and says the player is the club's youngest age or older. */}
        {firstVisit && (
          <Agreement
            checked={agree.ticked}
            onChange={(ticked) => setAgree({ ticked, problem: agree.problem && !ticked })}
            problem={agree.problem}
            inputRef={agreeBox}
          />
        )}

        <button type="submit" className="button button-primary" disabled={busy}>
          {busy ? "Saving" : "Save"}
        </button>
        {note === "saved" && (
          <p className="muted after-tap" role="status" tabIndex={-1} ref={told}>
            Saved.
          </p>
        )}
        {(note === "failed" || note === "terms-changed") && (
          <p className="problem" role="alert" tabIndex={-1} ref={told}>
            {note === "failed" ? SAVE_FAILED : TERMS_CHANGED}
          </p>
        )}
      </form>

      {/* Every game the player has had, under the form. Not on a first visit: there are none yet. */}
      {/* The games wait for what is above them before putting a player back where they were in the list. */}
      {showRating && (
        // On a laptop, beside the rating. A phone has them on their own page, which the link
        // under the rating opens: under the form they made the profile four screens.
        <GameHistory
          profiles={profiles}
          now={now}
          settled={rating.name !== "loading" && (loadCard === null || card.name !== "loading")}
          className="laptop-only"
        />
      )}

      {/* The feed: not on a first visit, which is for the name, as the switches above are not. */}
      {/* The calendar's address and its steps are needed once, when it is set up, so they are folded
          behind one row. They were half a screen of a phone under the games. */}
      {visit === "editing" && calendar && (
        <details className="earlier fold-row profile-fold">
          <summary>
            <span className="link-row-words">
              <span>Calendar feed</span> <span className="small muted">Your meetups, in your own calendar</span>
            </span>
          </summary>
          <YourCalendar calendar={calendar} />
        </details>
      )}

      <p className="small muted">
        Signed in as <span className="address">{session.user.email}</span>. Other players can't see your email.
      </p>
      <ClubPages helpOrHost />
      <SignOut />
      {/* Last, under the way out and apart from it. Not on a first visit: sign out leaves that. */}
      {visit === "editing" && <DeleteAccount account={account} displayName={savedName} now={now} />}
    </section>
  );
}

/**
 * The way out, at the foot of the profile. It used to sit beside the player's name in the
 * header, where a thumb could land on it; the way back in is an email and a code. It is a rare
 * choice, so it is a quiet link to look at, and a button, since it does something.
 */
function SignOut() {
  const { signOut } = useAuth();
  return (
    <button type="button" className="button button-quiet sign-out" onClick={() => void signOut()}>
      Sign out
    </button>
  );
}
