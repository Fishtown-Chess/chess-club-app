// Checks the Markdown in the repository for the two kinds of drift that are cheap to catch:
//
//   1. a relative link, or a link's #anchor, that points at nothing (a file moved, a heading renamed);
//   2. in a folder of numbered files (0001-a-name.md) with a README, a file its README does not link.
//
// Run with `pnpm docs:check`; `pnpm check` and CI run it too. It reads only files git tracks.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, normalize, relative } from "node:path";

const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
const tracked = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "*.md"], {
  cwd: root,
  encoding: "utf8",
})
  .split("\0")
  .filter((file) => file && existsSync(join(root, file)))
  // A blog post's links are addresses on the club's site ("/faq"), not files here.
  // The build checks where they may point (apps/web/scripts/posts.ts).
  .filter((file) => !file.startsWith("club/posts/"));

const problems = [];

/** Markdown with fenced code blocks and inline code taken out, so examples are not read as links. */
function prose(text) {
  return text.replace(/^(```|~~~)[\s\S]*?^\1/gm, "").replace(/`[^`\n]*`/g, "");
}

/** GitHub's anchor for each heading in a file: lower case, punctuation dropped, spaces to hyphens. */
const anchorCache = new Map();
function anchorsOf(file) {
  if (anchorCache.has(file)) return anchorCache.get(file);
  const seen = new Map();
  const anchors = new Set();
  for (const line of prose(readFileSync(file, "utf8")).split("\n")) {
    const heading = /^#{1,6}\s+(.*?)\s*#*\s*$/.exec(line);
    if (!heading) continue;
    const base = heading[1]
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s_-]/gu, "")
      .replace(/\s/g, "-");
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    anchors.add(count === 0 ? base : `${base}-${count}`);
  }
  // Explicit <a id="..."> or name="..." targets count too.
  for (const match of readFileSync(file, "utf8").matchAll(/<a\s+(?:id|name)="([^"]+)"/g)) anchors.add(match[1]);
  anchorCache.set(file, anchors);
  return anchors;
}

for (const file of tracked) {
  const path = join(root, file);
  const text = prose(readFileSync(path, "utf8"));
  for (const match of text.matchAll(/!?\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)) {
    const target = match[1];
    if (/^[a-z][a-z0-9+.-]*:/i.test(target)) continue; // https:, mailto:, and the like
    const [pathPart, anchor] = target.split("#");
    const resolved = pathPart ? normalize(join(dirname(path), decodeURI(pathPart))) : path;
    if (!existsSync(resolved)) {
      problems.push(`${file}: link to ${target}: no such file`);
      continue;
    }
    if (anchor && resolved.endsWith(".md") && statSync(resolved).isFile() && !anchorsOf(resolved).has(anchor)) {
      problems.push(`${file}: link to ${target}: no heading with that anchor in ${relative(root, resolved)}`);
    }
  }
}

// A folder of numbered files is a log, and its README is the index: every file but the template is linked there.
const numbered = tracked.filter((file) => /(^|\/)\d{4}-[^/]*\.md$/.test(file) && !file.endsWith("/0000-template.md"));
for (const file of numbered) {
  const readme = join(dirname(file), "README.md");
  if (!tracked.includes(readme)) continue;
  const name = file.slice(dirname(file).length + 1);
  if (!readFileSync(join(root, readme), "utf8").includes(`](${name})`)) problems.push(`${readme}: ${name} is not in the index`);
}

if (problems.length > 0) {
  console.error(`Docs check found ${problems.length} problem${problems.length === 1 ? "" : "s"}:\n`);
  for (const problem of problems) console.error(`  ${problem}`);
  process.exit(1);
}
console.log(`Docs check: ${tracked.length} Markdown files, every relative link resolves.`);
