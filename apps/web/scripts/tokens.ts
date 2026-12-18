// Turns design tokens into CSS custom properties. The tokens are design/design-system/tokens.json
// with a club's own colours in place of the core's where its theme has them (scripts/theme.ts,
// whose Vite plugin writes the file).
export interface Tokens {
  color: { tokens: { name: string; value: { dark: string; light: string } }[] };
  type: {
    families: Record<string, string>;
    groups: { family: string; styles: { name: string; fontSize: string; lineHeight: string; fontWeight: number }[] }[];
  };
  spacing: { tokens: { name: string; value: string }[] };
  radius: { tokens: { name: string; value: string }[] };
}

export function tokensToCss(tokens: Tokens): string {
  const decl = (name: string, value: string) => `  --${name}: ${value};`;
  const night = tokens.color.tokens.map((t) => decl(t.name, t.value.dark));
  const paper = tokens.color.tokens.map((t) => decl(t.name, t.value.light));
  const families = Object.entries(tokens.type.families).map(([name, stack]) => decl(`font-${name}`, stack));
  // Each type style is a `font` shorthand, used as `font: var(--type-body)`.
  const styles = tokens.type.groups.flatMap((g) =>
    g.styles.map((s) => decl(`type-${s.name}`, `${s.fontWeight} ${s.fontSize}/${s.lineHeight} var(--font-${g.family})`)),
  );
  const sizes = [...tokens.spacing.tokens, ...tokens.radius.tokens].map((t) => decl(t.name, t.value));

  return [
    "/* Generated from design/design-system/tokens.json and the club's theme by apps/web/scripts/theme.ts. Do not edit. */",
    ":root {",
    "  color-scheme: dark;",
    ...night,
    ...families,
    ...styles,
    ...sizes,
    "}",
    "",
    '[data-theme="light"] {',
    "  color-scheme: light;",
    ...paper,
    "}",
    "",
  ].join("\n");
}
