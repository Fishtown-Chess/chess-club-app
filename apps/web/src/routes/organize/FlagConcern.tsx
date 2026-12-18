// "Flag a concern": an organizer tells the admins about a member, in a short
// private note. Organizers can't ban; admins read the note on People and decide. Nobody else reads
// it, the organizer who wrote it included, and the player never sees it. The database holds that.
import { useRef, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { NOTE_MOST, checkConcern, type BanStore, type ConcernProblem, type Named } from "../../bans/bans";
import type { OrganizerStore } from "../../organize/organize";
import { useMemberSearch } from "./useMemberSearch";

// Copy follows design/design-system/README.md: plain words, say what happens, no exclamation marks.
const PROBLEMS: Record<ConcernProblem, string> = {
  "note-missing": "Say what happened, in a sentence or two.",
  "note-long": `That's more than ${NOTE_MOST} characters. Keep it to what the admins need to know.`,
};
const SEND_FAILED = "That didn't send. Check your connection and try again.";
const FIND_FAILED = "We couldn't look that up. Check your connection and try again.";

interface Props {
  /** Null only in a build with no backend, where nobody can be signed in. */
  organize: OrganizerStore | null;
  bans: BanStore | null;
}

type Step = { name: "finding" } | { name: "writing"; about: Named } | { name: "sent"; about: Named };

/** Use inside RequireRole(canOrganize). Who it is about, then what happened, then it goes to the admins. */
export function FlagConcern({ organize, bans }: Props) {
  const [step, setStep] = useState<Step>({ name: "finding" });
  const { query, setQuery, found, setFound, searching, find } = useMemberSearch<Named>(
    organize ? async (typed) => (await organize.findMembers(typed)).map(({ userId, displayName }) => ({ userId, displayName })) : null,
  );
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<ConcernProblem | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const noteField = useRef<HTMLTextAreaElement>(null);
  const findField = useRef<HTMLInputElement>(null);
  if (!organize || !bans) return null;

  function choose(about: Named) {
    setStep({ name: "writing", about });
    setProblem(null);
    setFailed(false);
    // The next thing to do is write the note.
    requestAnimationFrame(() => noteField.current?.focus());
  }

  async function send(event: FormEvent, about: Named) {
    event.preventDefault();
    if (!bans || busy) return;
    const wrong = checkConcern(note);
    if (wrong) {
      setProblem(wrong);
      noteField.current?.focus();
      return;
    }
    setBusy(true);
    setFailed(false);
    try {
      await bans.raiseConcern(about.userId, note);
      setStep({ name: "sent", about });
      setNote("");
    } catch (error) {
      console.error("Could not flag the concern", error);
      setFailed(true);
    }
    setBusy(false);
  }

  function another() {
    setStep({ name: "finding" });
    setQuery("");
    setFound(null);
    requestAnimationFrame(() => findField.current?.focus());
  }

  return (
    <section className="tonight flag-concern">
      <h1>Flag a concern</h1>
      <p className="muted">
        Tell the admins about something that worried you. Only admins read it: not the player, and not other organizers. Organizers
        can&apos;t ban anyone; an admin decides.
      </p>

      {step.name === "finding" && (
        <>
          <form className="member-search" role="search" onSubmit={(event) => void find(event)}>
            <label htmlFor="concern-find">Who is it about?</label>
            <input
              id="concern-find"
              type="search"
              ref={findField}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              autoComplete="off"
            />
            <button type="submit" className="button" disabled={searching || query.trim().length < 2}>
              {searching ? "Looking" : "Find"}
            </button>
          </form>
          {found === "failed" && (
            <p className="problem" role="alert">
              {FIND_FAILED}
            </p>
          )}
          {found && found !== "failed" && (
            <ul className="roster" aria-label="Members found">
              {found.length === 0 && <li className="muted">Nobody by that name has an account.</li>}
              {found.map((member) => (
                <li key={member.userId}>
                  <bdi>{member.displayName}</bdi>
                  <button type="button" className="button" onClick={() => choose(member)}>
                    Choose <span className="visually-hidden">{member.displayName}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {step.name === "writing" && (
        <form className="said-form" onSubmit={(event) => void send(event, step.about)} noValidate>
          <p className="concern-about">
            About <strong>{step.about.displayName}</strong>
          </p>
          <label htmlFor="concern-note">What happened</label>
          <textarea
            id="concern-note"
            rows={5}
            maxLength={NOTE_MOST}
            ref={noteField}
            value={note}
            disabled={busy}
            onChange={(event) => {
              setNote(event.target.value);
              setProblem(null);
            }}
            aria-invalid={problem ? true : undefined}
            aria-describedby={problem ? "concern-note-problem" : "concern-note-hint"}
          />
          {problem ? (
            <p className="problem" role="alert" id="concern-note-problem">
              {PROBLEMS[problem]}
            </p>
          ) : (
            <p className="small muted" id="concern-note-hint">
              What, and when. {NOTE_MOST} characters at most.
            </p>
          )}
          <button type="submit" className="button button-primary" disabled={busy}>
            {busy ? "Sending" : "Send to the admins"}
          </button>
          <button type="button" className="button button-quiet" disabled={busy} onClick={another}>
            Someone else
          </button>
          {failed && (
            <p className="problem" role="alert">
              {SEND_FAILED}
            </p>
          )}
        </form>
      )}

      {step.name === "sent" && (
        <div className="said-form">
          <p role="status">Sent to the admins. Only they can read it.</p>
          <button type="button" className="button" onClick={another}>
            Flag another
          </button>
        </div>
      )}

      <p className="past-link">
        <Link to="/organize">Back to Organize</Link>
      </p>
    </section>
  );
}
