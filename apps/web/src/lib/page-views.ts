// Page views, counted by GoatCounter: how many people reach the public
// homepage and go on to sign up, which the database cannot say. No cookie, nothing kept in the
// browser, and nothing about who is looking.
//
// Off unless the build has the club's GoatCounter address (VITE_GOATCOUNTER_URL): with none,
// nothing is sent anywhere. The demo never counts. With it, each screen opened sends one small
// request with two things in it: the screen's path with every id taken out, and, for the first
// screen only, the site the visitor came from. No script of GoatCounter's is loaded: the request
// is made here, so what is sent is exactly what is below.
import { useEffect } from "react";

/** How a view is sent. The tests pass their own. */
export type SendView = (url: string) => void;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The parts of the app whose next segment names one night, season or player. */
const HOLDS_AN_ID = new Set(["nights", "season", "seasons", "players"]);

/**
 * The path as it is counted: no query, no fragment, and every id replaced by `:id`, so a count
 * never holds which night, season or player a screen was about, or a link's secret.
 * "/nights/7c2e…/big-screen" is "/nights/:id/big-screen"; "/unsubscribe?token=…" is "/unsubscribe".
 */
export function pathForCounting(pathname: string): string {
  const parts = pathname.split(/[?#]/)[0]!.split("/").filter(Boolean);
  const counted = parts.map((part, index) => {
    const before = parts[index - 1];
    if (UUID.test(part)) return ":id";
    // After "nights", "season" or "players" comes an id, unless it is a page of the app's own.
    if (before !== undefined && HOLDS_AN_ID.has(before) && part !== "new") return ":id";
    return part;
  });
  return `/${counted.join("/")}`;
}

/** Where the visitor came from, for the first screen: another site's address without its query, or nothing. */
export function referrerForCounting(referrer: string, here: string): string {
  try {
    const from = new URL(referrer);
    if (from.origin === new URL(here).origin) return "";
    return `${from.origin}${from.pathname}`;
  } catch {
    return "";
  }
}

const sendAsImage: SendView = (url) => {
  // A plain GET, as GoatCounter's own script makes: no cookie is set, and the answer is not read.
  new Image().src = url;
};

let counter: { endpoint: string; send: SendView; first: boolean; last: string | null } | null = null;

/**
 * Turns counting on for this page load, with the club's GoatCounter address
 * ("https://<code>.goatcounter.com/count"). With no address, or one that is not https, it stays off.
 */
export function startPageViews(endpoint: string | undefined, send: SendView = sendAsImage): void {
  counter = endpoint && /^https:\/\//.test(endpoint) ? { endpoint, send, first: true, last: null } : null;
}

/** Counts one screen, once: the same path twice in a row (a redirect back, a re-render) is one view. */
export function countPageView(pathname: string, referrer: string = document.referrer, here: string = window.location.href): void {
  if (!counter) return;
  const path = pathForCounting(pathname);
  if (path === counter.last) return;
  counter.last = path;
  const query = new URLSearchParams({ p: path });
  const from = counter.first ? referrerForCounting(referrer, here) : "";
  counter.first = false;
  if (from) query.set("r", from);
  // So no cache answers for GoatCounter.
  query.set("rnd", Math.random().toString(36).slice(2, 8));
  counter.send(`${counter.endpoint}?${query.toString()}`);
}

/** Counts the screen the app is on, each time it changes. Does nothing while counting is off. */
export function usePageViews(pathname: string): void {
  useEffect(() => {
    countPageView(pathname);
  }, [pathname]);
}
