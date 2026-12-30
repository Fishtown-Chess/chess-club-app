// @vitest-environment node
// A club's theme changes the name on the page, the status bar colour and any colours of the palette
// it names, and nothing else. The core's own theme is plain and must stay so: it names no club.
import { coreTokens, defaultTheme, readTheme, themeColor, themedPage, themedTokens } from "./theme.ts";
import { tokensToCss } from "./tokens.ts";

const tokens = coreTokens();

describe("the core's theme", () => {
  it("is plain: a generic name, a stand-in address, and the palette as the tokens have it", () => {
    const plain = defaultTheme();
    expect(plain).toEqual({ name: "Chess Club", address: "https://example.com/", colors: {} });
    expect(themedTokens(tokens, plain)).toEqual(tokens);
  });

  it("has a palette without a tint: every colour but the reds and the three trophy metals is a grey", () => {
    for (const token of tokens.color.tokens) {
      if (token.name.startsWith("red") || ["gold", "silver", "bronze"].includes(token.name)) continue;
      for (const value of [token.value.dark, token.value.light]) {
        expect(value, token.name).toMatch(/^#([0-9A-F]{2})\1\1$/);
      }
    }
  });
});

describe("a club's theme", () => {
  const club = {
    name: "Riverside <Chess> & Co",
    address: "https://riverside.example/",
    colors: { ground: { dark: "#101820", light: "#F0E8D8" } },
  };

  it("changes the colours it names and keeps the rest", () => {
    const themed = themedTokens(tokens, club);
    expect(themeColor(themed, "ground", "dark")).toBe("#101820");
    expect(themeColor(themed, "ground", "light")).toBe("#F0E8D8");
    expect(themeColor(themed, "text", "dark")).toBe(themeColor(tokens, "text", "dark"));
    const css = tokensToCss(themed);
    expect(css).toContain("--ground: #101820;");
    expect(css).toContain("--ground: #F0E8D8;");
    // Nothing but colours moves: type, spacing and radii are the app's.
    expect(themed.type).toEqual(tokens.type);
    expect(themed.spacing).toEqual(tokens.spacing);
  });

  it("refuses a colour the palette does not have, by name", () => {
    expect(() => themedTokens(tokens, { ...club, colors: { grund: { dark: "#000000", light: "#FFFFFF" } } })).toThrow(/"grund"/);
    expect(() => themeColor(tokens, "grund", "dark")).toThrow(/"grund"/);
  });

  it("puts its name in the page's title and its ground in the status bar colour", () => {
    const html = '<head><meta name="theme-color" content="#121212" />\n<title>Chess Club</title></head>';
    expect(themedPage(html, club, "#101820")).toBe(
      '<head><meta name="theme-color" content="#101820" />\n<title>Riverside &lt;Chess&gt; &amp; Co</title></head>',
    );
  });

  it("stops the build when the page has no title or colour to set, rather than shipping the core's", () => {
    expect(() => themedPage("<head></head>", club, "#101820")).toThrow(/index.html/);
  });

  it("is what this checkout builds with: its address is a front door and its colours are in the palette", () => {
    const theme = readTheme();
    expect(theme.name.trim()).not.toBe("");
    expect(new URL(theme.address).pathname).toBe("/");
    expect(() => themedTokens(tokens, theme)).not.toThrow();
  });
});
