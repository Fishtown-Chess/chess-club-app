// What players said, for organizers: how each night went, as the players who
// were in it answered, without a name on any answer. The note the club answered with, "You said, we
// did", was written here until it was removed.
import { useMemo } from "react";
import { Link } from "react-router";
import { dayLabel } from "../../events/events";
import { answeredLine, CHOICE_WORDS, CHOICES, commentsOf, countChoices, nightsToList, type FeedbackStore, type NightAnswers } from "../../feedback/feedback";
import { useLoaded } from "../../lib/useLoaded";
import { WideHead } from "../../lib/WideHead";
import { Waiting } from "../../lib/Waiting";

const realNow = () => new Date();

interface Props {
  /** Null only in a build with no backend, where nobody can be signed in. */
  feedback: FeedbackStore | null;
  /** The time, for the tests. */
  now?: () => Date;
}

/**
 * One night: how many answered, how many gave each answer, and the lines they added. On a laptop
 * the stylesheet lays these out as a row, under the headings `WideHead` gives the eye; each
 * figure keeps its word for a screen reader, out of sight.
 */
function Night({ night, now }: { night: NightAnswers; now: Date }) {
  const counts = countChoices(night.answers);
  const comments = commentsOf(night.answers);
  return (
    <section className="said-night" aria-label={night.night.name}>
      <h3 className="label">
        {night.night.name} · {dayLabel(night.night.startsAt, now)}
      </h3>
      <p>{answeredLine(night.answers.length, night.played)}</p>
      {night.answers.length > 0 && (
        <dl className="said-counts">
          {CHOICES.map((choice) => (
            <div key={choice}>
              <dt className="label">{CHOICE_WORDS[choice]}</dt>
              <dd>{counts[choice]}</dd>
            </div>
          ))}
        </dl>
      )}
      {comments.length > 0 && (
        <ul className="said-comments" aria-label={`What they added about ${night.night.name}`}>
          {comments.map(({ choice, comment }, index) => (
            // The answers have no id an organizer can read, and are listed in a fixed order.
            <li key={index}>
              <span>{comment}</span>
              <span className="small muted">{CHOICE_WORDS[choice]}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * Use inside RequireRole(canOrganize). The answers night by night, newest first. The policies let
 * organizers and admins read the answers and nothing that says who gave them, so this screen could
 * not show a name if it tried.
 */
export function WhatPlayersSaid({ feedback, now = realNow }: Props) {
  const load = useMemo(() => (feedback ? () => feedback.loadAnswers() : null), [feedback]);
  const loaded = useLoaded(load, "what players said");
  if (!feedback) return null;
  const nights = loaded.name === "ready" ? nightsToList(loaded.value) : [];
  // On a laptop the answers take the shell's whole width, a row a night: the
  // night, how many answered, Great, Fine and Not great, and what they added, in columns. Still
  // without a name.
  return (
    <section className="tonight wide">
      <h1>What players said</h1>
      {loaded.name !== "ready" ? (
        <Waiting loaded={loaded} what="what players said" />
      ) : (
        <>
          <section className="organize-list goes-wide said-nights" aria-labelledby="said-nights">
            <h2 className="label" id="said-nights">
              How the meetups went
            </h2>
            <p>
              After a meetup closes, everyone who played it is asked once how it went. Answers come without a name: nobody
              can see who gave which, here or anywhere in the app.
            </p>
            {nights.length === 0 ? (
              <p className="muted">No meetup has closed yet. Answers show up here after the first one does.</p>
            ) : (
              <>
                <WideHead
                  className="said-columns"
                  cells={["Meetup", "Answered", ...CHOICES.map((choice) => ({ text: CHOICE_WORDS[choice], number: true })), "What they added"]}
                />
                {nights.map((night) => (
                  <Night key={night.night.id} night={night} now={now()} />
                ))}
              </>
            )}
          </section>
        </>
      )}
      <p className="past-link">
        <Link to="/organize">Back to Organize</Link>
      </p>
    </section>
  );
}
