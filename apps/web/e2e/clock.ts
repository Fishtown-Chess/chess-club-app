// The database's clock, for a step that waits on it. A test does not wait five minutes for a
// no-show claim to open, or a week for the next night's check-in:
// it moves what the database holds, with the local stack's service role, read from
// `supabase status` as the edge functions' tests read it. Only the local stack hands its keys out
// like this.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const REPO_ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** The local stack's API, asked as the service role. */
async function asServiceRole(path: string, init: { method?: string; body?: unknown } = {}): Promise<Response> {
  const status = JSON.parse(
    execFileSync("supabase", ["status", "-o", "json"], { cwd: REPO_ROOT, stdio: ["ignore", "pipe", "ignore"] }).toString(),
  ) as { API_URL: string; SERVICE_ROLE_KEY: string };
  const response = await fetch(`${status.API_URL}/rest/v1/${path}`, {
    method: init.method ?? "GET",
    headers: {
      apikey: status.SERVICE_ROLE_KEY,
      Authorization: `Bearer ${status.SERVICE_ROLE_KEY}`,
      "Content-Type": "application/json",
      Prefer: "return=minimal",
    },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });
  if (!response.ok) throw new Error(`${init.method ?? "GET"} ${path} answered ${response.status}: ${await response.text()}`);
  return response;
}

/** Every round of the night so far was paired ten minutes ago, as far as the database can tell. */
export async function pairedAWhileAgo(nightId: string): Promise<void> {
  await asServiceRole(`rounds?event_id=eq.${nightId}`, { method: "PATCH", body: { created_at: new Date(Date.now() - 10 * 60_000).toISOString() } });
}

/**
 * Every night still to start has its check-in open at its start and no sooner, as far as the
 * database can tell. The seed's next night takes check-ins from the reset on, and a later night
 * whose check-in is open stops the night before asking how it went. Returns what
 * puts those nights back as they were, for the files that check in to them.
 */
export async function laterCheckInsNotOpenYet(): Promise<() => Promise<void>> {
  const now = new Date().toISOString();
  const found = await asServiceRole(`events?select=id,starts_at,checkin_opens_at,checkin_closes_at&starts_at=gt.${now}&checkin_opens_at=lte.${now}`);
  const nights = (await found.json()) as { id: string; starts_at: string; checkin_opens_at: string; checkin_closes_at: string }[];
  for (const night of nights) {
    // Check-in has to close after it opens: a night whose check-in closes at the start gets a minute.
    const closes = Math.max(Date.parse(night.checkin_closes_at), Date.parse(night.starts_at) + 60_000);
    await asServiceRole(`events?id=eq.${night.id}`, {
      method: "PATCH",
      body: { checkin_opens_at: night.starts_at, checkin_closes_at: new Date(closes).toISOString() },
    });
  }
  return async () => {
    for (const night of nights) {
      await asServiceRole(`events?id=eq.${night.id}`, {
        method: "PATCH",
        body: { checkin_opens_at: night.checkin_opens_at, checkin_closes_at: night.checkin_closes_at },
      });
    }
  };
}
