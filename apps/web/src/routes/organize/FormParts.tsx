// The pieces the organizer's forms (a night, a season) are drawn with: a field with its problem,
// short fields side by side, and the form's top with "Cancel".
import type { ReactNode } from "react";
import { Link } from "react-router";

/** One field of a form: its label, the input, and what is wrong with it, if anything. */
export function Field({ id, label, problem, children }: { id: string; label: string; problem: string | null; children: ReactNode }) {
  return (
    <>
      <label htmlFor={id}>{label}</label>
      {children}
      {problem && (
        <p className="problem" role="alert" id={`${id}-problem`}>
          {problem}
        </p>
      )}
    </>
  );
}

/**
 * Two or three short fields side by side, so the night form's Save is not two screens down
 * on a phone. Each keeps its own label and input; what is wrong with any of them is said on a line
 * of its own under the row, full width, each problem tied to its own field.
 */
export function FieldRow({ fields }: { fields: { id: string; label: ReactNode; problem: string | null; input: ReactNode }[] }) {
  return (
    <>
      <div className="field-row">
        {fields.map((field) => (
          <div key={field.id} className="field">
            <label htmlFor={field.id}>{field.label}</label>
            {field.input}
          </div>
        ))}
      </div>
      {fields.map(
        (field) =>
          field.problem && (
            <p key={field.id} className="problem" role="alert" id={`${field.id}-problem`}>
              {field.problem}
            </p>
          ),
      )}
    </>
  );
}

/**
 * The top of a form: "Cancel" with a chevron back at the left, which leaves without saving,
 * and the form's heading as a small label in the middle, so the fields start near the top.
 */
export function FormTop({ heading, back, backTo }: { heading: string; back: string; backTo: string }) {
  return (
    <div className="form-top">
      <Link className="form-cancel" to={back}>
        <span className="chevron" aria-hidden="true" />
        {/* Read out as where it goes: "Cancel, back to Organize". */}
        Cancel<span className="visually-hidden">, back to {backTo}</span>
      </Link>
      <h1>{heading}</h1>
    </div>
  );
}
