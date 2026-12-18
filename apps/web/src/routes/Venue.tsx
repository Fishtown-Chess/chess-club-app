// A night's place: the venue's name, a link that opens Google Maps at it when
// the night has an address, plain words when it has none. On a phone the link opens the Maps app.
import { mapsUrl, venueLinkLabel, type Night } from "../events/events";

/** The venue as a link to the map, or as words; nothing when the night has neither. `after` follows it, inside the same line. */
export function Venue({ night, after = "" }: { night: Pick<Night, "location" | "address">; after?: string }) {
  const url = mapsUrl(night.location, night.address);
  const name = night.location?.trim() || (url ? night.address!.trim() : "");
  if (!name) return null;
  if (!url) return <>{`${name}${after}`}</>;
  return (
    <>
      <a href={url} target="_blank" rel="noopener noreferrer" aria-label={venueLinkLabel(night.location, night.address!)}>
        {name}
      </a>
      {after}
    </>
  );
}
