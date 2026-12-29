/**
 * The three questions the Worker asks the club's database, each a function in Postgres called over
 * its REST API:
 *
 * - `casual_room_me()`, with the caller's own sign-in: who they are, whether they run the meetup
 *   and whether they see other members. The database checks the sign-in, so a token it does not
 *   accept gets no answer here.
 * - `casual_room_state()` and `casual_room_write()`: the meetup as it stands, and the games a
 *   change in the room made, ended or removed. The Worker has no key to the database of its own.
 *   It calls these with the sign-in of the member whose tap it is answering and with `ROOM_KEY`,
 *   which the database knows only the hash of, kept in its Vault. So the key opens these two functions and nothing
 *   else, and only together with a sign-in the database accepts.
 */
import { Refused, type Database, type GameRow, type MeetupState, type Viewer } from "./room.ts";

export interface SupabaseEnv {
  /** The project's address, such as https://abcd.supabase.co. */
  SUPABASE_URL: string;
  /** Its public key, the one the site is built with. */
  SUPABASE_ANON_KEY: string;
  /** The Worker's own key, a secret: a long random string whose SHA-256 the project's Vault has (`meetup_room_key_hash`). */
  ROOM_KEY: string;
}

interface Answer {
  status: number;
  body: unknown;
}

async function rpc(env: SupabaseEnv, name: string, args: Record<string, unknown>, key: string, token: string): Promise<Answer> {
  const response = await fetch(`${env.SUPABASE_URL.replace(/\/$/, "")}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: { apikey: key, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

const codeOf = (body: unknown): string | null => {
  const code = (body as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : null;
};

/** Who holds this sign-in, or null when the database does not accept it. */
export async function whoIs(env: SupabaseEnv, event: string, token: string): Promise<Viewer | null> {
  const { status, body } = await rpc(env, "casual_room_me", { p_event: event }, env.SUPABASE_ANON_KEY, token);
  if (status === 401 || status === 403) return null;
  const me = body as { user?: unknown; runs?: unknown; sees?: unknown } | null;
  if (status !== 200 || typeof me?.user !== "string") throw new Error(`casual_room_me answered ${status}`);
  return { user: me.user, runs: me.runs === true, sees: me.sees === true };
}

/** The database as the room asks it. `token` is the sign-in of the member the room is answering now. */
export function database(env: SupabaseEnv, token: () => string): Database {
  return {
    async state(event) {
      const { status, body } = await rpc(env, "casual_room_state", { p_event: event, p_key: env.ROOM_KEY }, env.SUPABASE_ANON_KEY, token());
      if (status !== 200 || body === null) throw new Error(`casual_room_state answered ${status}`);
      return body as MeetupState;
    },
    async write(event, games: GameRow[]) {
      const { status, body } = await rpc(env, "casual_room_write", { p_event: event, p_games: games, p_key: env.ROOM_KEY }, env.SUPABASE_ANON_KEY, token());
      if (status === 200) return;
      // The database's own refusal: the meetup is no longer finding games, or a game cannot be
      // written as asked. Anything else is the database not answering, and the change waits.
      if (status >= 400 && status < 500 && codeOf(body) !== null) throw new Refused(codeOf(body) === "FSK03" ? "FSK03" : "FSK05");
      throw new Error(`casual_room_write answered ${status}`);
    },
  };
}
