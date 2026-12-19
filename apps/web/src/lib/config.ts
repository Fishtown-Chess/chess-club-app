// The web app's environment, read and checked in one place.
// Values come from apps/web/.env.local locally and from the deploy workflows in CI; see .env.example.

export interface Config {
  supabaseUrl: string;
  supabaseAnonKey: string;
  /**
   * The Cloudflare Turnstile site key for the bot check on sign-in. Left out, which is the
   * usual case, the check is off and nothing of Cloudflare's is loaded. Public, like the two above.
   */
  turnstileSiteKey?: string;
  /**
   * The club's GoatCounter address for page views, such as
   * "https://example.goatcounter.com/count". Left out, which is the usual case, nothing is counted.
   */
  goatCounterUrl?: string;
  /**
   * The meetup rooms' Worker (apps/room), such as "https://meetup-rooms.example.workers.dev". Left
   * out, a social meetup has no board count and is paired once, as before. Public, like the others.
   */
  roomUrl?: string;
}

type Env = Record<string, string | boolean | undefined>;

export function readConfig(env: Env): Config {
  const value = (name: string) => {
    const v = env[name];
    return typeof v === "string" ? v.trim() : "";
  };
  const missing = ["VITE_SUPABASE_URL", "VITE_SUPABASE_ANON_KEY"].filter((name) => !value(name));
  if (missing.length > 0) {
    throw new Error(
      `Missing ${missing.join(" and ")}. Copy apps/web/.env.example to apps/web/.env.local ` +
        "and fill it in from `supabase status`.",
    );
  }
  const supabaseUrl = value("VITE_SUPABASE_URL");
  let protocol = "";
  try {
    protocol = new URL(supabaseUrl).protocol;
  } catch {
    // Not a URL at all; reported below.
  }
  if (protocol !== "http:" && protocol !== "https:") {
    throw new Error(`VITE_SUPABASE_URL must be an http or https URL, got "${supabaseUrl}".`);
  }
  const turnstileSiteKey = value("VITE_TURNSTILE_SITE_KEY");
  const goatCounterUrl = value("VITE_GOATCOUNTER_URL");
  const roomUrl = value("VITE_ROOM_URL");
  return {
    supabaseUrl,
    supabaseAnonKey: value("VITE_SUPABASE_ANON_KEY"),
    ...(turnstileSiteKey ? { turnstileSiteKey } : {}),
    ...(goatCounterUrl ? { goatCounterUrl } : {}),
    ...(roomUrl ? { roomUrl } : {}),
  };
}
