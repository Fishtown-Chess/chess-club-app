// The sheet's fields: what a question needs filled in, under what it says, inside the sheet's
// reach for the keyboard and out of its description.
import { fireEvent, render, screen, within } from "@testing-library/react";
import { Sheet } from "./Sheet";

function renderSheet() {
  render(
    <Sheet
      question="Ban Jo Kim from the club?"
      yes="Ban from the club"
      onYes={vi.fn()}
      onBack={vi.fn()}
      fields={
        <>
          <label htmlFor="why">Why</label>
          <textarea id="why" />
        </>
      }
    >
      <p>Jo won&apos;t be able to play.</p>
    </Sheet>,
  );
}

describe("a sheet with fields", () => {
  it("shows them under what it says, and leaves them out of its description", () => {
    renderSheet();
    const sheet = screen.getByRole("alertdialog");
    expect(sheet).toHaveAccessibleDescription("Jo won't be able to play.");
    expect(within(sheet).getByLabelText("Why")).toBeInTheDocument();
    // In order: the question, what it means, the fields, then the buttons.
    const says = within(sheet).getByText("Jo won't be able to play.");
    const why = within(sheet).getByLabelText("Why");
    expect(says.compareDocumentPosition(why) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(why.compareDocumentPosition(within(sheet).getByRole("button", { name: "Ban from the club" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("keeps Tab going round the fields and the buttons", () => {
    renderSheet();
    const sheet = screen.getByRole("alertdialog");
    const notNow = within(sheet).getByRole("button", { name: "Not now" });
    notNow.focus();
    fireEvent.keyDown(notNow, { key: "Tab" });
    expect(within(sheet).getByLabelText("Why")).toHaveFocus();
  });
});
