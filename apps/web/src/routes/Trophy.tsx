// The trophy: one drawing in the app's line style, in three metals. The colour is its metal's
// token, which nothing else in the app uses (design/design-system/README.md, Color).
import { trophyName, type Metal } from "../trophies/trophies";

interface Props {
  metal: Metal;
  /** Its height in pixels; the drawing keeps its shape. */
  size?: number;
  /**
   * Said to a screen reader as "Gold trophy". Left out where words beside it already say which
   * trophy it is, and the drawing is hidden from a screen reader instead.
   */
  named?: boolean;
}

export function Trophy({ metal, size = 48, named = false }: Props) {
  return (
    <svg
      className={`trophy trophy-${metal}`}
      viewBox="0 0 48 56"
      width={(size * 48) / 56}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...(named ? { role: "img", "aria-label": trophyName(metal) } : { "aria-hidden": true })}
    >
      {/* The cup, its two handles, the stem and a stepped base. */}
      <path d="M14 6h20v12a10 10 0 0 1-20 0z" />
      <path d="M14 10H7v3a7 7 0 0 0 7 7" />
      <path d="M34 10h7v3a7 7 0 0 1-7 7" />
      <path d="M24 28v9" />
      <path d="M17 37h14v6H17z" />
      <path d="M12 43h24v7H12z" />
    </svg>
  );
}
