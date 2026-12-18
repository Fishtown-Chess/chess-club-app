import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import type { BanStore } from "../../bans/bans";
import type { OrganizerStore } from "../../organize/organize";
import { FlagConcern } from "./FlagConcern";

const members = [
  { userId: "u-pete", displayName: "Pete Novak", rating: 1200 },
  { userId: "u-peter", displayName: "Peter Ruiz", rating: null },
];

function renderFlag(overrides: { findMembers?: OrganizerStore["findMembers"]; raiseConcern?: BanStore["raiseConcern"] } = {}) {
  const findMembers = vi.fn(overrides.findMembers ?? (() => Promise.resolve(members)));
  const raiseConcern = vi.fn(overrides.raiseConcern ?? (() => Promise.resolve()));
  const organize = { findMembers } as unknown as OrganizerStore;
  const bans = { loadBans: vi.fn(), loadConcerns: vi.fn(), ban: vi.fn(), lift: vi.fn(), raiseConcern } satisfies BanStore;
  render(
    <MemoryRouter>
      <FlagConcern organize={organize} bans={bans} />
    </MemoryRouter>,
  );
  return { findMembers, raiseConcern };
}

async function choosePete() {
  fireEvent.change(screen.getByLabelText("Who is it about?"), { target: { value: "pete" } });
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
  fireEvent.click(await screen.findByRole("button", { name: "Choose Pete Novak" }));
}

describe("Flag a concern", () => {
  afterEach(() => vi.restoreAllMocks());

  it("opens on who it is about, and says who reads it", () => {
    renderFlag();
    expect(screen.getByRole("heading", { level: 1, name: "Flag a concern" })).toBeInTheDocument();
    expect(screen.getByText(/Only admins read it: not the player, and not other organizers\./)).toBeInTheDocument();
    expect(screen.getByRole("searchbox", { name: "Who is it about?" })).toBeInTheDocument();
    // Two letters at least, as at the door.
    expect(screen.getByRole("button", { name: "Find" })).toBeDisabled();
    expect(screen.getByRole("link", { name: "Back to Organize" })).toHaveAttribute("href", "/organize");
  });

  it("finds a member, then asks what happened, and sends it to the admins", async () => {
    const { findMembers, raiseConcern } = renderFlag();
    await choosePete();
    expect(findMembers).toHaveBeenCalledWith("pete");
    expect(screen.getByText("Pete Novak", { selector: "strong" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("What happened"), { target: { value: "Kept talking through the game next to his." } });
    fireEvent.click(screen.getByRole("button", { name: "Send to the admins" }));
    expect(raiseConcern).toHaveBeenCalledWith("u-pete", "Kept talking through the game next to his.");
    expect(await screen.findByRole("status")).toHaveTextContent("Sent to the admins. Only they can read it.");
    fireEvent.click(screen.getByRole("button", { name: "Flag another" }));
    expect(screen.getByLabelText("Who is it about?")).toHaveValue("");
  });

  it("will not send without a note, says so, and puts the keyboard on the field", async () => {
    const { raiseConcern } = renderFlag();
    await choosePete();
    fireEvent.click(screen.getByRole("button", { name: "Send to the admins" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Say what happened, in a sentence or two.");
    expect(screen.getByLabelText("What happened")).toHaveFocus();
    expect(screen.getByLabelText("What happened")).toHaveAttribute("aria-invalid", "true");
    expect(raiseConcern).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("What happened"), { target: { value: "x" } });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps the note and says so when it did not send", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    renderFlag({ raiseConcern: () => Promise.reject(new Error("offline")) });
    await choosePete();
    fireEvent.change(screen.getByLabelText("What happened"), { target: { value: "Rude to the staff." } });
    fireEvent.click(screen.getByRole("button", { name: "Send to the admins" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("That didn't send. Check your connection and try again.");
    expect(screen.getByLabelText("What happened")).toHaveValue("Rude to the staff.");
  });

  it("lets the organizer choose someone else", async () => {
    renderFlag();
    await choosePete();
    fireEvent.click(screen.getByRole("button", { name: "Someone else" }));
    expect(screen.getByLabelText("Who is it about?")).toBeInTheDocument();
  });

  it("says when nobody has that name", async () => {
    renderFlag({ findMembers: () => Promise.resolve([]) });
    fireEvent.change(screen.getByLabelText("Who is it about?"), { target: { value: "zed" } });
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    expect(await screen.findByText("Nobody by that name has an account.")).toBeInTheDocument();
  });

  it("says so when the search could not look", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    renderFlag({ findMembers: () => Promise.reject(new Error("offline")) });
    fireEvent.change(screen.getByLabelText("Who is it about?"), { target: { value: "zed" } });
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't look that up.");
  });
});
