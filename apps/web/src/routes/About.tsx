import { Link } from "react-router";
import { FoldRow } from "../lib/FoldRow";
import { ClubPages } from "../terms/ClubPages";
import { theWording } from "../wording/wording";
import { Words } from "../wording/Words";

/** The club's story, a paragraph to each idea: what the page and the homepage's fold both say. */
function Story() {
  return (
    <>
      {theWording().about.story.map((paragraph) => (
        <p key={paragraph}>
          <Words>{paragraph}</Words>
        </p>
      ))}
    </>
  );
}

/** "Who we are" as a row that opens where it is, on the homepage. The promise is already at the top of that page. */
export function WhoWeAreRow() {
  return (
    <FoldRow name="Who we are" detail={theWording().about.detail}>
      <Story />
    </FoldRow>
  );
}

/**
 * Who we are. Readable signed in or out. Nothing in the app leads here since the
 * words went where the row was; the address still opens.
 */
export function About() {
  const { promise } = theWording().landing;
  return (
    <article className="privacy landing-page">
      <h1>Who we are</h1>
      <Story />
      {promise !== undefined && (
        <p className="landing-promise">
          <Words>{promise}</Words>
        </p>
      )}
      <Link className="button button-primary" to="/">
        See the next meetups
      </Link>
      <ClubPages />
    </article>
  );
}
