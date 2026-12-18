// Putting the app on a player's home screen. The rules live here, with no React, so they
// can be tested on their own; InstallOffer.tsx is the card on the home screen.
//
// There are two ways in, and a browser offers at most one:
//
// - Chrome on Android (and other Chromium browsers) fires `beforeinstallprompt` once the site is
//   installable: served over HTTPS, a manifest with a name, a start_url, `display: standalone`
//   and icons of 192 and 512 pixels (apps/web/public/site.webmanifest), plus a little use of the
//   page. Since Chrome 108 on Android it no longer asks for a service worker, and the app has
//   none. The page keeps the event and shows its own button, which calls `prompt()`. Keeping it
//   also stops Chrome's own bar at the bottom of the screen, which would otherwise appear on a
//   first-timer's first minute, at the door.
// - Safari on an iPhone or iPad gives a website no button and no event. The player does it from
//   Share, then Add to Home Screen, so the card shows those two steps.
//
// Anything else (Firefox on Android, an app's built-in browser, a desktop browser that never
// fires the event) gets nothing. An app already running from the home screen gets nothing.
//
// What is kept: the player's answer, on this phone only (localStorage), so a "No thanks" is never
// asked again on it. Installing is per phone, so the answer is too. It is never sent anywhere.

/** Chrome's install event. Not in TypeScript's DOM types. */
export interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

/** What the card offers: Chrome's own install prompt, or the two steps for Safari on iOS. */
export type InstallPath = "prompt" | "ios-steps";

/** The player's answer: "No thanks", or done (installed, or followed the steps). */
export type Answer = "declined" | "done";

const KEY = "fscc-install-offer";

/** The phone's own storage, or null where the browser will not give it. */
function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** The answer this phone gave, if any. */
export function answered(): Answer | null {
  try {
    const kept = storage()?.getItem(KEY) ?? null;
    return kept === "declined" || kept === "done" ? kept : null;
  } catch {
    return null;
  }
}

/** Keeps the answer on this phone. Where storage is refused the card goes for this visit only. */
export function remember(answer: Answer): void {
  try {
    storage()?.setItem(KEY, answer);
  } catch {
    // Nothing kept: the card is gone until the page loads again.
  }
}

/** Whether the app is running from the home screen already. */
export function runningInstalled(win: Pick<Window, "matchMedia" | "navigator">): boolean {
  // iOS Safari says so on navigator.standalone; everyone else through the display-mode query.
  if ((win.navigator as Navigator & { standalone?: boolean }).standalone === true) return true;
  return win.matchMedia?.("(display-mode: standalone)").matches ?? false;
}

/**
 * Whether this is Safari on an iPhone or iPad, the one iOS browser whose Share menu the steps
 * describe. iPadOS asks for desktop pages and says "Macintosh", so a touch screen tells it apart.
 * Chrome, Firefox and Edge on iOS, and apps' built-in browsers, name themselves and are left out.
 */
export function isIosSafari(userAgent: string, maxTouchPoints: number): boolean {
  const ios = /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);
  if (!ios || !/Safari\//.test(userAgent)) return false;
  return !/CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|GSA\/|YaBrowser|DuckDuckGo|FBAN|FBAV|Instagram|Line\/|Snapchat|Twitter/.test(userAgent);
}

/** What to offer, or null for nothing. */
export function offerFor({
  installed,
  answer,
  promptReady,
  iosSafari,
}: {
  installed: boolean;
  answer: Answer | null;
  promptReady: boolean;
  iosSafari: boolean;
}): InstallPath | null {
  if (installed || answer !== null) return null;
  if (promptReady) return "prompt";
  if (iosSafari) return "ios-steps";
  return null;
}

// The install event as the page caught it, kept for the card, which may mount long after.
let deferred: BeforeInstallPromptEvent | null = null;
let installedNow = false;
let demoSteps = false;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());

/** Call once, as the page loads: the event can fire before any screen is up. */
export function watchInstallPrompt(win: Window): void {
  win.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferred = event as BeforeInstallPromptEvent;
    changed();
  });
  win.addEventListener("appinstalled", () => {
    deferred = null;
    installedNow = true;
    remember("done");
    changed();
  });
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The kept install event, or null. */
export function installPrompt(): BeforeInstallPromptEvent | null {
  return deferred;
}

/** True once the browser said the app was installed during this visit. */
export function installedThisVisit(): boolean {
  return installedNow;
}

/** The prompt can be used once: after it, Chrome fires a new event if it will offer again. */
export function usedPrompt(): void {
  deferred = null;
  changed();
}

/**
 * For the demo: where the browser offers neither way, show the iPhone steps, so
 * the card can be looked at on any preview.
 */
export function showStepsInDemo(): void {
  demoSteps = true;
}

export function demoShowsSteps(): boolean {
  return demoSteps;
}

/** For tests: forgets everything kept in this module. */
export function resetForTests(): void {
  deferred = null;
  installedNow = false;
  demoSteps = false;
  listeners.clear();
}
