// One meetup as a card: its name, then when, where and what as labelled lines, then who's
// coming, then whatever the screen offers to do about it. The homepage draws it for a visitor,
// and the Meetup screen for the other open meetups, so a meetup looks the same
// signed in or out.
import type { ReactNode } from "react";
import type { Night } from "../events/events";
import { NightFacts } from "./NightFacts";

type CardNight = Pick<Night, "name" | "startsAt" | "location" | "format" | "rounds" | "timeControl"> & Partial<Pick<Night, "address">>;

/** Said on a full meetup, above "Join the waitlist". */
export const FULL_LINE = "Full. Join the waitlist and you move up when a spot opens.";

/**
 * How many are coming, and the night's spots, as one line: "11 coming · 16 spots", the figures a
 * step heavier. A night with no limit has the first alone; a night nobody has said yes to says so.
 */
function Count({ coming, spaces }: { coming: number; spaces: number | null }) {
  if (coming === 0 && spaces === null) return <p className="landing-count">Nobody yet. Be the first.</p>;
  return (
    <p className="landing-count">
      <strong>{coming}</strong> coming
      {spaces !== null && (
        <>
          {" · "}
          <strong>{spaces}</strong> {spaces === 1 ? "spot" : "spots"}
        </>
      )}
    </p>
  );
}

/** The card, as a list item. `format` replaces the night's own words for what is played; `children` is the foot. */
export function MeetupCard({
  night,
  now,
  coming,
  spaces,
  format,
  children,
}: {
  night: CardNight;
  now: Date;
  coming: number;
  spaces: number | null;
  format?: string;
  children: ReactNode;
}) {
  return (
    <li className="club-card landing-night">
      <h3 className="landing-night-name">{night.name}</h3>
      {format === undefined ? <NightFacts night={night} now={now} /> : <NightFacts night={night} now={now} format={format} />}
      <Count coming={coming} spaces={spaces} />
      {children}
    </li>
  );
}
