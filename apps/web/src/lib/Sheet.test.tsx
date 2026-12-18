import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { Sheet } from "./Sheet";

/** A page with a button that opens the sheet, and another button the sheet must keep out of reach. */
function Page({ onYes = () => undefined, busy = false, disabled = false }: { onYes?: () => void; busy?: boolean; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <main>
      <button type="button" onClick={() => setOpen(true)}>
        Change role
      </button>
      <button type="button">Something else</button>
      {open && (
        <Sheet question="Make Jo Kim an organizer?" yes="Make organizer" working="Saving" busy={busy} disabled={disabled} onYes={onYes} onBack={() => setOpen(false)}>
          <p>Jo will be able to check people in, pair rounds, settle results and close meetups.</p>
        </Sheet>
      )}
    </main>
  );
}

function openSheet() {
  const opener = screen.getByRole("button", { name: "Change role" });
  opener.focus();
  fireEvent.click(opener);
  return { opener, sheet: screen.getByRole("alertdialog", { name: "Make Jo Kim an organizer?" }) };
}

describe("the sheet for a big confirmation", () => {
  it("asks the question, says what going ahead does, and offers the action and Not now", () => {
    render(<Page />);
    const { sheet } = openSheet();
    expect(sheet).toHaveAttribute("aria-modal", "true");
    expect(sheet).toHaveAccessibleDescription("Jo will be able to check people in, pair rounds, settle results and close meetups.");
    expect(screen.getByRole("heading", { name: "Make Jo Kim an organizer?" })).toHaveFocus();
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(["Make organizer", "Not now"]);
  });

  it("puts the page behind it out of reach, and gives it back as it was when it closes", () => {
    const { container } = render(<Page />);
    container.setAttribute("aria-hidden", "false");
    openSheet();
    expect(container).toHaveAttribute("aria-hidden", "true");
    expect(container).toHaveAttribute("inert");
    expect(screen.queryByRole("button", { name: "Something else" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(container).toHaveAttribute("aria-hidden", "false");
    expect(container).not.toHaveAttribute("inert");
    expect(screen.getByRole("button", { name: "Something else" })).toBeInTheDocument();
  });

  it("closes on Not now, and gives the keyboard back to what opened it", () => {
    render(<Page />);
    const { opener } = openSheet();
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(opener).toHaveFocus();
  });

  it("closes on Escape, and on a tap on the dimmed page", () => {
    render(<Page />);
    const { opener } = openSheet();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(opener).toHaveFocus();
    openSheet();
    fireEvent.click(document.querySelector(".sheet-dim")!);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("keeps Tab inside the sheet, going round its buttons both ways", () => {
    render(<Page />);
    const { sheet } = openSheet();
    const yes = screen.getByRole("button", { name: "Make organizer" });
    const notNow = screen.getByRole("button", { name: "Not now" });
    // From the question, Tab goes to the first button and Shift+Tab to the last.
    fireEvent.keyDown(sheet, { key: "Tab" });
    expect(yes).toHaveFocus();
    fireEvent.keyDown(sheet, { key: "Tab", shiftKey: true });
    expect(notNow).toHaveFocus();
    fireEvent.keyDown(sheet, { key: "Tab" });
    expect(yes).toHaveFocus();
  });

  it("brings the keyboard back if anything puts it on the page behind", () => {
    render(<Page />);
    openSheet();
    // The page behind is inert in a browser; jsdom doesn't know inert, so focus it by hand.
    (document.querySelector("main button:nth-of-type(2)") as HTMLElement).focus();
    expect(screen.getByRole("heading", { name: "Make Jo Kim an organizer?" })).toHaveFocus();
  });

  it("goes ahead only on its own button", () => {
    const onYes = vi.fn();
    render(<Page onYes={onYes} />);
    openSheet();
    expect(onYes).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Make organizer" }));
    expect(onYes).toHaveBeenCalledTimes(1);
  });

  it("while its write is in flight, says so and can't be closed or tapped again", () => {
    render(<Page busy />);
    openSheet();
    expect(screen.getByRole("button", { name: "Saving" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Not now" })).toBeDisabled();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    fireEvent.click(document.querySelector(".sheet-dim")!);
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
  });

  it("can hold back its action and still be left with Not now", () => {
    render(<Page disabled />);
    openSheet();
    expect(screen.getByRole("button", { name: "Make organizer" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
});
