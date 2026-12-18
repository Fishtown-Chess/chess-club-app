import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { App } from "../App";
import type { Session, SessionSource } from "../auth/auth";
import type { Role } from "../auth/roles";
import type { EventStore } from "../events/events";
import type { OrganizerStore } from "../organize/organize";
import { OrganizeHome } from "../routes/organize/Organize";
import { CLUB_ADDRESS_SHOWN, DOOR_LABEL } from "../theme/theme";
import { DoorSheet } from "./DoorSheet";

const session = (roles: Role[]): Session => ({ user: { id: "u1", email: "sam@example.com" }, profile: { displayName: "Sam", confirmed: true }, roles });
const source = (s: Session): SessionSource => ({
  load: () => Promise.resolve(s),
  subscribe: () => () => {},
  refresh: () => Promise.resolve(s),
  signOut: () => Promise.resolve(),
});

function Where() {
  return <output data-testid="path">{useLocation().pathname}</output>;
}

async function openAt(path: string, roles: Role[]) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <App source={source(session(roles))} />
      <Where />
    </MemoryRouter>,
  );
  await act(() => Promise.resolve());
}

describe("the door sheet", () => {
  it("shows the code drawn ahead of time, and the address to type, with the club's words", () => {
    render(<DoorSheet />);
    const sheet = within(screen.getByRole("article", { name: "The sheet for the door" }));
    const code = sheet.getByRole("img", { name: `QR code for ${CLUB_ADDRESS_SHOWN}` });
    expect(code).toHaveAttribute("src", "/door-code.svg");
    expect(sheet.getByText(CLUB_ADDRESS_SHOWN)).toBeInTheDocument();
    expect(sheet.getByText(DOOR_LABEL)).toBeInTheDocument();
    expect(sheet.getByRole("heading", { name: "Scan to check in." })).toBeInTheDocument();
    expect(sheet.getByText("See you at the board.")).toBeInTheDocument();
    // In the Paper theme, which the design system keeps for print.
    expect(screen.getByRole("article")).toHaveAttribute("data-theme", "light");
  });

  it("prints with one tap", () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    render(<DoorSheet />);
    fireEvent.click(screen.getByRole("button", { name: "Print it" }));
    expect(print).toHaveBeenCalledOnce();
  });

  it.each([["organizer"], ["admin"]] as const)("is open to an %s at /organize/door", async (role) => {
    await openAt("/organize/door", [role]);
    expect(screen.getByTestId("path").textContent).toBe("/organize/door");
    expect(screen.getByRole("heading", { level: 1, name: "The door code" })).toBeInTheDocument();
  });

  it("sends a player home", async () => {
    await openAt("/organize/door", ["player"]);
    expect(screen.getByTestId("path").textContent).toBe("/");
  });
});

describe("the way to it", () => {
  it("is on the organizer's page", async () => {
    const organize = { loadNights: () => Promise.resolve([]) } as unknown as OrganizerStore;
    const events = { loadSeasons: () => Promise.resolve([]) } as unknown as EventStore;
    render(
      <MemoryRouter>
        <OrganizeHome organize={organize} events={events} />
      </MemoryRouter>,
    );
    await act(() => Promise.resolve());
    const door = within(screen.getByRole("region", { name: "The door" }));
    expect(door.getByRole("link", { name: "Print the door code" })).toHaveAttribute("href", "/organize/door");
  });
});
