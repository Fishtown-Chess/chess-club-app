// @vitest-environment node
// public/_headers is read by Cloudflare Pages, not by the app, so nothing else would notice it
// broken: a header line that is not indented under a path is dropped without a word, and the
// site goes out with no frame protection. Neither the dev server nor the preview server applies
// the file, so the browser tests cannot see it either.
import { readFileSync } from "node:fs";

const text = readFileSync(new URL("../public/_headers", import.meta.url), "utf8");

// Cloudflare's format: a path at the start of a line, then "  Name: value" lines under it.
function parse(source: string): Map<string, Map<string, string>> {
  const rules = new Map<string, Map<string, string>>();
  let current: Map<string, string> | undefined;
  for (const line of source.split("\n")) {
    if (line.trim() === "" || line.trimStart().startsWith("#")) continue;
    if (!/^\s/.test(line)) {
      current = new Map();
      rules.set(line.trim(), current);
      continue;
    }
    const [, name, value] = /^\s+([A-Za-z-]+):\s*(.+)$/.exec(line) ?? [];
    if (!name || !value || !current) throw new Error(`Not a header under a path: ${line}`);
    current.set(name.toLowerCase(), value.trim());
  }
  return rules;
}

describe("public/_headers", () => {
  const rules = parse(text);
  const everywhere = rules.get("/*");

  it("has one rule, for every path", () => {
    expect([...rules.keys()]).toEqual(["/*"]);
  });

  it("lets no other site show the app in a frame", () => {
    expect(everywhere?.get("content-security-policy")).toBe("frame-ancestors 'none'");
    // For browsers that predate frame-ancestors.
    expect(everywhere?.get("x-frame-options")).toBe("DENY");
  });

  it("serves each file only as the type it is", () => {
    expect(everywhere?.get("x-content-type-options")).toBe("nosniff");
  });

  it("tells other sites which site a visitor came from, never the page", () => {
    expect(everywhere?.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
  });

  it("asks for no camera, microphone or location", () => {
    expect(everywhere?.get("permissions-policy")).toBe("camera=(), microphone=(), geolocation=()");
  });

  it("refuses a header line that is not under a path", () => {
    expect(() => parse("  X-Frame-Options: DENY\n")).toThrow("Not a header under a path");
  });
});
