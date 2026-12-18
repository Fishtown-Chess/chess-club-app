// The quiet mark at the door: a banned player who is somehow on the check-in list, or found
// by its search, has "banned" beside their name and no button to check them in.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { Attendee, EventStore, Tonight } from "../../events/events";
import { StaleError, type OrganizerNight, type OrganizerStore } from "../../organize/organize";
import { NameTakenError } from "../../profile/profile";
import { CheckIn } from "./CheckIn";

const night = {
  id: "n1",
  name: "Swiss night 2",
  startsAt: "2026-11-16T00:00:00Z",
  checkinOpensAt: "2026-11-15T23:00:00Z",
  checkinClosesAt: "2026-11-16T01:00:00Z",
  status: "open",
  seasonId: null,
} as unknown as OrganizerNight;

const person = (userId: string, displayName: string, done: Partial<Attendee>): Attendee => ({
  userId,
  displayName,
  rating: null,
  signedUp: false,
  checkedIn: false,
  ...done,
});

function renderCheckIn(attendees: Attendee[], organize: Partial<OrganizerStore>, rounds: Tonight["rounds"] = []) {
  const events = { checkIn: vi.fn(() => Promise.resolve()), undoCheckIn: vi.fn(() => Promise.resolve()) } as unknown as EventStore;
  render(
    <CheckIn
      night={night}
      details={{ night, attendees, rounds, final: null }}
      busy={null}
      act={vi.fn()}
      organize={organize as OrganizerStore}
      events={events}
      undoing={{ done: [], armed: () => true, undo: vi.fn() }}
    />,
  );
}

const rowOf = (name: string) => screen.getByText(new RegExp(`^${name}`)).closest("li")!;

describe("the mark at the door", () => {
  it("marks a banned player on the list, and offers no check-in, from only the ids the store gives", async () => {
    const bannedAmong = vi.fn(() => Promise.resolve(new Set(["u-pete"])));
    renderCheckIn(
      [person("u-pete", "Pete Novak", { signedUp: true }), person("u-ana", "Ana Lima", { signedUp: true })],
      { bannedAmong, findMembers: vi.fn() },
    );
    expect(await within(rowOf("Pete Novak")).findByText("· banned")).toHaveClass("muted");
    expect(within(rowOf("Pete Novak")).queryByRole("button")).toBeNull();
    expect(within(rowOf("Ana Lima")).getByRole("button", { name: "Check in" })).toBeInTheDocument();
    expect(within(rowOf("Ana Lima")).queryByText("· banned")).toBeNull();
    expect(bannedAmong).toHaveBeenCalledWith(["u-ana", "u-pete"]);
  });

  it("marks a banned player still checked in, who can still be marked as left", async () => {
    renderCheckIn([person("u-pete", "Pete Novak", { signedUp: true, checkedIn: true })], {
      bannedAmong: () => Promise.resolve(new Set(["u-pete"])),
      findMembers: vi.fn(),
    });
    expect(await within(rowOf("Pete Novak")).findByText("· banned")).toBeInTheDocument();
    expect(within(rowOf("Pete Novak")).getByRole("button", { name: "Undo: Pete Novak's check-in" })).toBeInTheDocument();
  });

  it("offers no Back in to a banned player who has left", async () => {
    const rounds = [{ number: 1, boards: [] }] as unknown as Tonight["rounds"];
    renderCheckIn([person("u-pete", "Pete Novak", { signedUp: true, leftAfterRound: 1 })], { bannedAmong: () => Promise.resolve(new Set(["u-pete"])), findMembers: vi.fn() }, rounds);
    expect(await within(rowOf("Pete Novak")).findByText("· banned")).toBeInTheDocument();
    expect(within(rowOf("Pete Novak")).queryByRole("button", { name: /back in/ })).toBeNull();
  });

  it("marks a banned member the search finds, and offers no check-in", async () => {
    const bannedAmong = vi.fn((ids: readonly string[]) => Promise.resolve(new Set(ids.filter((id) => id === "u-pete"))));
    renderCheckIn([], {
      bannedAmong,
      findMembers: () =>
        Promise.resolve([
          { userId: "u-pete", displayName: "Pete Novak", rating: 1200 },
          { userId: "u-peter", displayName: "Peter Ruiz", rating: 900 },
        ]),
    });
    fireEvent.change(screen.getByLabelText("Check in someone else"), { target: { value: "pete" } });
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    const found = await screen.findByRole("list", { name: "Members found" });
    expect(await within(found).findByText("· banned")).toBeInTheDocument();
    const pete = within(found).getByText(/^Pete Novak/).closest("li")!;
    expect(within(pete).queryByRole("button")).toBeNull();
    const peter = within(found).getByText(/^Peter Ruiz/).closest("li")!;
    expect(within(peter).getByRole("button", { name: "Check in" })).toBeInTheDocument();
  });

  it("marks nobody when the store cannot say", () => {
    renderCheckIn([person("u-pete", "Pete Novak", { signedUp: true })], { findMembers: vi.fn() });
    expect(screen.queryByText("· banned")).toBeNull();
    expect(within(rowOf("Pete Novak")).getByRole("button", { name: "Check in" })).toBeInTheDocument();
  });

  it("marks nobody, and holds nothing up, when asking fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    renderCheckIn([person("u-pete", "Pete Novak", { signedUp: true })], { bannedAmong: () => Promise.reject(new Error("offline")), findMembers: vi.fn() });
    await vi.waitFor(() => expect(console.error).toHaveBeenCalledWith("Could not find who is banned", expect.any(Error)));
    expect(within(rowOf("Pete Novak")).getByRole("button", { name: "Check in" })).toBeInTheDocument();
    vi.restoreAllMocks();
  });
});

describe("the buttons on the check-in list", () => {
  // A screen reader read "Bo Li has left, button", which sounds like news, not something to tap.
  // Each button says what the tap does, and its name starts with the words it shows, so
  // voice control finds it by them (axe's label-content-name-mismatch).
  const startsWithShown = (button: HTMLElement) => expect(button.getAttribute("aria-label")?.startsWith(`${button.textContent}:`)).toBe(true);

  it("names each for what tapping it does and for whom, starting with the words it shows", () => {
    const rounds = [{ number: 1, boards: [] }] as unknown as Tonight["rounds"];
    renderCheckIn(
      [person("u-bo", "Bo Li", { signedUp: true, checkedIn: true }), person("u-cy", "Cy Ito", { signedUp: true, leftAfterRound: 1 })],
      { findMembers: vi.fn() },
      rounds,
    );
    const left = within(rowOf("Bo Li")).getByRole("button", { name: "Mark as left: Bo Li" });
    expect(left).toHaveTextContent(/^Mark as left$/);
    startsWithShown(left);
    expect(screen.queryByRole("button", { name: /has left/ })).toBeNull();
    const back = within(rowOf("Cy Ito")).getByRole("button", { name: "Back in: Cy Ito" });
    expect(back).toHaveTextContent(/^Back in$/);
    startsWithShown(back);
  });

  it("names the Undo before round 1 for whose check-in it takes back", () => {
    renderCheckIn([person("u-bo", "Bo Li", { signedUp: true, checkedIn: true })], { findMembers: vi.fn() });
    const undo = within(rowOf("Bo Li")).getByRole("button", { name: "Undo: Bo Li's check-in" });
    expect(undo).toHaveTextContent(/^Undo$/);
    startsWithShown(undo);
  });
});

describe("changing a player's name at the table", () => {
  function renderNaming(attendees: Attendee[], organize: Partial<OrganizerStore>, reload = vi.fn(() => Promise.resolve())) {
    const events = { checkIn: vi.fn(() => Promise.resolve()), undoCheckIn: vi.fn(() => Promise.resolve()) } as unknown as EventStore;
    render(
      <CheckIn
        night={night}
        details={{ night, attendees, rounds: [], final: null }}
        busy={null}
        act={vi.fn()}
        organize={{ findMembers: vi.fn(), ...organize } as OrganizerStore}
        events={events}
        undoing={{ done: [], armed: () => true, undo: vi.fn() }}
        reload={reload}
      />,
    );
    return reload;
  }
  const sheet = () => screen.getByRole("alertdialog");
  const nameField = () => within(sheet()).getByLabelText("Name");
  const save = () => fireEvent.click(within(sheet()).getByRole("button", { name: "Save the name" }));
  const made = person("d5fe865d-1111-4000-8000-000000000001", "Player d5fe865d", { signedUp: true, checkedIn: true });

  it("offers each name on the list as a button that says what a tap does, and says so under the list", () => {
    renderNaming([person("u-bo", "Bo Li", { signedUp: true, checkedIn: true, rating: 1200 })], { renamePlayer: vi.fn() });
    expect(screen.getByRole("button", { name: "Bo Li (1200), change the name" })).toHaveTextContent(/^Bo Li \(1200\)$/);
    expect(screen.getByText(/Tap a name to change it\.$/)).toBeInTheDocument();
  });

  it("offers nothing to tap when the store can't change a name", () => {
    renderNaming([person("u-bo", "Bo Li", { signedUp: true, checkedIn: true })], {});
    expect(screen.queryByRole("button", { name: /change the name/ })).toBeNull();
    expect(screen.queryByText(/Tap a name/)).toBeNull();
  });

  it("asks in the sheet, starting empty for a made-up name, and saves the name typed, by a player's own rules", async () => {
    const renamePlayer = vi.fn(() => Promise.resolve());
    const reload = renderNaming([made], { renamePlayer });
    fireEvent.click(screen.getByRole("button", { name: "Player d5fe865d, change the name" }));
    expect(sheet()).toHaveAccessibleName("Change Player d5fe865d's name?");
    expect(sheet()).toHaveTextContent("It shows on the pairings, the tables and the big screen at once, and goes in the audit log.");
    expect(nameField()).toHaveValue("");
    // It stops at the rule's 40, as the player's own field does.
    expect(nameField()).toHaveAttribute("maxlength", "40");
    save();
    expect(within(sheet()).getByText("A name needs 2 to 40 characters.")).toBeInTheDocument();
    expect(nameField()).toHaveAttribute("aria-invalid", "true");
    expect(renamePlayer).not.toHaveBeenCalled();
    fireEvent.change(nameField(), { target: { value: "  Dana   Wolfe " } });
    expect(within(sheet()).queryByText("A name needs 2 to 40 characters.")).toBeNull();
    save();
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(renamePlayer).toHaveBeenCalledWith(made.userId, "Dana Wolfe");
    expect(reload).toHaveBeenCalled();
  });

  it("starts from the name a player has, and changes nothing when it is saved as it was", async () => {
    const renamePlayer = vi.fn(() => Promise.resolve());
    renderNaming([person("u-bo", "Bo Li", { signedUp: true, checkedIn: true })], { renamePlayer });
    fireEvent.click(screen.getByRole("button", { name: "Bo Li, change the name" }));
    expect(nameField()).toHaveValue("Bo Li");
    fireEvent.keyDown(nameField(), { key: "Enter" });
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(renamePlayer).not.toHaveBeenCalled();
  });

  it("says under the field when another member goes by the name, and keeps what was typed", async () => {
    const renamePlayer = vi.fn(() => Promise.reject(new NameTakenError()));
    renderNaming([made], { renamePlayer });
    fireEvent.click(screen.getByRole("button", { name: "Player d5fe865d, change the name" }));
    fireEvent.change(nameField(), { target: { value: "Ana Silva" } });
    save();
    expect(
      await within(sheet()).findByText("Someone else here already goes by that name. Add a last initial, so the pairings can tell them apart."),
    ).toBeInTheDocument();
    expect(nameField()).toHaveValue("Ana Silva");
    // The sheet puts the keyboard back on the field in an effect, which React runs in a task of its
    // own after it has drawn the problem: on a busy machine findByText hands it back before that.
    await waitFor(() => expect(nameField()).toHaveFocus());
  });

  it("says in the sheet when it didn't save, why, and keeps it up", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const renamePlayer = vi.fn(() => Promise.reject(new Error("offline")));
    renderNaming([made], { renamePlayer });
    fireEvent.click(screen.getByRole("button", { name: "Player d5fe865d, change the name" }));
    fireEvent.change(nameField(), { target: { value: "Dana Wolfe" } });
    save();
    expect(await within(sheet()).findByText("That didn't save. Check your connection and try again.")).toBeInTheDocument();
    cleanup();
    renderNaming([made], { renamePlayer: vi.fn(() => Promise.reject(new StaleError())), stillOrganizer: () => Promise.resolve(false) });
    fireEvent.click(screen.getByRole("button", { name: "Player d5fe865d, change the name" }));
    fireEvent.change(nameField(), { target: { value: "Dana Wolfe" } });
    save();
    expect(await within(sheet()).findByText("You aren't an organizer any more, so nothing was saved. If that's a mistake, ask an admin.")).toBeInTheDocument();
    cleanup();
    renderNaming([made], { renamePlayer: vi.fn(() => Promise.reject(new StaleError())), stillOrganizer: () => Promise.resolve(true) });
    fireEvent.click(screen.getByRole("button", { name: "Player d5fe865d, change the name" }));
    fireEvent.change(nameField(), { target: { value: "Dana Wolfe" } });
    save();
    expect(await within(sheet()).findByText("That account has been removed, so its name can't be changed.")).toBeInTheDocument();
    vi.restoreAllMocks();
  });

  it("goes without a word on Not now", () => {
    const renamePlayer = vi.fn(() => Promise.resolve());
    renderNaming([made], { renamePlayer });
    fireEvent.click(screen.getByRole("button", { name: "Player d5fe865d, change the name" }));
    fireEvent.click(within(sheet()).getByRole("button", { name: "Not now" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(renamePlayer).not.toHaveBeenCalled();
  });

  it("changes a name the search found, and the list it found shows the new one", async () => {
    const renamePlayer = vi.fn(() => Promise.resolve());
    renderNaming([], { renamePlayer, findMembers: () => Promise.resolve([{ userId: "u-sam", displayName: "Sam Le", rating: 900 }]) });
    fireEvent.change(screen.getByLabelText("Check in someone else"), { target: { value: "sam" } });
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    fireEvent.click(await screen.findByRole("button", { name: "Sam Le (900), change the name" }));
    fireEvent.change(nameField(), { target: { value: "Sam Lee" } });
    save();
    expect(await screen.findByRole("button", { name: "Sam Lee (900), change the name" })).toBeInTheDocument();
    expect(renamePlayer).toHaveBeenCalledWith("u-sam", "Sam Lee");
  });
});

describe("an empty room", () => {
  it("says Nobody yet, and nothing about taking a check-in back while there is none", () => {
    renderCheckIn([person("u-bo", "Bo Li", { signedUp: true })], { findMembers: vi.fn() });
    expect(screen.getByText("Nobody yet.")).toBeInTheDocument();
    expect(screen.queryByText(/Undo takes a check-in back/)).toBeNull();
  });

  it("says it once someone is here", () => {
    renderCheckIn([person("u-bo", "Bo Li", { signedUp: true, checkedIn: true })], { findMembers: vi.fn() });
    expect(screen.getByText("Undo takes a check-in back.")).toBeInTheDocument();
  });
});

describe("who hasn't said, before the night", () => {
  it("says how many members haven't said, under who said they're coming", async () => {
    const unanswered = vi.fn(() => Promise.resolve(3));
    renderCheckIn([person("u-bo", "Bo Li", { signedUp: true })], { unanswered, findMembers: vi.fn() });
    const line = await screen.findByText("3 members haven't said.");
    // Beside the coming count, at 13px: it says something an organizer may act on (rule 6).
    expect(line.previousElementSibling).toHaveTextContent("Said they're coming · 1");
    expect(line).toHaveClass("small");
    expect(unanswered).toHaveBeenCalledWith("n1");
  });

  it("says it alone when nobody has said they're coming yet, and in the singular for one", async () => {
    renderCheckIn([], { unanswered: () => Promise.resolve(1), findMembers: vi.fn() });
    expect(await screen.findByText("1 member hasn't said.")).toBeInTheDocument();
  });

  it("says nothing when everyone has said, when the store can't count, or when asking fails", async () => {
    const asked = vi.fn(() => Promise.resolve(0));
    renderCheckIn([person("u-bo", "Bo Li", { signedUp: true })], { unanswered: asked, findMembers: vi.fn() });
    await vi.waitFor(() => expect(asked).toHaveBeenCalled());
    expect(screen.queryByText(/haven't said|hasn't said/)).toBeNull();
    cleanup();
    renderCheckIn([person("u-bo", "Bo Li", { signedUp: true })], { findMembers: vi.fn() });
    expect(screen.queryByText(/haven't said|hasn't said/)).toBeNull();
    cleanup();
    vi.spyOn(console, "error").mockImplementation(() => {});
    renderCheckIn([person("u-bo", "Bo Li", { signedUp: true })], { unanswered: () => Promise.reject(new Error("offline")), findMembers: vi.fn() });
    await vi.waitFor(() => expect(console.error).toHaveBeenCalledWith("Could not count who hasn't said", expect.any(Error)));
    expect(screen.queryByText(/haven't said|hasn't said/)).toBeNull();
    vi.restoreAllMocks();
  });

  it("is not asked once a round is paired: the night is under way", () => {
    const unanswered = vi.fn(() => Promise.resolve(3));
    const rounds = [{ number: 1, boards: [] }] as unknown as Tonight["rounds"];
    renderCheckIn([person("u-bo", "Bo Li", { signedUp: true, checkedIn: true })], { unanswered, findMembers: vi.fn() }, rounds);
    expect(unanswered).not.toHaveBeenCalled();
    expect(screen.queryByText(/haven't said/)).toBeNull();
  });

  it("asks again each time the page looks at the night: a sign-up, or a no from someone on no list here, changes the count", async () => {
    const unanswered = vi.fn(() => Promise.resolve(3));
    const events = { checkIn: vi.fn(), undoCheckIn: vi.fn() } as unknown as EventStore;
    const props = {
      night,
      busy: null,
      act: vi.fn(),
      organize: { unanswered, findMembers: vi.fn() } as unknown as OrganizerStore,
      events,
      undoing: { done: [], armed: () => true, undo: vi.fn() },
    };
    const bo = person("u-bo", "Bo Li", { signedUp: true });
    const { rerender } = render(<CheckIn {...props} details={{ night, attendees: [bo], rounds: [], final: null }} />);
    await screen.findByText("3 members haven't said.");
    unanswered.mockImplementation(() => Promise.resolve(2));
    rerender(<CheckIn {...props} details={{ night, attendees: [bo, person("u-cy", "Cy Ito", { signedUp: true })], rounds: [], final: null }} />);
    expect(await screen.findByText("2 members haven't said.")).toBeInTheDocument();
    expect(unanswered).toHaveBeenCalledTimes(2);
    // The next look: the same lists, and someone who never said has said they can't make it.
    unanswered.mockImplementation(() => Promise.resolve(1));
    const sameLists = { night, attendees: [bo, person("u-cy", "Cy Ito", { signedUp: true })], rounds: [], final: null };
    rerender(<CheckIn {...props} details={sameLists} />);
    expect(await screen.findByText("1 member hasn't said.")).toBeInTheDocument();
    // Drawn again with what it already has, it asks nothing.
    rerender(<CheckIn {...props} details={sameLists} busy="something" />);
    expect(unanswered).toHaveBeenCalledTimes(3);
  });
});
