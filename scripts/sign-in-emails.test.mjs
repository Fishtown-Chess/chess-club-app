// Tests for scripts/sign-in-emails.mjs, with Node's own test runner: `pnpm test` runs them.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { differing, push, settled, templateFile, tomlString, wanted, whereTheyPart } from "./sign-in-emails.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const toml = readFileSync(join(root, "supabase/config.toml"), "utf8");
const read = (path) => readFileSync(join(root, path), "utf8");

const BODY = "<p>{{ .Token }}</p><a href=\"{{ .ConfirmationURL }}\">in</a>";
const SMALL = `
[auth.email.template.magic_link]
subject = "Code {{ .Token }}" # for an account
content_path = "./a.html"

[auth.email.template.confirmation]
subject = "New {{ .Token }}"
content_path = "./b.html"

[auth.sms]
subject = "not this one"
`;

/** A project that answers as the management API does, and remembers what it was sent. */
function project(have, { refuse = false, forget = false, unreadable = false } = {}) {
  const calls = [];
  const fetchImpl = (url, init = {}) => {
    calls.push({ url, ...init });
    if (unreadable) return Promise.resolve(new Response("no", { status: 401 }));
    if (init.method === "PATCH") {
      if (refuse) return Promise.resolve(new Response("bad template", { status: 400 }));
      if (!forget) Object.assign(have, JSON.parse(init.body));
      return Promise.resolve(Response.json(have));
    }
    return Promise.resolve(Response.json(have));
  };
  return { calls, fetchImpl, have };
}

const quiet = () => {};

test("reads a quoted value from its own section of config.toml, and nothing from the next", () => {
  assert.equal(tomlString(SMALL, "auth.email.template.magic_link", "subject"), "Code {{ .Token }}");
  assert.equal(tomlString(SMALL, "auth.email.template.confirmation", "content_path"), "./b.html");
  assert.throws(() => tomlString(SMALL, "auth.email.template.invite", "subject"), /no \[auth\.email\.template\.invite\]/);
  assert.throws(() => tomlString(SMALL, "auth.email.template.confirmation", "sender"), /no sender under/);
});

test("wants the repository's own subjects and files, both with the code and the link", () => {
  const want = wanted(toml, read);
  assert.deepEqual(Object.keys(want).sort(), [
    "mailer_subjects_confirmation",
    "mailer_subjects_magic_link",
    "mailer_templates_confirmation_content",
    "mailer_templates_magic_link_content",
  ]);
  assert.equal(want.mailer_subjects_magic_link, "Your sign-in code is {{ .Token }}");
  assert.equal(want.mailer_subjects_confirmation, "Your sign-in code is {{ .Token }}");
  assert.equal(want.mailer_templates_magic_link_content, read("./supabase/templates/magic_link.html"));
  assert.equal(want.mailer_templates_confirmation_content, read("./supabase/templates/confirmation.html"));
});

test("sends a club's own template of the same name when the checkout has one, and the core's when not", () => {
  const has = (...files) => (path) => files.includes(path);
  assert.equal(templateFile("./supabase/templates/magic_link.html", has()), "./supabase/templates/magic_link.html");
  assert.equal(templateFile("./supabase/templates/magic_link.html", has("club/theme/emails/magic_link.html")), "club/theme/emails/magic_link.html");
  // One of its own and one of the core's is fine: each is looked for by its own name.
  assert.equal(templateFile("./supabase/templates/confirmation.html", has("club/theme/emails/magic_link.html")), "./supabase/templates/confirmation.html");
});

test("the core's own templates name no club, and a club's in this checkout would sign people in too", () => {
  for (const name of ["magic_link", "confirmation"]) {
    const core = read(`./supabase/templates/${name}.html`);
    assert.match(core, />Chess Club<\/p>/);
    assert.match(core, />See you at the board\.<\/p>/);
  }
  const exists = (path) => existsSync(join(root, path));
  // Whatever would be sent from here has the code and the link, or this throws.
  wanted(toml, (path) => read(templateFile(path, exists)));
});

test("stops before sending a template with no code or no link, or a subject with no code", () => {
  assert.throws(() => wanted(SMALL, () => "<p>{{ .Token }}</p>"), /magic_link template has no \{\{ \.ConfirmationURL \}\}/);
  assert.throws(() => wanted(SMALL, () => "<a href=\"{{ .ConfirmationURL }}\">in</a>"), /has no \{\{ \.Token \}\}/);
  assert.throws(() => wanted(SMALL.replace("Code {{ .Token }}", "Code"), () => BODY), /magic_link subject has no \{\{ \.Token \}\}/);
  // A comment that names them is not the email having them.
  assert.throws(() => wanted(SMALL, () => "<!-- {{ .Token }} {{ .ConfirmationURL }} --><p>{{ .Token }}</p>"), /has no \{\{ \.ConfirmationURL \}\}/);
});

test("sends only the settings that differ, and only those four names", async () => {
  const want = wanted(SMALL, () => BODY);
  const hosted = project({ site_url: "https://club.example", mailer_subjects_magic_link: "Code {{ .Token }}", mailer_templates_magic_link_content: "<h2>old</h2>" });
  const changed = await push({ want, ref: "abc", token: "t", fetchImpl: hosted.fetchImpl, say: quiet });
  assert.deepEqual(changed, ["mailer_templates_magic_link_content", "mailer_subjects_confirmation", "mailer_templates_confirmation_content"]);
  const patch = hosted.calls.find((call) => call.method === "PATCH");
  assert.equal(patch.url, "https://api.supabase.com/v1/projects/abc/config/auth");
  assert.equal(patch.headers.Authorization, "Bearer t");
  assert.deepEqual(Object.keys(JSON.parse(patch.body)), changed);
  // Read, sent, read again; and the rest of the settings are as they were.
  assert.deepEqual(hosted.calls.map((call) => call.method ?? "GET"), ["GET", "PATCH", "GET"]);
  assert.equal(hosted.have.site_url, "https://club.example");
  assert.deepEqual(differing(want, hosted.have), []);
});

test("sends nothing when the project already has them", async () => {
  const want = wanted(SMALL, () => BODY);
  const hosted = project({ ...want });
  const said = [];
  assert.deepEqual(await push({ want, ref: "abc", token: "t", fetchImpl: hosted.fetchImpl, say: (line) => said.push(line) }), []);
  assert.equal(hosted.calls.length, 1);
  assert.match(said[0], /Nothing sent/);
});

test("with --check says what differs and changes nothing", async () => {
  const want = wanted(SMALL, () => BODY);
  const hosted = project({});
  const changed = await push({ want, ref: "abc", token: "t", check: true, fetchImpl: hosted.fetchImpl, say: quiet });
  assert.equal(changed.length, 4);
  assert.equal(hosted.calls.length, 1);
  assert.deepEqual(hosted.have, {});
});

test("fails when the project cannot be read, refuses the change, or does not keep it", async () => {
  const want = wanted(SMALL, () => BODY);
  const args = { want, ref: "abc", token: "t", say: quiet };
  await assert.rejects(push({ ...args, fetchImpl: project({}, { unreadable: true }).fetchImpl }), /Could not read the project's Auth settings before the change: HTTP 401/);
  await assert.rejects(push({ ...args, fetchImpl: project({}, { refuse: true }).fetchImpl }), /refused the sign-in emails: HTTP 400 bad template/);
  await assert.rejects(
    push({ ...args, fetchImpl: project({}, { forget: true }).fetchImpl }),
    /took the change, and what it has now is not what was sent\. mailer_subjects_magic_link: sent 17 characters, the project has no such setting/,
  );
});

// The first real run: both bodies were sent, accepted, and read back not quite as sent.
test("does not count line endings or space at either end as a difference", async () => {
  const want = wanted(SMALL, () => `${BODY}\n`);
  assert.equal(settled(" a\r\nb\n"), "a\nb");
  assert.equal(settled(undefined), undefined);
  // The project keeps what it is sent with Windows line endings and no last newline.
  const stored = Object.fromEntries(Object.entries(want).map(([key, value]) => [key, value.trim().replace(/\n/g, "\r\n")]));
  assert.deepEqual(differing(want, stored), []);
  const hosted = project(stored);
  assert.deepEqual(await push({ want, ref: "abc", token: "t", fetchImpl: hosted.fetchImpl, say: quiet }), []);
  assert.equal(hosted.calls.length, 1);
});

test("says where what the project has parts from what was sent", async () => {
  const want = { mailer_templates_magic_link_content: "<p>one</p>\n<!-- note -->\n<p>{{ .Token }}</p>" };
  const have = { mailer_templates_magic_link_content: "<p>one</p>\n<p>{{ .Token }}</p>" };
  assert.equal(
    whereTheyPart("mailer_templates_magic_link_content", want, have),
    'mailer_templates_magic_link_content: sent 44 characters, the project has 30; they part at 12: sent "<p>one</p>\\n<!-- note -->\\n<p>{{ .Token }}</p>", has "<p>one</p>\\n<p>{{ .Token }}</p>"',
  );
  // A project that changes what it is sent: the failure carries the same line.
  const hosted = project({});
  const fetchImpl = (url, init = {}) => {
    if (init.method === "PATCH") {
      Object.assign(hosted.have, have);
      return Promise.resolve(Response.json(hosted.have));
    }
    return Promise.resolve(Response.json(hosted.have));
  };
  await assert.rejects(push({ want, ref: "abc", token: "t", fetchImpl, say: quiet }), /they part at 12: sent "<p>one/);
});
