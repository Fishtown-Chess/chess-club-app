import { render, screen } from "@testing-library/react";
import type { NightPoint } from "../profile/trend";
import { RatingTrend } from "./RatingTrend";

const NOW = new Date("2026-11-20T12:00:00Z");
const nights: NightPoint[] = [
  { night: { id: "e1", name: "Night 1", startsAt: "2026-10-30T23:00:00Z" }, rating: 400 },
  { night: { id: "e2", name: "Night 2", startsAt: "2026-11-06T23:00:00Z" }, rating: 420 },
  { night: { id: "e3", name: "Night 3", startsAt: "2026-11-13T23:00:00Z" }, rating: 410 },
  { night: { id: "e4", name: "Night 4", startsAt: "2026-11-20T00:00:00Z" }, rating: 415 },
];

describe("the rating, night by night", () => {
  it("is a picture with words for anyone who cannot see it", () => {
    render(<RatingTrend nights={nights} now={NOW} />);
    expect(screen.getByRole("img", { name: "Rating over your last 4 meetups, from 400 to 415." })).toBeInTheDocument();
  });

  it("names the player on someone else's card", () => {
    render(<RatingTrend nights={nights} name="Eli Ruiz" now={NOW} />);
    expect(screen.getByRole("img", { name: "Eli Ruiz's rating over their last 4 meetups, from 400 to 415." })).toBeInTheDocument();
  });

  it("joins one point per night, oldest at the left, the highest at the top, in a drawing that stretches to the card", () => {
    const { container } = render(<RatingTrend nights={nights} now={NOW} />);
    const svg = container.querySelector("svg")!;
    expect(svg).toHaveAttribute("viewBox", "0 0 100 100");
    expect(svg).toHaveAttribute("preserveAspectRatio", "none");
    const points = container.querySelector("polyline")!.getAttribute("points")!.split(" ");
    expect(points).toEqual(["0,100", "33.33,0", "66.67,50", "100,25"]);
  });

  it("has a dot for every night, larger at each end", () => {
    const { container } = render(<RatingTrend nights={nights} now={NOW} />);
    const dot = (line: Element) => [line.getAttribute("x1"), line.getAttribute("y1")];
    expect([...container.querySelectorAll("line.rating-trend-end")].map(dot)).toEqual([
      ["0", "100"],
      ["100", "25"],
    ]);
    expect([...container.querySelectorAll("line.rating-trend-dot")].map(dot)).toEqual([
      ["33.33", "0"],
      ["66.67", "50"],
    ]);
  });

  it("has the lowest and highest at its side and the first and last days under it, for the eye only", () => {
    const { container } = render(<RatingTrend nights={nights} now={NOW} />);
    expect(container.querySelector(".trend-high")).toHaveTextContent("420");
    expect(container.querySelector(".trend-low")).toHaveTextContent("400");
    expect(container.querySelector(".trend-days")).toHaveTextContent(/Oct 30.*Nov 19/);
    for (const figure of container.querySelectorAll(".trend-high, .trend-low, .trend-days")) expect(figure).toHaveAttribute("aria-hidden", "true");
  });

  it("says when it starts, with fewer than two nights", () => {
    const { container } = render(<RatingTrend nights={nights.slice(0, 1)} now={NOW} />);
    expect(container.querySelector("svg")).toBeNull();
    expect(screen.getByText("The line starts after your second meetup.")).toBeInTheDocument();
  });
});
