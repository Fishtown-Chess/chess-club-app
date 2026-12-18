import { Link } from "react-router";
import { useAuth } from "../auth/auth";
import { ClubPages } from "../terms/ClubPages";
import { TERMS_PATH, TERMS_VERSION } from "../terms/terms";
import { useScrollToAnchor } from "../terms/useScrollToAnchor";
import { theWording } from "../wording/wording";
import { Words } from "../wording/Words";

/**
 * "Terms of use": readable signed in or out, like /privacy, and what every player agrees to
 * on their first save of the profile. It opens with what the club says about itself, and a promise
 * in bold if the club makes one; each term then opens with a plain sentence and goes on to the firm
 * version. The words are the club's: the terms piece of the wording.
 */
export function Terms() {
  const { state } = useAuth();
  useScrollToAnchor();
  const { opening, pledge, terms, changed } = theWording().terms;
  return (
    <article className="privacy">
      <h1>Terms of use</h1>
      <p id={opening.id}>
        <strong>{opening.title}</strong> <Words>{opening.says}</Words>
      </p>
      {pledge && (
        <>
          {/* What the promise means, a line each. */}
          <p>
            <strong>
              <Words>{pledge.lead}</Words>
            </strong>{" "}
            That means:
          </p>
          <ul>
            {pledge.means.map((line) => (
              <li key={line}>
                <Words>{line}</Words>
              </li>
            ))}
          </ul>
          {pledge.then.map((paragraph) => (
            <p key={paragraph}>
              <Words>{paragraph}</Words>
            </p>
          ))}
        </>
      )}
      <section aria-labelledby="terms-heading">
        <h2 className="label" id="terms-heading">
          The terms
        </h2>
        <ul>
          {terms.map((term) => (
            <li key={term.id} id={term.id}>
              <strong>{term.title}</strong> <Words>{term.says}</Words>
            </li>
          ))}
        </ul>
      </section>
      <p className="small muted">
        Version {TERMS_VERSION}, with how we play. Last changed {changed}.
      </p>
      <ClubPages except={TERMS_PATH} />
      {state.status === "signed-out" && (
        <p>
          <Link to="/sign-in">Sign in</Link>
        </p>
      )}
    </article>
  );
}
