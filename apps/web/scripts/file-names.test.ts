// @vitest-environment node
// A Mac's disk does not tell capitals apart, and CI's Linux does. So two files whose names differ
// only in capitals work in CI and break on a Mac: `menu/menu.ts` beside `menu/Menu.tsx` made
// `import "./menu/Menu"` load menu.ts there, and the app did not build. This walks the
// repository and fails on either kind of clash, so CI catches one before a Mac pulls it.
import { readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const SKIP = new Set([".git", "node_modules", "dist", "coverage", "playwright-report", "test-results", ".claude"]);
/** Files an import can name without its extension, so `Menu` may mean menu.ts or Menu.tsx. */
const CODE = /\.(ts|tsx|js|jsx|mjs|mts|cjs|cts)$/;

function walk(dir: string, found: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, found);
    else found.push(relative(ROOT, path));
  }
  return found;
}

/** The groups of paths that are one path once capitals are ignored, and are not all the same path. */
function clashes(paths: string[], key: (path: string) => string): string[][] {
  const groups = new Map<string, Set<string>>();
  for (const path of paths) groups.set(key(path), (groups.get(key(path)) ?? new Set()).add(path));
  return [...groups.values()].filter((group) => group.size > 1).map((group) => [...group].sort());
}

const files = walk(ROOT);

describe("file names a Mac can tell apart", () => {
  it("finds the repository's files", () => {
    expect(files).toContain(join("apps", "web", "src", "App.tsx"));
  });

  it("has no two paths that differ only in capitals", () => {
    expect(clashes(files, (path) => path.toLowerCase())).toEqual([]);
  });

  it("has no two code files an import could mix up, the same name but for capitals and the extension", () => {
    const code = files.filter((path) => CODE.test(path));
    const byImport = clashes(code, (path) => path.replace(CODE, "").toLowerCase());
    // The same name in the same capitals with two extensions (a.ts and a.tsx) is not a capitals clash.
    expect(byImport.filter((group) => new Set(group.map((path) => path.replace(CODE, ""))).size > 1)).toEqual([]);
  });
});
