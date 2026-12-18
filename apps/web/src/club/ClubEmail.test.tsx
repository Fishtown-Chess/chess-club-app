import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MemoryRouter } from "react-router";
import { DEMO_CLUB } from "../demo/club";
import { Landing } from "../routes/Landing";
import { setClub } from "./club";
import { ClubEmail } from "./ClubEmail";
import { useClub } from "./useClub";

afterEach(() => setClub(DEMO_CLUB));

const RIVERSIDE = { ...DEMO_CLUB, name: "Riverside Chess & Tea", contactEmail: "hello@riverside.example" };

describe("the club's address on a page", () => {
  it("is a link to write to it, as it reads", () => {
    const { container } = render(<ClubEmail />);
    expect(container.innerHTML).toBe('<a href="mailto:hello@rookwood.example.com">hello@rookwood.example.com</a>');
  });

  it("may break after the @ on a narrow line, and is still read out whole", () => {
    const { container } = render(<ClubEmail breaks />);
    expect(container.innerHTML).toBe(
      '<a href="mailto:hello@rookwood.example.com" aria-label="hello@rookwood.example.com">hello@<wbr>rookwood.example.com</a>',
    );
  });

  it("follows the club when it changes while the page is open", () => {
    function Name() {
      return <p>{useClub().name}</p>;
    }
    render(
      <>
        <Name />
        <ClubEmail />
      </>,
    );
    expect(screen.getByText("Rookwood Chess Club")).toBeInTheDocument();
    act(() => setClub(RIVERSIDE));
    expect(screen.getByText("Riverside Chess & Tea")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "hello@riverside.example" })).toHaveAttribute("href", "mailto:hello@riverside.example");
  });
});

describe("another club's homepage", () => {
  it("is headed with that club's name", () => {
    setClub(RIVERSIDE);
    render(
      <MemoryRouter>
        <Landing events={null} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { level: 1, name: "Riverside Chess & Tea" })).toBeInTheDocument();
  });
});
