import { afterEach, describe, expect, it } from "vitest";
import { countPageView, pathForCounting, referrerForCounting, startPageViews } from "./page-views";

const ENDPOINT = "https://example.goatcounter.com/count";
const HERE = "https://rookwood.example.com/";

describe("page views", () => {
  afterEach(() => startPageViews(undefined));

  it("counts a path with every id taken out, and no query or fragment", () => {
    expect(pathForCounting("/")).toBe("/");
    expect(pathForCounting("/season")).toBe("/season");
    expect(pathForCounting("/nights")).toBe("/nights");
    expect(pathForCounting("/nights/7c2e1f3a-9b1d-4c5e-8f60-1a2b3c4d5e6f")).toBe("/nights/:id");
    expect(pathForCounting("/nights/7c2e1f3a-9b1d-4c5e-8f60-1a2b3c4d5e6f/big-screen")).toBe("/nights/:id/big-screen");
    expect(pathForCounting("/players/0b9d6f0e-1111-4222-8333-444455556666")).toBe("/players/:id");
    expect(pathForCounting("/season/2026-winter/ladder")).toBe("/season/:id/ladder");
    expect(pathForCounting("/organize/nights/new")).toBe("/organize/nights/new");
    expect(pathForCounting("/organize/nights/7c2e1f3a-9b1d-4c5e-8f60-1a2b3c4d5e6f/edit")).toBe("/organize/nights/:id/edit");
    expect(pathForCounting("/organize/seasons/7c2e1f3a-9b1d-4c5e-8f60-1a2b3c4d5e6f")).toBe("/organize/seasons/:id");
    // A post's address names the post, not a person, so it is counted as it is.
    expect(pathForCounting("/blog")).toBe("/blog");
    expect(pathForCounting("/blog/our-first-meetup")).toBe("/blog/our-first-meetup");
    // A link's secret never leaves the browser.
    expect(pathForCounting("/unsubscribe?token=abc123")).toBe("/unsubscribe");
    expect(pathForCounting("/sign-in#access_token=xyz")).toBe("/sign-in");
  });

  it("says where a visitor came from only for another site, and without that address's query", () => {
    expect(referrerForCounting("https://www.instagram.com/rookwoodchess/?igsh=abc", HERE)).toBe("https://www.instagram.com/rookwoodchess/");
    expect(referrerForCounting("https://rookwood.example.com/season", HERE)).toBe("");
    expect(referrerForCounting("", HERE)).toBe("");
    expect(referrerForCounting("not an address", HERE)).toBe("");
  });

  it("sends nothing until it is given the club's address, and nothing to one that is not https", () => {
    const sent: string[] = [];
    countPageView("/", "", HERE);
    startPageViews("http://plain.example/count", (url) => sent.push(url));
    countPageView("/", "", HERE);
    startPageViews("", (url) => sent.push(url));
    countPageView("/", "", HERE);
    expect(sent).toEqual([]);
  });

  it("sends one request a screen: the path, and for the first screen where the visitor came from", () => {
    const sent: URL[] = [];
    startPageViews(ENDPOINT, (url) => sent.push(new URL(url)));
    countPageView("/", "https://www.instagram.com/rookwoodchess/", HERE);
    countPageView("/sign-in", "https://www.instagram.com/rookwoodchess/", HERE);
    expect(sent.map((url) => `${url.origin}${url.pathname}`)).toEqual([ENDPOINT, ENDPOINT]);
    expect(sent.map((url) => url.searchParams.get("p"))).toEqual(["/", "/sign-in"]);
    expect(sent.map((url) => url.searchParams.get("r"))).toEqual(["https://www.instagram.com/rookwoodchess/", null]);
    // Nothing else about the screen or the person: the path, the referrer and a cache-buster.
    expect(sent.flatMap((url) => [...url.searchParams.keys()]).sort()).toEqual(["p", "p", "r", "rnd", "rnd"]);
  });

  it("counts the same screen once when it is drawn twice in a row", () => {
    const sent: string[] = [];
    startPageViews(ENDPOINT, (url) => sent.push(url));
    countPageView("/nights/7c2e1f3a-9b1d-4c5e-8f60-1a2b3c4d5e6f", "", HERE);
    countPageView("/nights/7c2e1f3a-9b1d-4c5e-8f60-1a2b3c4d5e6f", "", HERE);
    countPageView("/nights", "", HERE);
    expect(sent).toHaveLength(2);
  });
});
