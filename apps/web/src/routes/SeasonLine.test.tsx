import { render, screen } from "@testing-library/react";
import { SeasonLine } from "./SeasonLine";

describe("a player's season in one line", () => {
  it("is the night table's shorthand on screen, and the words for a screen reader", () => {
    render(
      <a href="/season">
        <SeasonLine nights={3} wins={8} draws={5} losses={2} />
      </a>,
    );
    expect(screen.getByText("8W 5D 2L")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByText("8 won, 5 drawn, 2 lost")).toHaveClass("visually-hidden");
    expect(screen.getByRole("link")).toHaveTextContent(/^3 meetups · 8W 5D 2L/);
    expect(screen.getByRole("link")).toHaveAccessibleName("3 meetups · 8 won, 5 drawn, 2 lost");
  });

  it("says one night, not one nights", () => {
    render(<SeasonLine nights={1} wins={1} draws={0} losses={2} />);
    expect(screen.getByText("1 meetup")).toBeInTheDocument();
  });

  it("keeps each part whole if the line has to wrap", () => {
    const { container } = render(<SeasonLine nights={10} wins={10} draws={10} losses={10} />);
    const line = container.querySelector(".season-line")!;
    // The nights, and the shorthand: each a span of its own, which the stylesheet keeps on one line.
    expect([...line.children].map((part) => part.textContent)).toEqual(["10 meetups", "10W 10D 10L", "10 won, 10 drawn, 10 lost"]);
  });

  it("adds the section the player played in last, on a season with nights in sections", () => {
    const { container } = render(<SeasonLine nights={2} wins={1} draws={0} losses={1} section="Under 1000" />);
    expect(container.querySelector(".season-line")).toHaveTextContent(/^2 meetups · 1W 0D 1L.*· Last played in Under 1000$/);
    expect(screen.getByText("Last played in Under 1000").tagName).toBe("SPAN");
  });
});
