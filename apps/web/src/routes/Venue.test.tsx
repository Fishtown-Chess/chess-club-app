// A night's venue and its address: the Google Maps link, the venue that opens it,
// and the night form's two boxes, with a new night starting in the last night's room.
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { mapsUrl, venueLinkLabel } from "../events/events";
import { draftOfNight, lastPlace, checkNight, newNightDraft, type OrganizerNight } from "../organize/organize";
import { Venue } from "./Venue";

describe("mapsUrl", () => {
  it("is Google's search link for the venue and address together, encoded", () => {
    expect(mapsUrl("The Back Room", "1200 Main St, Rookwood, PA 19000")).toBe(
      "https://www.google.com/maps/search/?api=1&query=The%20Back%20Room%2C%201200%20Main%20St%2C%20Rookwood%2C%20PA%2019000",
    );
  });

  it("keeps an ampersand in the name from ending the query", () => {
    const url = mapsUrl("Pens & Pawns", "1 Main St")!;
    expect(url).toContain("query=Pens%20%26%20Pawns%2C%201%20Main%20St");
    expect(new URL(url).searchParams.get("query")).toBe("Pens & Pawns, 1 Main St");
    expect(new URL(url).searchParams.get("api")).toBe("1");
  });

  it("uses the address alone when there is no venue name", () => {
    expect(new URL(mapsUrl(null, " 1 Main St ")!).searchParams.get("query")).toBe("1 Main St");
  });

  it("is null without an address: the venue is plain words", () => {
    expect(mapsUrl("The Back Room", null)).toBeNull();
    expect(mapsUrl("The Back Room", undefined)).toBeNull();
    expect(mapsUrl("The Back Room", "   ")).toBeNull();
  });

  it("says where the link goes, for a screen reader", () => {
    expect(venueLinkLabel("The Back Room", "1 Main St")).toBe("The Back Room, open in Google Maps");
    expect(venueLinkLabel(null, "1 Main St")).toBe("1 Main St, open in Google Maps");
  });
});

describe("the venue on a player's screen", () => {
  it("is a link that opens Google Maps in a new tab when the night has an address", () => {
    render(
      <p>
        <Venue night={{ location: "The Back Room", address: "1 Main St" }} after=". " />
      </p>,
    );
    const link = screen.getByRole("link", { name: "The Back Room, open in Google Maps" });
    expect(link).toHaveTextContent("The Back Room");
    expect(link).toHaveAttribute("href", mapsUrl("The Back Room", "1 Main St"));
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(link.parentElement).toHaveTextContent("The Back Room.");
  });

  it("is plain words without an address, and nothing without either", () => {
    const { container, rerender } = render(<Venue night={{ location: "The Back Room", address: null }} after=". " />);
    expect(screen.queryByRole("link")).toBeNull();
    expect(container).toHaveTextContent("The Back Room.");
    rerender(<Venue night={{ location: null, address: null }} after=". " />);
    expect(container).toHaveTextContent("");
  });
});

describe("the night form's place", () => {
  const night = (startsAt: string, location: string | null, address: string | null): Pick<OrganizerNight, "location" | "address" | "startsAt"> => ({
    startsAt,
    location,
    address,
  });

  it("starts a new night in the room of the night made last", () => {
    expect(
      lastPlace([
        night("2026-11-10T00:00:00Z", "The old room", "9 Old St"),
        night("2026-11-24T00:00:00Z", "The Back Room", "1 Main St"),
        night("2026-11-17T00:00:00Z", "Somewhere", null),
      ]),
    ).toEqual({ location: "The Back Room", address: "1 Main St" });
    expect(lastPlace([])).toEqual({ location: "", address: "" });
    expect(lastPlace([night("2026-11-24T00:00:00Z", null, null)])).toEqual({ location: "", address: "" });
  });

  it("saves the address tidied, and a blank one as none, and reads it back", () => {
    const draft = { ...newNightDraft(new Date("2026-11-20T15:00:00Z"), null), name: "Swiss night 9", location: "The Back Room" };
    const saved = checkNight({ ...draft, address: "  1 Main   St,  Rookwood " });
    expect(saved.ok && saved.fields.address).toBe("1 Main St, Rookwood");
    const blank = checkNight({ ...draft, address: "   " });
    expect(blank.ok && blank.fields.address).toBeNull();
    const back = draftOfNight({
      id: "e1",
      name: "Swiss night 9",
      status: "draft",
      format: "swiss",
      startsAt: "2026-11-21T00:00:00Z",
      checkinOpensAt: "2026-11-20T23:00:00Z",
      checkinClosesAt: "2026-11-21T00:00:00Z",
      location: "The Back Room",
      address: "1 Main St",
      rounds: 5,
      timeControl: { minutes: 10, increment: 0 },
      seasonId: null,
    });
    expect([back.location, back.address]).toEqual(["The Back Room", "1 Main St"]);
  });
});
