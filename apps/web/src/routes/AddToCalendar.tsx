// "Add to calendar" on a night the player is coming to: the night as an .ics
// file, which Apple's Calendar, Outlook and most others open, and the same night in Google Calendar.
// Two quiet links under where the night says its place, as the venue's map link sits there too.
// The app sends no email for it: both are built in the browser from the night.
import { useClub } from "../club/useClub";
import { googleCalendarUrl, icsFileName, icsHref, nightIcs, type CalendarNight } from "../events/calendar";

/** The two links. `origin` is where the link back to the night points, the app's own address. */
export function AddToCalendar({ night, now, origin = window.location.origin }: { night: CalendarNight; now: Date; origin?: string }) {
  const club = useClub();
  return (
    <p className="calendar-links">
      <a className="button button-quiet" href={icsHref(nightIcs(night, origin, now, club))} download={icsFileName(night)}>
        Add to calendar
      </a>
      {/* "Add to" is said once, by the link before it; a screen reader still hears the whole name. */}
      <a className="button button-quiet" href={googleCalendarUrl(night, origin, club)} target="_blank" rel="noopener noreferrer" aria-label="Add to Google Calendar">
        Google Calendar
      </a>
    </p>
  );
}
