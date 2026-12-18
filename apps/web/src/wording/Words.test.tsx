import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { DEFAULT_INITIAL_RATING } from "@fscc/rules";
import { DEMO_CLUB } from "../demo/club";
import { DEFAULT_WORDING } from "./defaults";
import type { Says, Wording } from "./types";
import { setWording, theWording } from "./wording";
import { plainWords } from "./marks";
import { Said } from "./Words";

const EMAIL = DEMO_CLUB.contactEmail;

const show = (says: Says) =>
  render(
    <MemoryRouter>
      <p data-testid="line">
        <Said says={says} />
      </p>
    </MemoryRouter>,
  );

const line = () => screen.getByTestId("line");

describe("a text of the wording, as the page shows it", () => {
  it("leaves plain words as they are", () => {
    show('Respect "no" the first time.');
    expect(line().innerHTML).toBe('Respect "no" the first time.');
  });

  it("makes a link to a page of the app, through the router, and an ordinary one to anywhere else", () => {
    show("See [how we play](/rules), or [the federation's handbook](https://example.org/handbook).");
    expect(line()).toHaveTextContent("See how we play, or the federation's handbook.");
    expect(screen.getByRole("link", { name: "how we play" })).toHaveAttribute("href", "/rules");
    expect(screen.getByRole("link", { name: "the federation's handbook" })).toHaveAttribute("href", "https://example.org/handbook");
  });

  it("puts in the club's name, its youngest age and the starting rating", () => {
    show("{club} takes players of {age} and over, who start at {starting-rating}.");
    expect(line()).toHaveTextContent(
      `${DEMO_CLUB.name} takes players of ${DEFAULT_WORDING.terms.minimumAge} and over, who start at ${DEFAULT_INITIAL_RATING}.`,
    );
  });

  it("puts in the club's address as a link to write to it, whole or allowed to wrap after the @", () => {
    const { unmount } = show("Write to {email}.");
    expect(line()).toHaveTextContent(`Write to ${EMAIL}.`);
    expect(screen.getByRole("link", { name: EMAIL })).toHaveAttribute("href", `mailto:${EMAIL}`);
    expect(line().querySelector("wbr")).toBeNull();
    unmount();
    show("Write to {email-breaks}.");
    expect(screen.getByRole("link", { name: EMAIL })).toHaveAttribute("href", `mailto:${EMAIL}`);
    expect(line().querySelector("a wbr")).not.toBeNull();
  });

  it("leaves braces and brackets it has no meaning for as they were written", () => {
    show("Pick {touch-move} or [take-backs].");
    expect(line().innerHTML).toBe("Pick {touch-move} or [take-backs].");
  });

  it("sets a list under the sentence that leads into it, as bullets or as numbered steps", () => {
    const { unmount } = show({ lead: "A game is a draw when:", items: ["Both agree.", "Write to {email}."] });
    expect(line().firstChild?.textContent).toBe("A game is a draw when:");
    expect([...line().querySelectorAll("ul > li")].map((item) => item.textContent)).toEqual(["Both agree.", `Write to ${EMAIL}.`]);
    unmount();
    show({ numbered: true, items: ["Stop the clock.", "Ask."] });
    expect([...line().querySelectorAll("ol > li")].map((item) => item.textContent)).toEqual(["Stop the clock.", "Ask."]);
    expect(line().firstElementChild?.tagName).toBe("OL");
  });
});

describe("a text of the wording, as words alone", () => {
  it("reads a link as its label and a name as what it stands for", () => {
    expect(plainWords("Read [the terms](/terms), then write to {email} or {email-breaks} at {club}. You are {age}.")).toBe(
      `Read the terms, then write to ${EMAIL} or ${EMAIL} at ${DEMO_CLUB.name}. You are ${DEFAULT_WORDING.terms.minimumAge}.`,
    );
  });
});

describe("the wording in force", () => {
  afterEach(() => setWording(DEFAULT_WORDING));

  it("is the one that was set last", () => {
    const other: Wording = { ...DEFAULT_WORDING, landing: { tagline: "Another club." } };
    setWording(other);
    expect(theWording()).toBe(other);
  });
});

// What a checkout with no club's files reads: it has to stand for any club, anywhere.
describe("the core's own wording", () => {
  const everyWord = JSON.stringify(DEFAULT_WORDING);

  it("names no club, city, country or service of one club's choosing", () => {
    expect(everyWord).not.toMatch(/Rookwood|Pennsylvania|United States|Zoho/);
  });

  it("follows the copy rules: no em dashes, no exclamation marks and no emojis", () => {
    expect(everyWord).not.toMatch(/[—–!]|\p{Extended_Pictographic}/u);
  });

  it("leaves what only a club knows unsaid: a promise, a line for the door, a promise about money, a mailbox and a place", () => {
    expect(DEFAULT_WORDING.landing.promise).toBeUndefined();
    expect(DEFAULT_WORDING.landing.signIn).toBeUndefined();
    expect(DEFAULT_WORDING.terms.pledge).toBeUndefined();
    expect(DEFAULT_WORDING.privacy.mailbox).toBeUndefined();
    expect(DEFAULT_WORDING.privacy.storedIn).toBeUndefined();
  });
});
