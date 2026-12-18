import { useClub } from "./useClub";

/**
 * The club's one address as a link to write to it: where the rules send a report, where the privacy
 * page sends a question or a request to leave, and where a suspended player can write.
 *
 * `breaks` is for a line a small phone can't fit the address on: it may break after the @, and a
 * screen reader still hears the address whole.
 */
export function ClubEmail({ breaks = false }: { breaks?: boolean }) {
  const { contactEmail } = useClub();
  if (!breaks) return <a href={`mailto:${contactEmail}`}>{contactEmail}</a>;
  return (
    <a href={`mailto:${contactEmail}`} aria-label={contactEmail}>
      {contactEmail.split("@")[0]}@<wbr />
      {contactEmail.split("@")[1]}
    </a>
  );
}
