// What the meetup rooms' Worker must keep saying about its logs, with Node's own test runner:
// `pnpm test` runs it. A WebSocket carries the member's sign-in token in a header that Cloudflare's
// record of each request does not hide, so those records stay off.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const config = JSON.parse(readFileSync(join(root, "apps/room/wrangler.jsonc"), "utf8").replace(/^\s*\/\/.*$/gm, ""));

test("the Worker keeps no record of each request, which would hold a member's sign-in token", () => {
  assert.equal(config.observability?.logs?.invocation_logs, false);
});

test("the Worker still keeps its own lines", () => {
  assert.equal(config.observability?.logs?.enabled, true);
});
