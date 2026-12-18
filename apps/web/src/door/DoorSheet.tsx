import { CLUB_ADDRESS_SHOWN, DOOR_LABEL } from "../theme/theme";
import { SHEET_WORDS } from "./door";

/**
 * Use inside RequireRole for organizers. The door code: the one sheet the club prints for
 * the door, once. On screen it says what the code is and shows the sheet; printed, it is the sheet
 * alone, on one page (`.door-sheet` and `@media print` in styles.css).
 *
 * The code is a picture drawn ahead of time (scripts/door-code.ts), so nothing here, or anywhere
 * in the app, draws QR codes: the address it holds never changes, and nobody downloads the code
 * unless they open this page.
 */
export function DoorSheet() {
  return (
    <section className="tonight door">
      <div className="door-intro">
        <h1>The door code</h1>
        <p>
          Print this once and put it by the door. It opens the app&apos;s front page, which is the same every week, so it
          never needs printing again.
        </p>
        <p className="muted">
          Someone signed in lands on the Meetup screen: check-in, their board, or the table, whatever the meetup is up to.
          Someone new signs in first, and is told how the meetup works.
        </p>
        <button type="button" className="button button-primary" onClick={() => window.print()}>
          Print it
        </button>
      </div>
      {/* The Paper theme, which the design system keeps for print (design/design-system/README.md). */}
      <article className="door-sheet" data-theme="light" aria-label="The sheet for the door">
        <img className="door-mark" src="/favicon.svg" alt="" width={120} height={84} />
        <p className="label">{DOOR_LABEL}</p>
        <h2>{SHEET_WORDS.heading}</h2>
        <p>{SHEET_WORDS.first}</p>
        <img className="door-code" src="/door-code.svg" alt={`QR code for ${CLUB_ADDRESS_SHOWN}`} width={328} height={328} />
        <p className="small door-type">{SHEET_WORDS.type}</p>
        <p className="door-address">{CLUB_ADDRESS_SHOWN}</p>
        <p className="door-sign-off">{SHEET_WORDS.signOff}</p>
      </article>
    </section>
  );
}
