import type { Ref } from "react";
import { Link } from "react-router";
import { theWording } from "../wording/wording";
import { RULES_PATH, TERMS_PATH } from "./terms";

/** Under the box when it is left empty. Copy follows design/design-system/README.md. */
const agreeFirst = (age: number) => `Tick the box to say you're ${age} or older and you agree.`;

interface Props {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** The box was left empty when the player tried to go on. */
  problem: boolean;
  inputRef?: Ref<HTMLInputElement>;
}

/**
 * The one tick that agrees to the rules of engagement and the terms of use, and says the player is
 * the club's youngest age or older: on a new account's first save of the profile, and on the screen that asks
 * again when they change. The whole line is the box's target, and its words are its name; the two
 * links in it open their page in a new tab, so a form half filled in stays as it is.
 */
export function Agreement({ checked, onChange, problem, inputRef }: Props) {
  const age = theWording().terms.minimumAge;
  return (
    <>
      <label className="agree" htmlFor="agree">
        <input
          ref={inputRef}
          id="agree"
          name="agree"
          type="checkbox"
          required
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
          aria-invalid={problem}
          aria-describedby={problem ? "agree-problem" : undefined}
        />
        <span>
          I&apos;m {age} or older, and I agree to the{" "}
          <Link to={RULES_PATH} target="_blank" rel="noopener" aria-describedby="agree-new-tab">
            rules of engagement
          </Link>{" "}
          and{" "}
          <Link to={TERMS_PATH} target="_blank" rel="noopener" aria-describedby="agree-new-tab">
            terms of use
          </Link>
        </span>
      </label>
      <span id="agree-new-tab" hidden>
        Opens in a new tab
      </span>
      {problem && (
        <p className="problem" role="alert" id="agree-problem">
          {agreeFirst(age)}
        </p>
      )}
    </>
  );
}
