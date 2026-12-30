// @vitest-environment node
import { readFileSync } from "node:fs";
import { tokensToCss } from "./tokens";

const real = JSON.parse(
  readFileSync(new URL("../../../design/design-system/tokens.json", import.meta.url), "utf8"),
) as Parameters<typeof tokensToCss>[0];

describe("tokensToCss", () => {
  const css = tokensToCss(real);
  const [night = "", paper = ""] = css.split('[data-theme="light"]');

  it("puts Night colors on :root and Paper colors under data-theme=light", () => {
    const ground = real.color.tokens.find((t) => t.name === "ground")!.value;
    const text = real.color.tokens.find((t) => t.name === "text")!.value;
    expect(ground.dark).not.toBe(ground.light);
    expect(night).toContain(`--ground: ${ground.dark};`);
    expect(night).toContain(`--text: ${text.dark};`);
    expect(paper).toContain(`--ground: ${ground.light};`);
    expect(paper).toContain(`--text: ${text.light};`);
  });

  it("emits every color token in both themes", () => {
    for (const t of real.color.tokens) {
      expect(night).toContain(`--${t.name}:`);
      expect(paper).toContain(`--${t.name}:`);
    }
  });

  it("keeps each trophy's metal at 3:1 or more against the ground it stands on, in both themes", () => {
    // WCAG's contrast ratio between two colours written as #RRGGBB.
    const luminance = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((at) => {
        const channel = parseInt(hex.slice(at, at + 2), 16) / 255;
        return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      }) as [number, number, number];
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrast = (one: string, other: string) => {
      const [light, dark] = [luminance(one), luminance(other)].sort((a, b) => b - a) as [number, number];
      return (light + 0.05) / (dark + 0.05);
    };
    const value = (name: string) => real.color.tokens.find((t) => t.name === name)!.value;
    for (const metal of ["gold", "silver", "bronze"]) {
      for (const ground of ["ground", "ground-raised"]) {
        expect(contrast(value(metal).dark, value(ground).dark)).toBeGreaterThanOrEqual(3);
        expect(contrast(value(metal).light, value(ground).light)).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it("builds type styles as font shorthands on the right family", () => {
    expect(css).toContain("--font-display: ");
    expect(css).toContain("--type-display-l: 400 44px/48px var(--font-display);");
    expect(css).toContain("--type-body: 400 16px/26px var(--font-sans);");
    expect(css).toContain("--type-label: 500 12px/16px var(--font-mono);");
  });

  it("includes spacing and radius", () => {
    expect(css).toContain("--space-3: 16px;");
    expect(css).toContain("--radius-sm: 4px;");
  });

  it("follows a changed token value", () => {
    const changed = structuredClone(real);
    changed.color.tokens[0]!.value.dark = "#000000";
    expect(tokensToCss(changed)).toContain(`--${changed.color.tokens[0]!.name}: #000000;`);
  });
});
