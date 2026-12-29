// @vitest-environment node
// public/_headers is read by Cloudflare Pages, not by the app, so nothing else would notice it
// broken: a header line that is not indented under a path is dropped without a word, and the
// site goes out with no frame protection. Neither the dev server nor the preview server applies
// the file, so the browser tests cannot see it either.
import { readFileSync } from "node:fs";

const text = readFileSync(new URL("../public/_headers", import.meta.url), "utf8");

interface Rule {
  /** The headers the rule adds, by name in lower case. */
  adds: Map<string, string>;
  /** The headers it takes away again, which an earlier rule added. */
  takesAway: Set<string>;
}

// Cloudflare's format: a path or an address at the start of a line, then under it "  Name: value"
// to add a header and "  ! Name" to take one away.
function parse(source: string): Map<string, Rule> {
  const rules = new Map<string, Rule>();
  let current: Rule | undefined;
  for (const line of source.split("\n")) {
    if (line.trim() === "" || line.trimStart().startsWith("#")) continue;
    if (!/^\s/.test(line)) {
      current = { adds: new Map(), takesAway: new Set() };
      rules.set(line.trim(), current);
      continue;
    }
    const [, gone] = /^\s+! ([A-Za-z-]+)\s*$/.exec(line) ?? [];
    if (gone && current) {
      current.takesAway.add(gone.toLowerCase());
      continue;
    }
    const [, name, value] = /^\s+([A-Za-z-]+):\s*(.+)$/.exec(line) ?? [];
    if (!name || !value || !current) throw new Error(`Not a header under a path: ${line}`);
    current.adds.set(name.toLowerCase(), value.trim());
  }
  return rules;
}

/**
 * The headers a host is sent, as Pages works them out: every rule that takes the host in, in the
 * file's order. A rule that starts with a slash is for every host; one that starts with https://
 * is for the hosts it names, each ":name" standing for one part between dots.
 */
function sentTo(rules: Map<string, Rule>, host: string): Map<string, string> {
  const sent = new Map<string, string>();
  for (const [where, rule] of rules) {
    if (!where.startsWith("/")) {
      const parts = where.slice("https://".length).split("/")[0]!.split(".");
      const pattern = parts.map((part) => (part.startsWith(":") ? "[^.]+" : part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))).join("\\.");
      if (!new RegExp(`^${pattern}$`).test(host)) continue;
    }
    for (const name of rule.takesAway) sent.delete(name);
    for (const [name, value] of rule.adds) sent.set(name, value);
  }
  return sent;
}

describe("public/_headers", () => {
  const rules = parse(text);
  const everywhere = rules.get("/*")?.adds;

  it("has one rule for every path, and after it one for each kind of address Cloudflare gives a project", () => {
    expect([...rules.keys()]).toEqual(["/*", "https://:project.pages.dev/*", "https://:version.:project.pages.dev/*"]);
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

  it("has a browser come straight back over https, for one day and for this host only", () => {
    // A browser keeps this for as long as it says and nothing takes it back sooner, so a longer
    // time, includeSubDomains or preload is a decision to make on purpose, here and in the file.
    expect(everywhere?.get("strict-transport-security")).toBe("max-age=86400");
  });

  it.each(["rookwood.example.com", "www.rookwood.example.com", "pages.dev.rookwood.example.com"])("sends that to a club's own address, %s", (host) => {
    expect(sentTo(rules, host).get("strict-transport-security")).toBe("max-age=86400");
  });

  it.each(["rookwood-chess.pages.dev", "demo.rookwood-chess.pages.dev", "a1b2c3d4.rookwood-chess.pages.dev", "claude-a-branch.rookwood-chess.pages.dev"])(
    "leaves it off %s, the demo's and the previews' kind of address, and takes nothing else away",
    (host) => {
      const sent = sentTo(rules, host);
      expect(sent.has("strict-transport-security")).toBe(false);
      expect([...sent.keys()].sort()).toEqual([...everywhere!.keys()].filter((name) => name !== "strict-transport-security").sort());
    },
  );

  it("takes a header away only below the rule that adds it, where Pages will have added it", () => {
    const order = [...rules.keys()];
    for (const [where, rule] of rules) {
      for (const name of rule.takesAway) {
        const added = order.findIndex((other) => rules.get(other)!.adds.has(name));
        expect(added, `${where} takes away ${name}`).toBeGreaterThanOrEqual(0);
        expect(added, `${where} takes away ${name}`).toBeLessThan(order.indexOf(where));
      }
    }
  });

  it("refuses a header line that is not under a path", () => {
    expect(() => parse("  X-Frame-Options: DENY\n")).toThrow("Not a header under a path");
    // "!Name", with no space, is not how Pages takes a header away.
    expect(() => parse("/*\n  !X-Frame-Options\n")).toThrow("Not a header under a path");
  });
});
