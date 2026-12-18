import type { ReactNode } from "react";
import { Link } from "react-router";
import { ClubEmail } from "../club/ClubEmail";
import { useClub } from "../club/useClub";
import { MARK, named } from "./marks";
import type { Says, Text } from "./types";

/** A text of the wording as the page shows it: its links as links and its names filled in. */
export function Words({ children }: { children: Text }) {
  const club = useClub();
  const parts: ReactNode[] = [];
  let read = 0;
  for (const mark of children.matchAll(MARK)) {
    if (mark.index > read) parts.push(children.slice(read, mark.index));
    const [whole, label, to, name] = mark;
    const key = mark.index;
    if (label !== undefined && to !== undefined) {
      // A page of the app goes through the router; anything else is an ordinary link.
      parts.push(
        to.startsWith("/") ? (
          <Link key={key} to={to}>
            {label}
          </Link>
        ) : (
          <a key={key} href={to}>
            {label}
          </a>
        ),
      );
    } else if (name === "email" || name === "email-breaks") {
      parts.push(<ClubEmail key={key} breaks={name === "email-breaks"} />);
    } else if (name !== undefined) {
      parts.push(named(name, club));
    }
    read = mark.index + whole.length;
  }
  if (read < children.length) parts.push(children.slice(read));
  return <>{parts}</>;
}

/** A line of the wording: a paragraph's words, or a list with the sentence that leads into it. */
export function Said({ says }: { says: Says }) {
  if (typeof says === "string") return <Words>{says}</Words>;
  const items = says.items.map((item) => (
    <li key={item}>
      <Words>{item}</Words>
    </li>
  ));
  return (
    <>
      {says.lead !== undefined && <Words>{says.lead}</Words>}
      {says.numbered ? <ol>{items}</ol> : <ul>{items}</ul>}
    </>
  );
}
