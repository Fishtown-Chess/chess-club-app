/**
 * A club's look, as its theme.json has it. The core's plain one is src/club-defaults/theme/theme.json;
 * a club's own is club/theme/theme.json at the top of the repository (scripts/theme.ts says what the
 * build does with each part).
 */
export interface Theme {
  /** The club's name: the page's title until the app is running, and the label on the door sheet. */
  name: string;
  /** The site's front door, which the door code holds and the sitemap is written for: https, the host, and nothing after the slash. */
  address: string;
  /** Colours of the palette this club changes, by token name. One it leaves out keeps the core's. */
  colors: Record<string, { dark: string; light: string }>;
}
