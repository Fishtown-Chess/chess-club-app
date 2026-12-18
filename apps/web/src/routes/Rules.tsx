import { OnThisPage } from "../lib/OnThisPage";
import { Link } from "react-router";
import { useAuth } from "../auth/auth";
import { ClubPages } from "../terms/ClubPages";
import { HELP_OR_HOST_ID, RULES_PATH, TERMS_VERSION } from "../terms/terms";
import { useScrollToAnchor } from "../terms/useScrollToAnchor";
import type { RuleGroup } from "../wording/types";
import { theWording } from "../wording/wording";
import { Said, Words } from "../wording/Words";

/** A heading and its lines, each line its own anchor. */
function Group({ group }: { group: RuleGroup }) {
  return (
    <section id={group.id} aria-labelledby={`${group.id}-heading`}>
      <h2 className="label" id={`${group.id}-heading`}>
        {group.heading}
      </h2>
      <ul>
        {group.rules.map((rule) => (
          <li key={rule.id} id={rule.id}>
            <Said says={rule.says} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * "How we play", the rules of engagement: readable signed in or out, like /privacy, and what
 * every player agrees to on their first save of the profile. The words are the club's: the rules
 * piece of the wording.
 */
export function Rules() {
  const { state } = useAuth();
  const { rules, terms } = theWording();
  useScrollToAnchor();
  return (
    <article className="privacy">
      <h1>How we play</h1>
      <p>The rules of engagement: what we ask of everyone at a club meetup.</p>
      <OnThisPage />
      {rules.groups.map((group) => (
        <Group key={group.id} group={group} />
      ))}
      <Group group={rules.ifSomethingIsWrong} />
      <Group group={rules.whatHappens} />
      <section id={HELP_OR_HOST_ID} aria-labelledby={`${HELP_OR_HOST_ID}-heading`}>
        <h2 className="label" id={`${HELP_OR_HOST_ID}-heading`}>
          {rules.helpOrHost.heading}
        </h2>
        {rules.helpOrHost.says.map((paragraph) => (
          <p key={paragraph}>
            <Words>{paragraph}</Words>
          </p>
        ))}
      </section>
      <p className="small muted">
        Version {TERMS_VERSION}, with the terms of use. Last changed {terms.changed}.
      </p>
      <ClubPages except={RULES_PATH} />
      {state.status === "signed-out" && (
        <p>
          <Link to="/sign-in">Sign in</Link>
        </p>
      )}
    </article>
  );
}
