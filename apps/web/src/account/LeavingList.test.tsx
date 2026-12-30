import { act, render, screen, within } from "@testing-library/react";
import type { AccountStore, LeavingAccount } from "./account";
import { LeavingList } from "./LeavingList";

const NOW = new Date("2026-12-30T15:00:00Z");

const store = (loadLeaving: AccountStore["loadLeaving"]): AccountStore => ({
  askToDelete: () => Promise.reject(new Error("not here")),
  keep: () => Promise.resolve(),
  loadLeaving,
});

async function show(leaving: LeavingAccount[] | Error) {
  const { container } = render(<LeavingList account={store(() => (leaving instanceof Error ? Promise.reject(leaving) : Promise.resolve(leaving)))} now={NOW} />);
  await act(() => Promise.resolve());
  return container;
}

describe("who is deleting their account, on People", () => {
  it("lists each account with the day it goes", async () => {
    await show([{ userId: "u1", displayName: "Ellie Park", removeAfter: "2027-01-29T15:00:00Z", heldUp: null }]);
    const section = screen.getByRole("region", { name: "Deleting their account · 1" });
    expect(within(section).getByRole("listitem")).toHaveTextContent("Ellie ParkGoes on 29 January 2027");
    expect(within(section).getByText("They asked on their profile. A ban, or making them an organizer, cancels it.")).toBeInTheDocument();
  });

  it("says in red why the daily job could not remove one, since that waits on an admin", async () => {
    await show([{ userId: "u2", displayName: "Pete Novak", removeAfter: "2026-12-28T15:00:00Z", heldUp: { tries: 2, code: "FSC05" } }]);
    const line = screen.getByText("Was due on 28 December. Tried 2 times and held up: in a meetup that is still open. It is tried again every day.");
    expect(line).toHaveClass("problem");
  });

  it("shows nothing while nobody is leaving, or when the list cannot be read", async () => {
    expect(await show([])).toBeEmptyDOMElement();
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await show(new Error("offline"))).toBeEmptyDOMElement();
  });

  it("shows nothing in a build with no backend", () => {
    const { container } = render(<LeavingList account={null} now={NOW} />);
    expect(container).toBeEmptyDOMElement();
  });
});
