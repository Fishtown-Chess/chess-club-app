// The bot check on sign-in (from the security audit): Cloudflare Turnstile, which
// Supabase Auth can require before it sends a sign-in email, so nobody can use up the hour's
// emails with a script and lock real players out at the door.
//
// Off unless the build has a site key (VITE_TURNSTILE_SITE_KEY): with none, nothing here is loaded
// and sign-in is as it was. With one, the sign-in screen has a place for the widget, Cloudflare's
// script is loaded when that place appears, and each request to the Auth server (a sign-in email,
// a code checked) carries a fresh token. The widget shows itself only when it needs the person to
// do something; most of the time it is not seen.
//
// A token is good for one request, so one is asked for each time, not kept.

/** Cloudflare's script, asked to wait for render() rather than look for widgets in the page. */
export const TURNSTILE_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

/** How long a check may take before the screen says it could not be made. */
export const BOT_CHECK_WAIT_MS = 30_000;

/** The part of Turnstile's script this uses. */
export interface Turnstile {
  render(
    container: HTMLElement,
    options: {
      sitekey: string;
      execution: "execute";
      appearance: "interaction-only";
      callback: (token: string) => void;
      "error-callback": (code?: string) => void;
    },
  ): string;
  execute(container: HTMLElement): void;
  reset(widgetId: string): void;
  remove(widgetId: string): void;
}

/** The check could not be made: the script did not load, Turnstile said no, or it took too long. */
export class BotCheckError extends Error {
  constructor(why: string) {
    super(`The bot check could not be made: ${why}`);
    this.name = "BotCheckError";
  }
}

export interface BotCheck {
  /** The sign-in screen's place for the widget, as a ref: the element while it is drawn, then null. */
  slot(element: HTMLElement | null): void;
  /** A fresh token for one request to the Auth server. Rejects with a BotCheckError. */
  token(): Promise<string>;
}

let loading: Promise<Turnstile> | null = null;

/** Loads Cloudflare's script once, and answers its API. */
export function loadTurnstile(doc: Document = document): Promise<Turnstile> {
  loading ??= new Promise<Turnstile>((resolve, reject) => {
    const script = doc.createElement("script");
    script.src = TURNSTILE_SRC;
    script.async = true;
    script.onload = () => {
      const api = (doc.defaultView as (Window & { turnstile?: Turnstile }) | null)?.turnstile;
      if (api) resolve(api);
      else reject(new BotCheckError("its script loaded without Turnstile in it"));
    };
    script.onerror = () => {
      // The next try loads it again: a phone that was offline for a moment is not stuck.
      loading = null;
      script.remove();
      reject(new BotCheckError("its script did not load"));
    };
    doc.head.appendChild(script);
  });
  return loading;
}

/** The bot check for one site key. `load` and `wait` are the tests' to replace. */
export function turnstileBotCheck(siteKey: string, load: () => Promise<Turnstile> = loadTurnstile, waitMs = BOT_CHECK_WAIT_MS): BotCheck {
  let place: HTMLElement | null = null;
  let widget: { id: string; in: HTMLElement; api: Turnstile } | null = null;
  let waiting: { resolve: (token: string) => void; reject: (error: BotCheckError) => void } | null = null;

  const settle = (act: (pending: NonNullable<typeof waiting>) => void) => {
    const pending = waiting;
    waiting = null;
    if (pending) act(pending);
  };

  return {
    slot(element) {
      // The widget goes with the place it was drawn in: the form and the code step each have one.
      if (widget && widget.in !== element) {
        widget.api.remove(widget.id);
        widget = null;
      }
      place = element;
      // Fetched as the screen appears, so the first tap does not wait for it. A failure is told at the tap.
      if (element) load().catch(() => undefined);
    },

    async token() {
      const api = await load();
      const container = place;
      if (!container) throw new BotCheckError("the sign-in screen has no place for it");
      // One at a time: a second request while one waits takes its place.
      settle((pending) => pending.reject(new BotCheckError("another check began")));
      return await new Promise<string>((resolve, reject) => {
        const timer = setTimeout(() => settle((pending) => pending.reject(new BotCheckError("it took too long"))), waitMs);
        waiting = {
          resolve: (token) => {
            clearTimeout(timer);
            resolve(token);
          },
          reject: (error) => {
            clearTimeout(timer);
            reject(error);
          },
        };
        if (widget) {
          // A token is good once: the widget is reset, then asked again.
          api.reset(widget.id);
        } else {
          const id = api.render(container, {
            sitekey: siteKey,
            execution: "execute",
            appearance: "interaction-only",
            callback: (token) => settle((pending) => pending.resolve(token)),
            "error-callback": (code) => settle((pending) => pending.reject(new BotCheckError(code ? `Turnstile answered ${code}` : "Turnstile said no"))),
          });
          widget = { id, in: container, api };
        }
        api.execute(container);
      });
    },
  };
}

/** For the tests: forget a script that was loaded, so each starts from none. */
export function forgetTurnstile(): void {
  loading = null;
}
