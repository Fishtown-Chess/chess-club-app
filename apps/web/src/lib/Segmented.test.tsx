import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { SegmentPanel, Segmented, SegmentedChoice } from "./Segmented";

type View = "boards" | "table";

/** A screen with two views of a night, one shown at a time. */
function Night() {
  const [view, setView] = useState<View>("boards");
  return (
    <>
      <Segmented
        label="Swiss night 4"
        id="night"
        value={view}
        onChange={setView}
        segments={[
          { value: "boards", label: "Boards", count: 3 },
          { value: "table", label: "Table" },
        ]}
      />
      <SegmentPanel id="night" value={view}>
        {view === "boards" ? <p>Board 1</p> : <p>1st: Iris Bellamy</p>}
      </SegmentPanel>
    </>
  );
}

describe("the segmented control", () => {
  it("is a set of tabs, with the part that is on selected and naming the panel it shows", () => {
    render(<Night />);
    const tabs = screen.getAllByRole("tab");
    expect(screen.getByRole("tablist", { name: "Swiss night 4" })).toBeInTheDocument();
    expect(tabs.map((tab) => tab.textContent)).toEqual(["Boards 3", "Table"]);
    expect(tabs.map((tab) => tab.getAttribute("aria-selected"))).toEqual(["true", "false"]);
    // Tab stops on the part that is on; the arrows reach the others.
    expect(tabs.map((tab) => tab.tabIndex)).toEqual([0, -1]);
    const panel = screen.getByRole("tabpanel", { name: "Boards 3" });
    expect(panel).toHaveTextContent("Board 1");
    expect(tabs[0]).toHaveAttribute("aria-controls", panel.id);
  });

  it("shows the other view on a tap", () => {
    render(<Night />);
    fireEvent.click(screen.getByRole("tab", { name: "Table" }));
    expect(screen.getByRole("tab", { name: "Table" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel", { name: "Table" })).toHaveTextContent("1st: Iris Bellamy");
    expect(screen.queryByText("Board 1")).toBeNull();
  });

  it("moves between the parts with the arrows, Home and End, taking the keyboard along", () => {
    render(<Night />);
    const boards = screen.getByRole("tab", { name: "Boards 3" });
    boards.focus();
    fireEvent.keyDown(boards, { key: "ArrowRight" });
    const table = screen.getByRole("tab", { name: "Table" });
    expect(table).toHaveAttribute("aria-selected", "true");
    expect(table).toHaveFocus();
    // Past the last part is the first again.
    fireEvent.keyDown(table, { key: "ArrowRight" });
    expect(screen.getByRole("tab", { name: "Boards 3" })).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: "End" });
    expect(screen.getByRole("tab", { name: "Table" })).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: "Home" });
    expect(screen.getByRole("tab", { name: "Boards 3" })).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(document.activeElement!, { key: "ArrowLeft" });
    expect(screen.getByRole("tab", { name: "Table" })).toHaveAttribute("aria-selected", "true");
  });

  it("as a choice between settings, is buttons that say which is pressed", () => {
    const chosen: string[] = [];
    render(
      <SegmentedChoice
        label="Order by"
        value="name"
        onChange={(value) => chosen.push(value)}
        options={[
          { value: "name", label: "Name" },
          { value: "rating", label: "Rating" },
        ]}
      />,
    );
    const group = screen.getByRole("group", { name: "Order by" });
    expect(group).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Name" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Rating" })).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(screen.getByRole("button", { name: "Rating" }));
    expect(chosen).toEqual(["rating"]);
  });
});
