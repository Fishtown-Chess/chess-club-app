// @vitest-environment node
// The stylesheet is plain CSS with nothing checking it. A rule left open does not fail the build:
// the browser nests everything after it inside that rule, and those styles quietly stop applying.
// That is how the privacy page lost its layout once.
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

describe("styles.css", () => {
  it("closes every rule it opens", () => {
    let depth = 0;
    let deepest = 0;
    let lowest = 0;
    for (const char of css) {
      if (char === "{") depth += 1;
      if (char === "}") depth -= 1;
      deepest = Math.max(deepest, depth);
      lowest = Math.min(lowest, depth);
    }
    // The file is read from disk: a test runner hands back an empty string for an imported stylesheet.
    expect(css.length).toBeGreaterThan(1000);
    expect(lowest).toBe(0);
    expect(depth).toBe(0);
    // A rule inside an @media block is as deep as this file goes. Deeper means a brace is missing.
    expect(deepest).toBeLessThanOrEqual(2);
  });

  // Two pieces of work print: the door sheet, and the big screen with a night's page and
  // the season table. Each set the sheet's margins, and the later rule quietly moved the
  // door sheet away from the printed one a club keeps in its door kit.
  it("sets the sheet of paper once, for everything that prints", () => {
    const sheets = css.match(/@page[^{]*\{[^}]*\}/g) ?? [];
    expect(sheets.map((sheet) => sheet.replace(/\s+/g, " "))).toEqual(["@page { size: letter; margin: 0.75in; }"]);
  });

  // Rule 6 (design/design-system/README.md): nothing that carries meaning under 13px, every target
  // 48px. The card and the strip that say a player isn't on the list say it in their labels.
  it("keeps the not-on-the-list card's and strip's labels at 13px, and the strip a 48px target", () => {
    const rule = (selector: string) => {
      const found = new RegExp(`(?:^|\\})\\s*${selector.replace(/[.*]/g, "\\$&")}\\s*\\{([^}]*)\\}`).exec(css);
      expect(found, selector).not.toBeNull();
      return found![1]!;
    };
    expect(rule(".list-card-label")).toMatch(/font-size:\s*13px/);
    // The same words on another meetup's card.
    expect(rule(".meetup-standing")).toMatch(/font-size:\s*13px/);
    expect(rule(".list-strip-label")).toMatch(/font-size:\s*13px/);
    expect(rule(".list-strip a")).toMatch(/min-height:\s*48px/);
    // A new player's three steps say where they stand.
    expect(rule(".first-steps")).toMatch(/font-size:\s*13px/);
  });

  // The night form's Save bar is fixed at the foot of the screen. A field the keyboard moves
  // to under it was left there, as the browser scrolls only to a field off the screen:
  // the page keeps at least the bar's height, a 48px button and its padding, clear at its foot.
  it("keeps a field the keyboard moves to clear of the night form's Save bar", () => {
    const foot = /\.panel \.form-foot\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(foot).toMatch(/position:\s*sticky/);
    expect(foot).toMatch(/padding:\s*var\(--space-2\) 0/);
    const kept = /html:has\(\.panel \.form-foot\)\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(kept).toMatch(/scroll-padding-bottom:\s*calc\(var\(--demo-bar-height, 0px\) \+ 48px \+ 2 \* var\(--space-2\) \+ var\(--space-3\)\)/);
  });

  // The first circle of a row of faces is in front of its neighbours. That order has to stay
  // inside the row, or the circle is drawn over a tray opened on top of the page (seen on a phone:
  // one circle floating over "Who's coming").
  it("keeps a row of faces' stacking to itself, under any sheet or tray", () => {
    expect(/\.avatar-stack\s*\{([^}]*)\}/.exec(css)?.[1] ?? "").toMatch(/isolation:\s*isolate/);
  });

  // That sheet's printable width is a whole number of pixels. Columns whose gap is not (10mm is
  // 37.8) come to a sliver more than the sheet, and Chrome then lays the page out a pixel wider
  // than the paper and cuts that pixel off the right-hand edge of everything on it.
  it("keeps the gap between printed columns to a whole number of pixels", () => {
    const paper = css.slice(css.lastIndexOf("@media print"));
    const gaps = [...paper.matchAll(/column-gap:\s*([^;]+);/g)].map((gap) => gap[1]!.trim());
    expect(gaps.length).toBeGreaterThanOrEqual(2);
    for (const gap of gaps) {
      const [, size, unit] = /^([\d.]+)(pt|px)$/.exec(gap) ?? [];
      expect(unit, `column-gap: ${gap}`).toBeDefined();
      const pixels = Number(size) * (unit === "pt" ? 96 / 72 : 1);
      expect(Number.isInteger(pixels), `column-gap: ${gap} is ${pixels}px`).toBe(true);
    }
  });

  // The loading clock and a season's trophies rising in are the app's two animations, and nothing
  // moves under reduced motion. Every animation is set inside a no-preference block, so a still
  // clock and three trophies standing are the default.
  it("animates only the loading clock and the trophies' reveal, and only when motion is welcome", () => {
    const animated: string[] = [];
    for (const block of css.matchAll(/@media\s*\(prefers-reduced-motion:\s*no-preference\)\s*\{((?:[^{}]*\{[^}]*\})*)\s*\}/g)) {
      for (const rule of block[1]!.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
        if (/\banimation:/.test(rule[2]!)) animated.push(rule[1]!.trim());
      }
    }
    const everywhere = [...css.matchAll(/([^{}]+)\{[^{}]*\banimation:[^{}]*\}/g)].map((rule) => rule[1]!.trim());
    expect(everywhere).toEqual(animated);
    expect(animated.length).toBeGreaterThan(0);
    for (const selector of animated) expect(selector).toMatch(/^\.loading-clock|^\.podium-place\.rising$/);
    // The reveal plays once: only the clock loops.
    for (const rule of css.matchAll(/([^{}]+)\{[^{}]*\banimation:[^{};]*infinite[^{}]*\}/g)) expect(rule[1]!.trim()).toMatch(/^\.loading-clock/);
  });
});
