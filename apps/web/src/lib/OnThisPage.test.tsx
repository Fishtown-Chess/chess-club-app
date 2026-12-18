import { render, screen, within } from "@testing-library/react";
import { OnThisPage } from "./OnThisPage";

function Page({ sections }: { sections: readonly string[] }) {
  return (
    <article>
      <h1>What we keep about you</h1>
      <OnThisPage />
      {sections.map((title, at) => (
        <section key={title}>
          <h2 id={`part-${at}`}>{title}</h2>
          <p>Words about it.</p>
        </section>
      ))}
      {/* A heading with no id has nowhere to jump to, so it is not listed. */}
      <h2>Not a section</h2>
    </article>
  );
}

describe("On this page", () => {
  it("lists a long page's sections as links to them, in the page's order, behind one fold", () => {
    render(<Page sections={["Who we are", "What we keep", "Who can see it", "How long", "Having it removed"]} />);
    const list = screen.getByRole("navigation", { name: "On this page" });
    expect(within(list).getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Who we are", "#part-0"],
      ["What we keep", "#part-1"],
      ["Who can see it", "#part-2"],
      ["How long", "#part-3"],
      ["Having it removed", "#part-4"],
    ]);
    // Folded until it is wanted, so the page is no longer for having it.
    expect(list.closest("details")).not.toHaveAttribute("open");
    expect(screen.getByText("On this page", { selector: "summary" })).toBeInTheDocument();
  });

  it("offers nothing on a page with only a few sections", () => {
    render(<Page sections={["The terms", "If something is wrong", "Changes"]} />);
    expect(screen.queryByRole("navigation", { name: "On this page" })).toBeNull();
    expect(screen.queryByText("On this page")).toBeNull();
  });
});
