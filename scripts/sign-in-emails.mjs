// Sends the sign-in email's two templates to the hosted project, so what a
// player gets is what is in the repository and nobody pastes it into the dashboard.
//
// The subjects and the files come from `supabase/config.toml`, the same lines a local stack reads:
//   [auth.email.template.magic_link]    an account that exists
//   [auth.email.template.confirmation]  a new address
// A club with its own email puts a file of the same name in `club/theme/emails`, and that one is
// sent in place of the core's. A checkout without the folder sends the core's.
// It reads the project's Auth settings, changes only these four (two subjects, two bodies) and
// only when one differs, then reads them again and fails unless they are what it sent, saying
// where they part. Line endings and space at either end are not a difference. Nothing else in the
// Auth settings is sent, so nothing else can change.
//
// The Deploy workflow runs it. By hand, from the repository's root:
//   SUPABASE_ACCESS_TOKEN=... SUPABASE_PROJECT_REF=... node scripts/sign-in-emails.mjs
//   ... node scripts/sign-in-emails.mjs --check    says what would change, and changes nothing
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** The two templates, as config.toml names them and as the management API names their settings. */
export const TEMPLATES = [
  { name: "magic_link", subject: "mailer_subjects_magic_link", body: "mailer_templates_magic_link_content" },
  { name: "confirmation", subject: "mailer_subjects_confirmation", body: "mailer_templates_confirmation_content" },
];

/** A `key = "value"` line of one `[section]` of config.toml. The values here are plain quoted strings. */
export function tomlString(toml, section, key) {
  const lines = toml.split("\n");
  const start = lines.findIndex((line) => line.trim() === `[${section}]`);
  if (start < 0) throw new Error(`supabase/config.toml has no [${section}]`);
  for (const line of lines.slice(start + 1)) {
    if (/^\s*\[/.test(line)) break;
    const found = /^\s*([A-Za-z_]+)\s*=\s*(".*")\s*(#.*)?$/.exec(line);
    if (found && found[1] === key) return JSON.parse(found[2]);
  }
  throw new Error(`supabase/config.toml has no ${key} under [${section}]`);
}

/**
 * What the hosted project should have: the four settings, from config.toml and the files it
 * points at. `read` reads a file by the path config.toml gives, which starts at the repository's root.
 */
export function wanted(toml, read) {
  const settings = {};
  for (const template of TEMPLATES) {
    const section = `auth.email.template.${template.name}`;
    const subject = tomlString(toml, section, "subject");
    const body = read(tomlString(toml, section, "content_path"));
    // A sign-in email with no code or no link signs nobody in. Stop before it is sent anywhere.
    if (!subject.includes("{{ .Token }}")) throw new Error(`The ${template.name} subject has no {{ .Token }}`);
    // The file's opening comment names both, so look past comments.
    const shown = body.replace(/<!--[\s\S]*?-->/g, "");
    for (const part of ["{{ .Token }}", "{{ .ConfirmationURL }}"]) {
      if (!shown.includes(part)) throw new Error(`The ${template.name} template has no ${part}`);
    }
    settings[template.subject] = subject;
    settings[template.body] = body;
  }
  return settings;
}

/**
 * The file to send for a path config.toml gives: the club's own of the same name when the
 * checkout has one, and the core's when it does not. Both are paths from the repository's root.
 */
export function templateFile(path, exists) {
  const clubs = join("club/theme/emails", basename(path));
  return exists(clubs) ? clubs : path;
}

/**
 * A setting as it is compared: line endings as one kind, and no space at either end. The project
 * does not hand a template back byte for byte as it was sent (the first real run
 * sent both bodies and failed reading them back), and neither changes what a mail app shows.
 */
export function settled(value) {
  return typeof value === "string" ? value.replace(/\r\n?/g, "\n").trim() : value;
}

/** The names of the settings that are not yet what is wanted. */
export function differing(want, have) {
  return Object.keys(want).filter((key) => settled(have[key]) !== settled(want[key]));
}

/**
 * Where a setting the project has parts from the one that was sent, for the job's log: how long
 * each is and the first place they differ, with a little of each side. A template is no secret.
 */
export function whereTheyPart(key, want, have) {
  const sent = settled(want[key]);
  const got = settled(have[key]);
  if (typeof got !== "string") return `${key}: sent ${sent.length} characters, the project has ${got === undefined ? "no such setting" : JSON.stringify(got)}`;
  let at = 0;
  while (at < sent.length && at < got.length && sent[at] === got[at]) at += 1;
  const near = (text) => JSON.stringify(text.slice(Math.max(0, at - 20), at + 40));
  return `${key}: sent ${sent.length} characters, the project has ${got.length}; they part at ${at}: sent ${near(sent)}, has ${near(got)}`;
}

/**
 * Reads the project's settings, sends what differs, and reads again. Gives back what it changed.
 * Throws when the project cannot be read, refuses the change, or does not have it afterwards.
 */
export async function push({ want, ref, token, check = false, fetchImpl = fetch, say = console.log }) {
  const url = `https://api.supabase.com/v1/projects/${ref}/config/auth`;
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  const settings = async (what) => {
    const response = await fetchImpl(url, { headers });
    if (!response.ok) throw new Error(`Could not read the project's Auth settings ${what}: HTTP ${response.status}`);
    return response.json();
  };

  const changed = differing(want, await settings("before the change"));
  if (changed.length === 0) {
    say("The hosted project already has both sign-in emails as they are in the repository. Nothing sent.");
    return [];
  }
  if (check) {
    say(`These differ from the repository, and were left as they are (--check): ${changed.join(", ")}`);
    return changed;
  }
  const response = await fetchImpl(url, {
    method: "PATCH",
    headers,
    body: JSON.stringify(Object.fromEntries(changed.map((key) => [key, want[key]]))),
  });
  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 300);
    throw new Error(`The project refused the sign-in emails: HTTP ${response.status} ${detail}`.trim());
  }
  const after = await settings("after the change");
  const still = differing(want, after);
  if (still.length > 0) {
    // The change was accepted, so the project's emails are no longer what they were. Say exactly
    // how what it has differs, so the next person does not have to guess.
    throw new Error(`The project took the change, and what it has now is not what was sent. ${still.map((key) => whereTheyPart(key, want, after)).join(". ")}`);
  }
  say(`Sent to the hosted project: ${changed.join(", ")}`);
  return changed;
}

async function main() {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const token = process.env.SUPABASE_ACCESS_TOKEN;
  const ref = process.env.SUPABASE_PROJECT_REF;
  if (!token || !ref) throw new Error("Set SUPABASE_ACCESS_TOKEN and SUPABASE_PROJECT_REF.");
  const file = (path) => templateFile(path, (candidate) => existsSync(join(root, candidate)));
  const want = wanted(readFileSync(join(root, "supabase/config.toml"), "utf8"), (path) => readFileSync(join(root, file(path)), "utf8"));
  await push({ want, ref, token, check: process.argv.includes("--check") });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    // Node's "fetch failed" says nothing by itself; its cause says which host and why.
    const why = error.cause instanceof Error ? `: ${error.cause.message}` : "";
    console.error(`::error title=Sign-in emails not sent::${error.message}${why}`);
    process.exit(1);
  });
}
