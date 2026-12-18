// A setting that is on or off, as a row: its name, at most a few words under
// it, and a switch at the end. The whole row is the label, so a tap anywhere on it flips the switch.
// A switch takes effect when it is flipped: a screen that has one saves then and there, and offers
// no Save button for it.
import type { ReactNode } from "react";

interface Props {
  /** The setting's name: "Hide my rating". */
  name: string;
  /** A few words under it: "Organizers still see it". */
  detail?: ReactNode;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
  /** The id of something that says more about the setting, for a screen reader. */
  describedBy?: string | undefined;
}

export function SwitchRow({ name, detail, checked, disabled = false, onChange, describedBy }: Props) {
  return (
    <label className="row switch-row">
      <span className="row-main">
        <span className="row-title">{name}</span>
        {detail && (
          <>
            {" "}
            <span className="row-detail">{detail}</span>
          </>
        )}
      </span>
      <input
        type="checkbox"
        role="switch"
        className="switch"
        checked={checked}
        disabled={disabled}
        aria-describedby={describedBy}
        onChange={(event) => onChange(event.currentTarget.checked)}
      />
    </label>
  );
}
