const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * "3 nights · 8W 5D 2L": a player's season in the night table's shorthand, so it fits on one row of
 * a 320px phone; a screen reader hears the words, "8 won, 5 drawn, 2 lost". Each part is kept
 * whole when the line has to wrap. Under each name in the season's table, and on the player's own
 * profile. On a season with nights in rating sections, the season's table adds the section
 * the player played in on their last night: "Last played in Under 1000".
 */
export function SeasonLine({
  nights,
  wins,
  draws,
  losses,
  section = null,
}: {
  nights: number;
  wins: number;
  draws: number;
  losses: number;
  section?: string | null;
}) {
  return (
    <span className="season-line">
      <span>{plural(nights, "meetup", "meetups")}</span> ·{" "}
      <span aria-hidden="true">
        {wins}W {draws}D {losses}L
      </span>
      <span className="visually-hidden">
        {wins} won, {draws} drawn, {losses} lost
      </span>
      {section !== null && (
        <>
          {" "}
          · <span>{lastPlayedIn(section)}</span>
        </>
      )}
    </span>
  );
}

/** "Last played in Under 1000": the section a player's last night of the season was in. */
const lastPlayedIn = (section: string) => `Last played in ${section}`;
