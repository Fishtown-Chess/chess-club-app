import { Link } from "react-router";
import { useAuth } from "../auth/auth";
import { ClubPages } from "../terms/ClubPages";
import { FAQ_PATH } from "../terms/terms";
import { theWording } from "../wording/wording";
import { Words } from "../wording/Words";
import { useScrollToAnchor } from "../terms/useScrollToAnchor";
import { HowANightWorksQuestions } from "./HowItWorks";

/**
 * "Questions people ask": what a first-timer asks the organizer on the night, answered where
 * they can read it before they come. Readable signed in or out, like How we play. Each question is
 * a row that opens, the app's fold. The questions and answers are the faq piece of the wording: the
 * app's own in the core, and a club's where it has more to say.
 */
export function Faq() {
  const { state } = useAuth();
  // A link to one group of questions, /faq#faq-ratings, as the blog's first post has.
  useScrollToAnchor();
  return (
    <article className="privacy">
      <h1>Questions people ask</h1>
      <p>What people ask on their first meetup, answered before you come.</p>
      <HowANightWorksQuestions />
      {theWording().faq.groups.map((group) => (
        <section key={group.id} aria-labelledby={`faq-${group.id}`}>
          <h2 className="label" id={`faq-${group.id}`}>
            {group.heading}
          </h2>
          {group.questions.map((question) => (
            <details key={question.asks} className="earlier faq-question">
              <summary className="label">{question.asks}</summary>
              <p>
                <Words>{question.says}</Words>
              </p>
            </details>
          ))}
        </section>
      ))}
      <ClubPages except={FAQ_PATH} />
      {state.status === "signed-out" && (
        <p>
          <Link to="/sign-in">Sign in</Link>
        </p>
      )}
    </article>
  );
}
