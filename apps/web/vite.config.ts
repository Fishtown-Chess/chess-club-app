/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { blogPosts } from "./scripts/posts.ts";
import { siteFiles } from "./scripts/site-files.ts";
import { clubTheme } from "./scripts/theme.ts";

// Builds to static files in apps/web/dist, which is what Cloudflare Pages serves.
export default defineConfig({
  plugins: [
    react(),
    // A blog post's Markdown file, in club/posts, becomes a module holding the post.
    blogPosts(),
    // What the host and a search engine read: which addresses are real, the page for one that is
    // not, robots.txt and the sitemap. Before the club's theme, whose public files are copied last.
    siteFiles(),
    // The design tokens as CSS, the page's title and status bar colour, and the mark and icons:
    // a club's own from club/theme when the checkout has one, the core's plain ones when not.
    clubTheme(fileURLToPath(new URL("./src/tokens.css", import.meta.url))),
  ],
  // "@club/..." is a club's own file when it is there and the core's default when not: the "paths"
  // line of tsconfig.json says which, and this has Vite and Vitest read it.
  resolve: { tsconfigPaths: true },
  build: {
    outDir: "dist",
    sourcemap: true,
  },
  test: {
    // The tests are written against the core's made-up club, whether or not a club's own files are
    // in the checkout, so the demo's club is always the default here. A club pins its own beside
    // it, in club/demo.
    alias: [{ find: /^@club\/demo\/(.*)$/, replacement: fileURLToPath(new URL("./src/club-defaults/demo/$1", import.meta.url)) }],
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test-setup.ts"],
    // The app's tests and its scripts', and a club's tests of its own files when the checkout has them.
    include: ["src/**/*.test.{ts,tsx}", "scripts/**/*.test.ts", "../../club/**/*.test.ts"],
  },
});
