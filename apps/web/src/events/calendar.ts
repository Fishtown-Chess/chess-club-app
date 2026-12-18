// A night in the player's own calendar: an .ics file for Apple, Outlook and
// any calendar that opens one, and a link that opens Google Calendar with the night filled in. The
// entry itself is built in packages/rules (calendar.ts), which the edge functions' emails and
// calendar feed use too, so the button and the email add the same entry. What is
// the browser's alone, when to offer it and how to download it, is here.
import type { Night } from "./events";

export {
  calendarDetails,
  calendarPlace,
  escapeText,
  foldLine,
  googleCalendarUrl,
  icsFileName,
  nightEnds,
  nightIcs,
  nightLink,
  utcStamp,
  type CalendarNight,
} from "@fscc/rules";

/**
 * Whether to offer the night for a calendar: it is still to come, and the player is on its list,
 * not yet in the room. Someone on the waitlist has no place to put in a calendar yet.
 */
export function offersCalendar(night: Pick<Night, "status" | "startsAt">, coming: boolean, now: Date): boolean {
  return coming && night.status === "open" && Date.parse(night.startsAt) > now.getTime();
}

/** The file as a link the browser downloads: "Add to calendar". */
export function icsHref(ics: string): string {
  return `data:text/calendar;charset=utf-8,${encodeURIComponent(ics)}`;
}
