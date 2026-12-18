// The freshness line by itself: what it says, and how "Live" and "Look again"
// are drawn. What a screen does with it is in Tonight.test.tsx and OrganizeNight.test.tsx.
import { act, fireEvent, render, screen } from "@testing-library/react";
import { Updated } from "./Updated";

const NOW = 1_800_000_000_000;

function show(props: Partial<Parameters<typeof Updated>[0]> = {}) {
  const lookAgain = vi.fn(() => Promise.resolve());
  render(<Updated updatedAt={NOW - 40_000} stale={false} now={NOW} lookAgain={lookAgain} {...props} />);
  return lookAgain;
}

describe("the freshness line", () => {
  it("draws Look again as an icon, with its words for a screen reader and on hover", () => {
    const lookAgain = show();
    expect(screen.getByText("Updated 40 seconds ago")).not.toHaveClass("updated-live");
    const button = screen.getByRole("button", { name: "Look again" });
    expect(button).toHaveAttribute("title", "Look again");
    // The icon is for the eye: the words are the button's only text.
    expect(button.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    expect(button).toHaveTextContent(/^Look again$/);
    fireEvent.click(button);
    expect(lookAgain).toHaveBeenCalledTimes(1);
  });

  it("says Looking while it looks, and takes no tap", async () => {
    let done = () => {};
    const lookAgain = vi.fn(() => new Promise<void>((resolve) => (done = resolve)));
    show({ lookAgain });
    fireEvent.click(screen.getByRole("button", { name: "Look again" }));
    const looking = screen.getByRole("button", { name: "Looking" });
    expect(looking).toBeDisabled();
    expect(looking).toHaveAttribute("title", "Looking");
    fireEvent.click(looking);
    expect(lookAgain).toHaveBeenCalledTimes(1);
    await act(async () => {
      done();
      await Promise.resolve();
    });
    expect(screen.getByRole("button", { name: "Look again" })).toBeEnabled();
  });

  it("says Live with the red dot while the channel is joined and the last look worked", () => {
    show({ live: true });
    expect(screen.getByText("Live")).toHaveClass("updated-live");
  });

  it("gives the age with no dot when the last look failed, joined or not", () => {
    show({ live: true, stale: true, saysStale: false });
    expect(screen.queryByText("Live")).toBeNull();
    expect(screen.getByText("Updated 40 seconds ago")).not.toHaveClass("updated-live");
  });

  it("has no dot before anything has been read", () => {
    const { container } = render(<Updated updatedAt={null} stale={false} now={NOW} lookAgain={() => Promise.resolve()} live />);
    expect(container.querySelector(".updated-live")).toBeNull();
  });
});
