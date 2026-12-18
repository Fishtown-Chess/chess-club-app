// A person's initials in a circle, at the start of their row: the same letters
// as the header's circle (lib/initials.ts), smaller. Not a photo: the app has none. Only the eye
// reads it; the name beside it is what a screen reader hears. The letters are drawn by the
// stylesheet from `data-initials`, so they are not in the row's text: a row copied or read out is
// the name, once.
import { initialsOf } from "./initials";

export function Avatar({ name, size = "row" }: { name: string; size?: "row" | "large" }) {
  return (
    <span className={size === "large" ? "avatar avatar-large" : "avatar"} aria-hidden="true" data-initials={initialsOf(name)} />
  );
}

/** The first few people of a list as overlapping circles, before a count: "20 coming". */
export function AvatarStack({ names, most = 3 }: { names: readonly string[]; most?: number }) {
  if (names.length === 0) return null;
  return (
    <span className="avatar-stack" aria-hidden="true">
      {names.slice(0, most).map((name, at) => (
        <span className="avatar" key={`${at}-${name}`} data-initials={initialsOf(name)} />
      ))}
    </span>
  );
}
