import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { AuthContext, type AuthValue, type Session } from "../auth/auth";
import type { CalendarStore } from "../calendar/calendar";
import type { HistoryGame, HistoryPage } from "../profile/history";
import {
  NameTakenError,
  type ClubRatingRecord,
  type LoadedProfile,
  type Profile,
  type ProfileStore,
} from "../profile/profile";
import { recordOf, type PlayerCard } from "../profile/card";
import { agreement, TERMS_VERSION, TermsChangedError } from "../terms/terms";
import { Me } from "./Me";
import { onAPhone } from "../test-widths";

const ID = "0c875af8-1111-4222-8333-444455556666";
const session: Session = { user: { id: ID, email: "rosa@example.com" }, profile: { displayName: "Rosa Rookie", confirmed: true }, roles: ["player"] };
const saved: Profile = { displayName: "Rosa Rookie", rating: 1432, ratingSource: "lichess_rapid", ratingHidden: false };
// What the store hands back: the profile, and whether the player has ever saved it themselves.
const loaded: LoadedProfile = { ...saved, confirmed: true };
/** A first sign-in by email: the database's made-up name, never saved. */
const unnamed: LoadedProfile = { displayName: "Player 0c875af8", rating: null, ratingSource: null, ratingHidden: false, confirmed: false };
/** A first sign-up with Google: a name came with it, and the player has not been here yet. */
const fromGoogle: LoadedProfile = { displayName: "Rosa Rookie", rating: null, ratingSource: null, ratingHidden: false, confirmed: false };

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const settle = (run: () => void = () => {}) => act(() => Promise.resolve().then(run));

function Where() {
  const location = useLocation();
  return (
    <>
      <output data-testid="path">{location.pathname}</output>
      <output data-testid="state">{JSON.stringify(location.state)}</output>
    </>
  );
}

/** A rating with no games behind it yet: what a player who has not played sees. */
const unplayed: ClubRatingRecord = { rating: 1432, gamesPlayed: 0, provisional: true, recent: [] };
/** And their games: none. */
const noGames: HistoryPage = { games: [], total: 0, seasons: [] };

/** Renders /me for a signed-in player whose stored profile is `profile`, and waits for it to load. */
async function show(
  profile: LoadedProfile | Promise<LoadedProfile> = loaded,
  rating: ClubRatingRecord = unplayed,
  history: HistoryPage = noGames,
  calendar: CalendarStore | null = null,
) {
  const saving = deferred();
  const store = {
    load: vi.fn<ProfileStore["load"]>(() => Promise.resolve(profile)),
    save: vi.fn<ProfileStore["save"]>(() => saving.promise),
    agree: vi.fn<ProfileStore["agree"]>(() => Promise.resolve()),
    loadRating: vi.fn<ProfileStore["loadRating"]>(() => Promise.resolve(rating)),
    loadHistory: vi.fn<ProfileStore["loadHistory"]>(() => Promise.resolve(history)),
    saveHeard: vi.fn<NonNullable<ProfileStore["saveHeard"]>>(() => Promise.resolve()),
  };
  const refreshing = deferred();
  const auth: AuthValue = {
    state: { status: "signed-in", session },
    refresh: vi.fn(() => refreshing.promise),
    signOut: () => Promise.resolve(),
  };
  const view = render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter initialEntries={["/me"]}>
        <Routes>
          <Route path="/me" element={<Me profiles={store} calendar={calendar} />} />
          <Route path="/" element={<h1>Tonight</h1>} />
        </Routes>
        <Where />
      </MemoryRouter>
    </AuthContext.Provider>,
  );
  await settle();
  return { store, saving, refreshing, auth, view };
}

const nameField = () => screen.getByLabelText<HTMLInputElement>("Name at the board");
const ratingField = () => screen.getByLabelText<HTMLInputElement>("Outside rating");
const sourceField = () => screen.getByLabelText<HTMLSelectElement>("Where it's from");
const hideSwitch = () => screen.getByRole<HTMLInputElement>("checkbox", { name: "Hide my rating from other players" });
const saveButton = () => screen.getByRole<HTMLButtonElement>("button", { name: /^Sav/ });
const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
const path = () => screen.getByTestId("path").textContent;
/** The tick that agrees to the rules and terms, on a first visit. */
const agreeBox = () => screen.getByRole<HTMLInputElement>("checkbox", { name: agreement() });

describe("the profile screen", () => {
  it("says it is fetching, then shows what is saved", async () => {
    const loading = deferred<LoadedProfile>();
    render(
      <AuthContext.Provider value={{ state: { status: "signed-in", session }, refresh: () => Promise.resolve(), signOut: () => Promise.resolve() }}>
        <MemoryRouter>
          <Me
            profiles={{
              load: () => loading.promise,
              save: () => Promise.resolve(),
              agree: () => Promise.resolve(),
              loadRating: () => Promise.resolve(unplayed),
              loadHistory: () => Promise.resolve(noGames),
            }}
          />
        </MemoryRouter>
      </AuthContext.Provider>,
    );
    expect(await screen.findByText("Loading your profile…")).toBeInTheDocument();
    await settle(() => loading.resolve(loaded));
    // Headed with the player's own name.
    expect(screen.getByRole("heading", { level: 1, name: "Rosa Rookie" })).toBeInTheDocument();
    expect(nameField()).toHaveValue("Rosa Rookie");
    expect(ratingField()).toHaveValue("1432");
    expect(sourceField()).toHaveValue("lichess_rapid");
  });

  it("loads the signed-in player's own profile", async () => {
    const { store } = await show();
    expect(store.load).toHaveBeenCalledExactlyOnceWith(ID);
  });

  it("sets the fields up for a phone", async () => {
    await show();
    expect(nameField()).toHaveAttribute("autocomplete", "name");
    // No longer than the rule takes, so a long name stops at the 40th character, not at Save.
    expect(nameField()).toHaveAttribute("maxlength", "40");
    expect(ratingField()).toHaveAttribute("inputmode", "numeric");
    expect([...sourceField().options].map((option) => option.text)).toEqual([
      "Pick one",
      "Chess.com rapid",
      "Lichess rapid",
      "USCF",
      "Somewhere else",
    ]);
  });

  it("says in one line what the outside rating is for, as the field's own description", async () => {
    await show();
    expect(ratingField()).toHaveAccessibleDescription("Only used to start your club rating.");
    // "How ratings work" ends the line, and is not read out as part of the field's description.
    expect(ratingField().closest("form")?.querySelector(".rating-help")).toHaveTextContent(
      "Only used to start your club rating. How ratings work",
    );
    expect(screen.queryByText(/quad/i)).not.toBeInTheDocument();
  });

  it("keeps the rest behind How ratings work: where a blank one starts, and that it stops mattering", async () => {
    await show();
    const blank = screen.getByText(/No rating\? Leave it blank and you start at 400\./);
    const settling = screen.getByText(
      "Your first few meetups will find your level, and a rating that's been away a while moves a little faster when you're back.",
    );
    const frozen = screen.getByText(
      "After your first rated game here your club rating stands on its own, and changing your outside rating won't move it.",
    );
    // Folded away until it is asked for, by a button that says whether it is open.
    const toggle = screen.getByRole("button", { name: "How ratings work" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    for (const paragraph of [blank, settling, frozen]) expect(paragraph).not.toBeVisible();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(document.getElementById(toggle.getAttribute("aria-controls")!)).toContainElement(blank);
    for (const paragraph of [blank, settling, frozen]) expect(paragraph).toBeVisible();
    expect(blank).toHaveTextContent(
      "Your club rating is the one we pair by. It starts from your outside rating: your rapid rating from Chess.com or Lichess, or your USCF rating.",
    );
    // And folds away again.
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(blank).not.toBeVisible();
  });

  it("puts the outside rating and where it is from on one row, and says what is wrong with each under it", async () => {
    await show(unnamed);
    const row = ratingField().closest(".field-row");
    expect(row).not.toBeNull();
    expect(row).toContainElement(sourceField());
    type(nameField(), "Rosa");
    type(ratingField(), "1432");
    fireEvent.click(saveButton());
    const problem = screen.getByRole("alert");
    expect(problem).toHaveTextContent("Say where that rating is from.");
    expect(row!.compareDocumentPosition(problem) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(sourceField()).toHaveAccessibleDescription("Say where that rating is from.");
  });

  it("shows whose account this is", async () => {
    await show();
    expect(screen.getByText("rosa@example.com")).toBeInTheDocument();
  });

  it("links to what we keep about you", async () => {
    await show();
    expect(screen.getByRole("link", { name: "What we keep about you" })).toHaveAttribute("href", "/privacy");
  });

  it("says so when the profile cannot be fetched", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    await show(Promise.reject(new Error("offline")));
    expect(screen.getByRole("alert")).toHaveTextContent("We couldn't fetch your profile. Check your connection and reload.");
    // No form to save, but still a way out: the header has no Sign out.
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(["Sign out"]);
    logged.mockRestore();
  });

  it("renders nothing in a build with no backend", () => {
    const { container } = render(
      <AuthContext.Provider value={{ state: { status: "signed-in", session }, refresh: () => Promise.resolve(), signOut: () => Promise.resolve() }}>
        <MemoryRouter>
          <Me profiles={null} />
        </MemoryRouter>
      </AuthContext.Provider>,
    );
    expect(container).toBeEmptyDOMElement();
  });
});

describe("a first visit", () => {
  it("asks for a name and does not offer the made-up one back", async () => {
    await show(unnamed);
    expect(screen.getByRole("heading", { level: 1, name: "What should we call you?" })).toBeInTheDocument();
    expect(nameField()).toHaveValue("");
  });

  it("saves, catches the session up, then goes on to how tonight works", async () => {
    const { store, saving, refreshing, auth } = await show(unnamed);
    type(nameField(), "  Rosa   Rookie ");
    type(ratingField(), "1432");
    type(sourceField(), "lichess_rapid");
    fireEvent.click(agreeBox());
    fireEvent.click(saveButton());

    expect(store.save).toHaveBeenCalledExactlyOnceWith(ID, saved, TERMS_VERSION);
    expect(saveButton()).toHaveTextContent("Saving");
    expect(saveButton()).toBeDisabled();
    expect(auth.refresh).not.toHaveBeenCalled();

    await settle(saving.resolve);
    expect(auth.refresh).toHaveBeenCalledOnce();
    // Not before the session knows the new name, or the route guard would send them straight back.
    expect(path()).toBe("/me");

    await settle(refreshing.resolve);
    expect(path()).toBe("/welcome");
    // The home screen was asked for straight after a first save. Here the first save goes on to
    // "How the night works", which hands the home screen the line that the account is set
    // up (HowTonightWorks.test.tsx).
    expect(screen.getByTestId("state")).toHaveTextContent('{"firstRun":true}');
  });
});

describe("how they heard about the club, on a first visit only", () => {
  const heardField = () => screen.getByLabelText<HTMLSelectElement>("How did you hear about us?");

  it("asks, optionally, with the brand guide's answers, and says who sees it", async () => {
    await show(unnamed);
    expect(heardField()).toHaveValue("");
    expect([...heardField().options].map((option) => option.text)).toEqual([
      "Rather not say",
      "Instagram",
      "Reddit",
      "A friend",
      "Walked by",
      "Somewhere else",
    ]);
    expect(heardField()).toHaveAccessibleDescription("Optional. Only you and the club's organizers see it, and we ask once.");
  });

  it("saves the profile exactly as before when it is left alone, and keeps no answer", async () => {
    const { store, saving, refreshing } = await show(unnamed);
    type(nameField(), "Rosa Rookie");
    fireEvent.click(agreeBox());
    fireEvent.click(saveButton());
    expect(store.save).toHaveBeenCalledExactlyOnceWith(
      ID,
      { displayName: "Rosa Rookie", rating: null, ratingSource: null, ratingHidden: false },
      TERMS_VERSION,
    );
    await settle(saving.resolve);
    await settle(refreshing.resolve);
    expect(path()).toBe("/welcome");
    expect(store.saveHeard).not.toHaveBeenCalled();
  });

  it("keeps the answer once the profile has saved, then goes on to how tonight works", async () => {
    const { store, saving, refreshing } = await show(unnamed);
    type(nameField(), "Rosa Rookie");
    type(heardField(), "friend");
    fireEvent.click(agreeBox());
    fireEvent.click(saveButton());
    // Not before the profile is saved: a name another member has would stop the save, and the
    // answer would be kept for a profile that has not been through the screen.
    expect(store.saveHeard).not.toHaveBeenCalled();
    await settle(saving.resolve);
    expect(store.saveHeard).toHaveBeenCalledExactlyOnceWith(ID, "friend");
    await settle(refreshing.resolve);
    expect(path()).toBe("/welcome");
  });

  // Both were added to the first visit at once. On a phone the form reads down: the
  // rating, how ratings work, the switch that hides it, then the one-time question, then Save.
  it("comes after the switch that hides a rating, both on the one form, and both are kept", async () => {
    const { store, saving } = await show(unnamed);
    // The agreement to the rules and terms is last of all, just above Save.
    const order = [ratingField(), screen.getByText("How ratings work"), hideSwitch(), heardField(), agreeBox(), saveButton()];
    for (const [before, after] of order.slice(0, -1).map((field, index) => [field, order[index + 1]!] as const)) {
      expect(before.compareDocumentPosition(after) & Node.DOCUMENT_POSITION_FOLLOWING, `${before.textContent || before.id} then ${after.textContent || after.id}`).toBeTruthy();
    }
    type(nameField(), "Rosa Rookie");
    fireEvent.click(hideSwitch());
    type(heardField(), "walked_by");
    fireEvent.click(agreeBox());
    fireEvent.click(saveButton());
    expect(store.save).toHaveBeenCalledExactlyOnceWith(
      ID,
      { displayName: "Rosa Rookie", rating: null, ratingSource: null, ratingHidden: true },
      TERMS_VERSION,
    );
    await settle(saving.resolve);
    expect(store.saveHeard).toHaveBeenCalledExactlyOnceWith(ID, "walked_by");
  });

  it("goes on all the same when the answer could not be kept", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const { store, saving, refreshing } = await show(fromGoogle);
    store.saveHeard.mockRejectedValue(new Error("offline"));
    type(heardField(), "instagram");
    fireEvent.click(agreeBox());
    fireEvent.click(saveButton());
    await settle(saving.resolve);
    await settle(refreshing.resolve);
    expect(store.saveHeard).toHaveBeenCalledExactlyOnceWith(ID, "instagram");
    expect(logged).toHaveBeenCalledWith("Could not keep how they heard", expect.any(Error));
    expect(path()).toBe("/welcome");
    logged.mockRestore();
  });

  it("is not asked again once the player has been through the screen", async () => {
    const { store, saving, refreshing } = await show();
    expect(screen.queryByLabelText("How did you hear about us?")).toBeNull();
    fireEvent.click(saveButton());
    await settle(saving.resolve);
    await settle(refreshing.resolve);
    expect(store.saveHeard).not.toHaveBeenCalled();
  });
});

describe("a first visit by a player who signed up with Google", () => {
  it("shows the name that came with the sign-in and asks whether it is the one they go by", async () => {
    await show(fromGoogle);
    expect(screen.getByRole("heading", { level: 1, name: "Is this the name you go by?" })).toBeInTheDocument();
    expect(screen.getByText(/It came with your sign-in\./)).toBeInTheDocument();
    expect(nameField()).toHaveValue("Rosa Rookie");
    // The rating question is the other reason they are here.
    expect(ratingField()).toHaveValue("");
    expect(ratingField()).toHaveAccessibleDescription("Optional. Only used to start your club rating.");
  });

  it("saves the name as it is, without the player changing anything, then goes on", async () => {
    const { store, saving, refreshing } = await show(fromGoogle);
    fireEvent.click(agreeBox());
    fireEvent.click(saveButton());
    expect(store.save).toHaveBeenCalledExactlyOnceWith(
      ID,
      { displayName: "Rosa Rookie", rating: null, ratingSource: null, ratingHidden: false },
      TERMS_VERSION,
    );
    await settle(saving.resolve);
    expect(path()).toBe("/me");
    await settle(refreshing.resolve);
    expect(path()).toBe("/welcome");
  });

  it("lets them change the name and add a rating before going on", async () => {
    const { store, saving, refreshing } = await show(fromGoogle);
    type(nameField(), "Rosa R.");
    type(ratingField(), "1432");
    type(sourceField(), "lichess_rapid");
    fireEvent.click(agreeBox());
    fireEvent.click(saveButton());
    expect(store.save).toHaveBeenCalledExactlyOnceWith(
      ID,
      { displayName: "Rosa R.", rating: 1432, ratingSource: "lichess_rapid", ratingHidden: false },
      TERMS_VERSION,
    );
    await settle(saving.resolve);
    await settle(refreshing.resolve);
    expect(path()).toBe("/welcome");
  });
});

describe("editing later", () => {
  it("stays on the screen and says it saved", async () => {
    const { store, saving, refreshing } = await show();
    type(nameField(), "Rosa R.");
    type(ratingField(), "");
    fireEvent.click(saveButton());
    expect(store.save).toHaveBeenCalledExactlyOnceWith(ID, { displayName: "Rosa R.", rating: null, ratingSource: null, ratingHidden: false });

    await settle(saving.resolve);
    await settle(refreshing.resolve);
    expect(path()).toBe("/me");
    expect(screen.getByText("Saved.")).toBeInTheDocument();
    expect(saveButton()).toBeEnabled();
    // The source went with the rating.
    expect(sourceField()).toHaveValue("");
  });

  // Save is held disabled while the save goes, and the keyboard dropped to the top.
  it("puts the keyboard on what the save made, \"Saved.\"", async () => {
    const { saving, refreshing } = await show();
    type(nameField(), "Rosa R.");
    saveButton().focus();
    fireEvent.click(saveButton());
    await settle(saving.resolve);
    await settle(refreshing.resolve);
    expect(screen.getByText("Saved.")).toHaveFocus();
  });

  it("puts the keyboard on the message when the save didn't go through", async () => {
    const { saving } = await show();
    type(nameField(), "Rosa R.");
    saveButton().focus();
    fireEvent.click(saveButton());
    await settle(() => saving.reject(new Error("offline")));
    expect(screen.getByRole("alert")).toHaveFocus();
  });

  it("is headed with the name as saved, not as it is being typed", async () => {
    const { saving, refreshing } = await show();
    const heading = () => screen.getByRole("heading", { level: 1 });
    expect(heading()).toHaveTextContent("Rosa Rookie");
    type(nameField(), "Rosa R.");
    expect(heading()).toHaveTextContent("Rosa Rookie");
    fireEvent.click(saveButton());
    await settle(saving.resolve);
    await settle(refreshing.resolve);
    expect(heading()).toHaveTextContent("Rosa R.");
  });

  it("calls the name the name at the board, and needs no sentence above the form to say so", async () => {
    await show();
    expect(nameField()).toBeInTheDocument();
    expect(screen.queryByText("This is the name on the pairings.")).toBeNull();
  });

  it("takes the note away once the player types again", async () => {
    const { saving, refreshing } = await show();
    fireEvent.click(saveButton());
    await settle(saving.resolve);
    await settle(refreshing.resolve);
    expect(screen.getByText("Saved.")).toBeInTheDocument();
    type(nameField(), "Rosa Rooke");
    expect(screen.queryByText("Saved.")).toBeNull();
  });

  it("saves once however many times the button is pressed", async () => {
    const { store } = await show();
    fireEvent.click(saveButton());
    fireEvent.submit(nameField().form!);
    expect(store.save).toHaveBeenCalledOnce();
  });
});

describe("hiding the rating", () => {
  it("is a switch in the form, off unless the player hid it, that says what it does and does not do", async () => {
    await show();
    expect(hideSwitch()).not.toBeChecked();
    expect(hideSwitch()).toHaveAccessibleDescription(
      "You and organizers still see it, and it still decides who you play.",
    );
  });

  it("is on for a player who hid it, and the profile still shows them their own rating", async () => {
    await show({ ...loaded, ratingHidden: true });
    expect(hideSwitch()).toBeChecked();
    expect(screen.getByRole("region", { name: "Club rating" })).toHaveTextContent("1432");
  });

  it("is saved with the rest of the form, and can be turned off again", async () => {
    const first = await show();
    fireEvent.click(hideSwitch());
    fireEvent.click(saveButton());
    expect(first.store.save).toHaveBeenCalledExactlyOnceWith(ID, { ...saved, ratingHidden: true });
    first.view.unmount();

    const again = await show({ ...loaded, ratingHidden: true });
    fireEvent.click(hideSwitch());
    fireEvent.click(saveButton());
    expect(again.store.save).toHaveBeenCalledExactlyOnceWith(ID, { ...saved, ratingHidden: false });
  });

  it("is there on a first visit too, for a newcomer who would rather not be a number from the start", async () => {
    const { store } = await show(unnamed);
    type(nameField(), "Rosa");
    fireEvent.click(hideSwitch());
    fireEvent.click(agreeBox());
    fireEvent.click(saveButton());
    expect(store.save).toHaveBeenCalledExactlyOnceWith(ID, { displayName: "Rosa", rating: null, ratingSource: null, ratingHidden: true }, TERMS_VERSION);
  });
});

describe("the end-of-night card's switch", () => {
  const cardSwitch = () => screen.queryByRole<HTMLInputElement>("checkbox", { name: "Show a card at the end of each meetup" });

  it("is on unless the player turned it off, and says what the card is", async () => {
    await show({ ...loaded, endOfNightCard: true });
    expect(cardSwitch()).toBeChecked();
    expect(cardSwitch()).toHaveAccessibleDescription(
      "A recap after your last game: your meetup, and who's coming next time.",
    );
  });

  it("is saved with the rest of the form, and can be turned on again", async () => {
    const first = await show({ ...loaded, endOfNightCard: true });
    fireEvent.click(cardSwitch()!);
    fireEvent.click(saveButton());
    expect(first.store.save).toHaveBeenCalledExactlyOnceWith(ID, { ...saved, endOfNightCard: false });
    first.view.unmount();

    const again = await show({ ...loaded, endOfNightCard: false });
    expect(cardSwitch()).not.toBeChecked();
    fireEvent.click(cardSwitch()!);
    fireEvent.click(saveButton());
    expect(again.store.save).toHaveBeenCalledExactlyOnceWith(ID, { ...saved, endOfNightCard: true });
  });

  it("goes with a save that keeps the outside rating as it is", async () => {
    const { store } = await show({ ...loaded, endOfNightCard: true }, { ...unplayed, gamesPlayed: 3 });
    await settle();
    fireEvent.click(cardSwitch()!);
    fireEvent.click(saveButton());
    expect(store.save).toHaveBeenCalledExactlyOnceWith(ID, { displayName: "Rosa Rookie", ratingHidden: false, endOfNightCard: false });
  });

  it("is not on a first visit, before there has been a night to end", async () => {
    await show(unnamed);
    expect(cardSwitch()).toBeNull();
  });
});

describe("the calendar emails' switch", () => {
  const emailSwitch = () => screen.queryByRole<HTMLInputElement>("checkbox", { name: "Send me calendar emails" });

  it("is on unless the player turned it off, and says which emails", async () => {
    await show({ ...loaded, calendarEmails: true });
    expect(emailSwitch()).toBeChecked();
    expect(emailSwitch()).toHaveAccessibleDescription(
      "When you sign up, when a space opens up for you, when a meetup of yours moves or is cancelled, and a reminder before a meetup if the club sends one. Sign-in emails come either way.",
    );
  });

  it("is saved with the rest of the form, and can be turned on again", async () => {
    const first = await show({ ...loaded, calendarEmails: true });
    fireEvent.click(emailSwitch()!);
    fireEvent.click(saveButton());
    expect(first.store.save).toHaveBeenCalledExactlyOnceWith(ID, { ...saved, calendarEmails: false });
    first.view.unmount();

    const again = await show({ ...loaded, calendarEmails: false });
    expect(emailSwitch()).not.toBeChecked();
    fireEvent.click(emailSwitch()!);
    fireEvent.click(saveButton());
    expect(again.store.save).toHaveBeenCalledExactlyOnceWith(ID, { ...saved, calendarEmails: true });
  });

  it("goes with a save that keeps the outside rating as it is", async () => {
    const { store } = await show({ ...loaded, calendarEmails: true }, { ...unplayed, gamesPlayed: 3 });
    await settle();
    fireEvent.click(emailSwitch()!);
    fireEvent.click(saveButton());
    expect(store.save).toHaveBeenCalledExactlyOnceWith(ID, { displayName: "Rosa Rookie", ratingHidden: false, calendarEmails: false });
  });

  it("is not on a first visit, and nor is the calendar's address", async () => {
    const loadFeed = vi.fn(() => Promise.resolve({ webcal: "webcal://x/feed", web: "https://x/feed" }));
    const calendar: CalendarStore = {
      loadFeed,
      newFeed: () => Promise.reject(new Error("not asked")),
      unsubscribe: () => Promise.reject(new Error("not asked")),
    };
    await show(unnamed, unplayed, noGames, calendar);
    expect(emailSwitch()).toBeNull();
    expect(screen.queryByRole("region", { name: "Your calendar" })).toBeNull();
    expect(loadFeed).not.toHaveBeenCalled();
  });

  it("has the calendar's address under the form once the player has been here before", async () => {
    const calendar: CalendarStore = {
      loadFeed: () => Promise.resolve({ webcal: "webcal://x/feed", web: "https://x/feed" }),
      newFeed: () => Promise.reject(new Error("not asked")),
      unsubscribe: () => Promise.reject(new Error("not asked")),
    };
    await show(loaded, unplayed, noGames, calendar);
    await settle();
    expect(screen.getByRole("region", { name: "Your calendar" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Subscribe in your calendar" })).toHaveAttribute("href", "webcal://x/feed");
  });
});

describe("what the form refuses", () => {
  it("a name another member already goes by, and asks for a last initial", async () => {
    const { store, saving, auth } = await show();
    type(nameField(), "Sam");
    fireEvent.click(saveButton());
    await settle(() => saving.reject(new NameTakenError()));
    expect(store.save).toHaveBeenCalledOnce();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Someone else here already goes by that name. Add a last initial, so the pairings can tell you apart.",
    );
    // It is the name's problem, shown at the name, not a failed save.
    expect(nameField()).toBeInvalid();
    expect(nameField()).toHaveFocus();
    expect(screen.queryByText(/didn't save/)).toBeNull();
    expect(auth.refresh).not.toHaveBeenCalled();
    expect(path()).toBe("/me");
    // The button is ready for the next try.
    expect(saveButton()).toBeEnabled();
  });

  it("a name that is too short, and puts the cursor there", async () => {
    const { store } = await show();
    type(nameField(), "R");
    fireEvent.click(saveButton());
    expect(screen.getByRole("alert")).toHaveTextContent("A name needs 2 to 40 characters.");
    expect(nameField()).toBeInvalid();
    expect(nameField()).toHaveFocus();
    expect(store.save).not.toHaveBeenCalled();
  });

  it("a rating out of range", async () => {
    const { store } = await show();
    type(ratingField(), "99999");
    fireEvent.click(saveButton());
    expect(screen.getByRole("alert")).toHaveTextContent(
      "A rating is a whole number from 100 to 3000. Leave it blank if you don't have one.",
    );
    expect(ratingField()).toHaveFocus();
    expect(store.save).not.toHaveBeenCalled();
  });

  it("a rating with nowhere it is from", async () => {
    const { store } = await show(unnamed);
    type(nameField(), "Rosa Rookie");
    type(ratingField(), "1432");
    fireEvent.click(saveButton());
    expect(screen.getByRole("alert")).toHaveTextContent("Say where that rating is from.");
    expect(sourceField()).toBeInvalid();
    expect(sourceField()).toHaveFocus();
    expect(store.save).not.toHaveBeenCalled();
  });

  it("clears the complaint when the player fixes it and saves", async () => {
    const { store } = await show();
    type(nameField(), "R");
    fireEvent.click(saveButton());
    type(nameField(), "Rosa");
    fireEvent.click(saveButton());
    expect(screen.queryByRole("alert")).toBeNull();
    expect(store.save).toHaveBeenCalledOnce();
  });
});

describe("when saving goes wrong", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("says so, keeps what was typed, and lets the player try again", async () => {
    const { saving, auth } = await show();
    type(nameField(), "Rosa R.");
    fireEvent.click(saveButton());
    await settle(() => saving.reject(new Error("offline")));
    expect(screen.getByRole("alert")).toHaveTextContent("That didn't save. Check your connection and try again.");
    expect(nameField()).toHaveValue("Rosa R.");
    expect(saveButton()).toBeEnabled();
    expect(auth.refresh).not.toHaveBeenCalled();
  });

  it("stays put on a first visit if the session cannot be caught up", async () => {
    const { saving, refreshing } = await show(unnamed);
    type(nameField(), "Rosa Rookie");
    fireEvent.click(agreeBox());
    fireEvent.click(saveButton());
    await settle(saving.resolve);
    await settle(() => refreshing.reject(new Error("offline")));
    expect(path()).toBe("/me");
    expect(screen.getByRole("alert")).toHaveTextContent("That didn't save. Check your connection and try again.");
  });
});

describe("the club's voice", () => {
  // design/design-system/README.md: plain words, no exclamation marks, no em dashes, no emoji.
  const offVoice = /[!—–]|\p{Extended_Pictographic}/u;

  it("holds on every state of the screen", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const seen: string[] = [];
    const look = () => seen.push(document.querySelector("section, p")?.closest("div")?.textContent ?? "");

    const first = await show(unnamed);
    look();
    fireEvent.click(saveButton()); // no name
    look();
    type(nameField(), "Rosa");
    type(ratingField(), "5");
    fireEvent.click(saveButton()); // bad rating
    look();
    type(ratingField(), "1400");
    fireEvent.click(saveButton()); // no source
    look();
    first.view.unmount();

    const later = await show();
    look();
    fireEvent.click(saveButton());
    look(); // saving
    await settle(later.saving.resolve);
    await settle(later.refreshing.resolve);
    look(); // saved
    later.view.unmount();

    const failing = await show();
    fireEvent.click(saveButton());
    await settle(() => failing.saving.reject(new Error("offline")));
    look();
    failing.view.unmount();

    await show(Promise.reject(new Error("offline")));
    look();

    expect(seen).toHaveLength(9);
    for (const text of seen) {
      expect(text.length).toBeGreaterThan(20);
      expect(text).not.toMatch(offVoice);
    }
    logged.mockRestore();
  });
});

describe("the club rating on the profile screen", () => {
  const section = () => within(screen.getByRole("region", { name: "Club rating" }));
  /** The player's games, which are under the form. */
  const list = () => within(screen.getByRole("region", { name: "Your games" }));
  const three: ClubRatingRecord = { rating: 1398, gamesPlayed: 3, provisional: true, recent: [] };
  const game = (gameId: string, round: number, opponent: string, result: HistoryGame["result"], before: number, after: number): HistoryGame => ({
    gameId,
    night: { id: "e2", name: "Swiss night 2", startsAt: "2026-11-20T00:00:00Z" },
    season: { id: "s1", name: "Season 1" },
    round,
    colour: "white",
    opponent: { userId: `u-${opponent}`, displayName: opponent },
    result,
    kind: "regular",
    rating: { before, after },
  });
  const twoGames: HistoryPage = {
    games: [game("g12", 2, "Priya Raman", "1-0", 1230, 1240), game("g11", 1, "Marcus Bell", "0-1", 1260, 1255)],
    total: 2,
    seasons: [{ id: "s1", name: "Season 1" }],
  };
  /** Whether `a` comes before `b` on the screen. */
  const before = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

  it("says a rating with no games behind it moves once a game is played", async () => {
    await show(loaded, { rating: 1432, gamesPlayed: 0, provisional: true, recent: [] });
    expect(section().getByText("1432")).toBeInTheDocument();
    expect(section().getByText("No rated games yet. Your first game here sets it moving.")).toBeInTheDocument();
    // And the games say what will turn up.
    expect(list().getByRole("status")).toHaveTextContent("No games yet. Each one shows up here once its result is final.");
    expect(list().queryByRole("list")).toBeNull();
  });

  it("leads with the rating, directly under the player's name, and keeps the games under the form", async () => {
    await show(loaded, three, twoGames);
    const heading = screen.getByRole("heading", { level: 1, name: "Rosa Rookie" });
    const rating = screen.getByRole("region", { name: "Club rating" });
    // Nothing between the page's heading and the rating.
    expect(heading.nextElementSibling).toBe(rating);
    expect(before(rating, nameField())).toBe(true);
    expect(before(saveButton(), screen.getByRole("region", { name: "Your games" }))).toBe(true);
    // The number is said once: the list below has the games, not the rating again.
    expect(screen.getAllByText("1398")).toHaveLength(1);
  });

  // On a laptop the profile is two panes: the stylesheet puts the games beside
  // the rest, by the room the shell has, so the page's order, and a phone's, stays as it was.
  it("is marked as a screen that goes wide, with the games a pane of their own", async () => {
    await show(loaded, three, twoGames);
    const page = screen.getByRole("heading", { level: 1, name: "Rosa Rookie" }).parentElement!;
    expect(page).toHaveClass("panel", "profile", "wide");
    // The games are a child of the page, beside the name, the rating, the season and the form.
    expect(screen.getByRole("region", { name: "Your games" }).parentElement).toBe(page);
    expect(screen.getByRole("region", { name: "Club rating" }).parentElement).toBe(page);
    expect(nameField().form?.parentElement).toBe(page);
  });

  it("keeps a first visit, which is only the form, in its narrow column", async () => {
    await show(unnamed);
    const page = screen.getByRole("heading", { level: 1, name: "What should we call you?" }).parentElement!;
    expect(page).toHaveClass("panel");
    expect(page).not.toHaveClass("wide");
  });

  it("links from the rating down to the games, and puts the keyboard on their heading", async () => {
    await show(loaded, three, twoGames);
    const link = section().getByRole("link", { name: "Your games" });
    const heading = list().getByRole("heading", { level: 2, name: "Your games" });
    // Its address is the games' own page, where a phone goes. On a laptop the games
    // are on the profile, so the tap goes down the page to them and the address stays.
    expect(link).toHaveAttribute("href", "/me/games");
    const scrolled = vi.fn();
    heading.scrollIntoView = scrolled;
    fireEvent.click(link);
    expect(scrolled).toHaveBeenCalledExactlyOnceWith({ block: "start" });
    expect(heading).toHaveFocus();
    // The address stays as it was: a reload does not land halfway down the page.
    expect(path()).toBe("/me");
  });

  it("on a phone, where the games are not on the profile, follows the link to their own page", async () => {
    await show(loaded, three, twoGames);
    onAPhone();
    const heading = screen.getByRole("heading", { level: 2, name: "Your games", hidden: true });
    const scrolled = vi.fn();
    heading.scrollIntoView = scrolled;
    fireEvent.click(section().getByRole("link", { name: "Your games" }));
    expect(scrolled).not.toHaveBeenCalled();
    expect(path()).toBe("/me/games");
  });

  it("says in one line that a rating is still settling while it is unsure, and promises no count of games", async () => {
    await show(loaded, three);
    expect(section().getByText("1398")).toBeInTheDocument();
    expect(section().getByText("Still settling after 3 rated games, so each game moves it further for now.")).toBeInTheDocument();
    expect(screen.queryByText(/first 10|first ten/i)).toBeNull();
    // Marked beside the number while it applies, in words, not colour.
    expect(section().getByText("Provisional")).toBeInTheDocument();
  });

  it("says still settling after one game in the singular", async () => {
    await show(loaded, { ...three, gamesPlayed: 1 });
    expect(section().getByText("Still settling after 1 rated game, so each game moves it further for now.")).toBeInTheDocument();
  });

  it("lists the player's own games under the form, a page of them, with each change as the database has it", async () => {
    // A corrected result replayed the ratings: the changes no longer run on from one game to the
    // next, and the screen shows each game's numbers and the rating as they are.
    const { store } = await show(loaded, { rating: 1250, gamesPlayed: 12, provisional: false, recent: [] }, twoGames);
    expect(section().getByText("1250")).toBeInTheDocument();
    expect(section().getByText("From 12 rated games.")).toBeInTheDocument();
    // The first page of everything: the address says nothing else.
    expect(store.loadHistory).toHaveBeenCalledExactlyOnceWith({ season: null, from: null, to: null, page: 1 });
    expect(list().getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "Round 2Priya RamanWon+10",
      "Round 1Marcus BellLost−5",
    ]);
    // In the list by night, and in the wide screen's table: the stylesheet shows one of them.
    expect(list().getAllByRole("link", { name: "Swiss night 2" }).map((link) => link.getAttribute("href"))).toEqual(["/nights/e2", "/nights/e2"]);
  });

  it("is not on a new player's first visit, which is for the name and keeps its order", async () => {
    const { store } = await show(unnamed);
    expect(screen.queryByRole("region", { name: "Club rating" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Your games" })).toBeNull();
    expect(store.loadRating).not.toHaveBeenCalled();
    expect(store.loadHistory).not.toHaveBeenCalled();
    // The heading, what the name is for, then the form: as it was.
    const heading = screen.getByRole("heading", { level: 1, name: "What should we call you?" });
    expect(heading.nextElementSibling).toHaveTextContent("This is the name on the pairings, so use one the people across the board will recognise.");
    expect(heading.nextElementSibling?.nextElementSibling).toBe(nameField().form);
    // The form's labels and its line of help are the later visits'. The short label no
    // longer says the rating can be left out, so the line does.
    expect(ratingField()).toHaveAccessibleDescription("Optional. Only used to start your club rating.");
    expect(screen.getByRole("button", { name: "How ratings work" })).toBeInTheDocument();
  });

  describe("what tonight did to it", () => {
    const NOW = new Date("2026-11-20T03:30:00Z");
    /** Tonight's night started at 7 PM in Rookwood, eight and a half hours before NOW. */
    const tonight = { id: "e3", startsAt: "2026-11-20T00:00:00Z" };
    const lastWeek = { id: "e2", startsAt: "2026-11-13T00:00:00Z" };
    const rated = (recent: ClubRatingRecord["recent"]): ClubRatingRecord => ({ rating: recent.at(-1)!.after, gamesPlayed: 12, provisional: false, recent });

    async function showAt(record: ClubRatingRecord) {
      render(
        <AuthContext.Provider value={{ state: { status: "signed-in", session }, refresh: () => Promise.resolve(), signOut: () => Promise.resolve() }}>
          <MemoryRouter>
            <Me
              now={() => NOW}
              profiles={{
                load: () => Promise.resolve(loaded),
                save: () => Promise.resolve(),
                agree: () => Promise.resolve(),
                loadRating: () => Promise.resolve(record),
                loadHistory: () => Promise.resolve(noGames),
              }}
            />
          </MemoryRouter>
        </AuthContext.Provider>,
      );
      await settle();
    }

    it("adds up tonight's games, beside the number", async () => {
      await showAt(
        rated([
          { before: 1190, after: 1200, night: lastWeek },
          { before: 1200, after: 1222, night: tonight },
          { before: 1222, after: 1216, night: tonight },
          { before: 1216, after: 1238, night: tonight },
        ]),
      );
      expect(section().getByText("+38 today")).toBeInTheDocument();
      expect(section().getByText("1238").closest(".rating-line")).toHaveTextContent("1238+38 today");
    });

    it("says a night that took the rating down, with a minus sign", async () => {
      await showAt(rated([{ before: 1230, after: 1223, night: tonight }]));
      expect(section().getByText("−7 today")).toBeInTheDocument();
    });

    it("says nothing once the night is not tonight's, or when it left the rating where it was", async () => {
      await showAt(rated([{ before: 1190, after: 1200, night: lastWeek }]));
      expect(section().queryByText(/today/)).toBeNull();
      cleanup();
      await showAt(
        rated([
          { before: 1200, after: 1210, night: tonight },
          { before: 1210, after: 1200, night: tonight },
        ]),
      );
      expect(section().getByText("1200")).toBeInTheDocument();
      expect(section().queryByText(/today/)).toBeNull();
    });
  });

  it("reads the rating and the games once, however much the player types in the form", async () => {
    const { store } = await show(loaded, three, twoGames);
    type(nameField(), "Rosa R.");
    fireEvent.click(hideSwitch());
    fireEvent.click(saveButton());
    expect(store.loadRating).toHaveBeenCalledExactlyOnceWith(ID);
    expect(store.loadHistory).toHaveBeenCalledOnce();
  });

  it("says when the rating cannot be fetched, and leaves the form and the games working", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <AuthContext.Provider value={{ state: { status: "signed-in", session }, refresh: () => Promise.resolve(), signOut: () => Promise.resolve() }}>
        <MemoryRouter>
          <Me
            profiles={{
              load: () => Promise.resolve(loaded),
              save: () => Promise.resolve(),
              agree: () => Promise.resolve(),
              loadRating: () => Promise.reject(new Error("offline")),
              loadHistory: () => Promise.resolve(twoGames),
            }}
          />
        </MemoryRouter>
      </AuthContext.Provider>,
    );
    await settle();
    expect(screen.getByRole("alert")).toHaveTextContent("We couldn't fetch your rating. Check your connection and reload.");
    expect(saveButton()).toBeEnabled();
    // The way down to the games does not wait on the rating, and nor do they.
    expect(section().getByRole("link", { name: "Your games" })).toBeInTheDocument();
    expect(list().getAllByRole("listitem")).toHaveLength(2);
    error.mockRestore();
  });

  it("says when the games cannot be fetched, and leaves the rating and the form working", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <AuthContext.Provider value={{ state: { status: "signed-in", session }, refresh: () => Promise.resolve(), signOut: () => Promise.resolve() }}>
        <MemoryRouter>
          <Me
            profiles={{
              load: () => Promise.resolve(loaded),
              save: () => Promise.resolve(),
              agree: () => Promise.resolve(),
              loadRating: () => Promise.resolve(three),
              loadHistory: () => Promise.reject(new Error("offline")),
            }}
          />
        </MemoryRouter>
      </AuthContext.Provider>,
    );
    await settle();
    expect(screen.getByRole("alert")).toHaveTextContent("We couldn't fetch your games. Check your connection and reload.");
    expect(section().getByText("1398")).toBeInTheDocument();
    expect(saveButton()).toBeEnabled();
    error.mockRestore();
  });
});

describe("the profile leads with the player's card", () => {
  const NOW = new Date("2026-11-20T03:30:00Z");
  const rated: ClubRatingRecord = { rating: 1238, gamesPlayed: 12, provisional: false, recent: [] };
  const night = (id: string, startsAt: string) => ({ id, name: `Swiss night ${id}`, startsAt });
  const card: PlayerCard = {
    player: { userId: ID, displayName: "Rosa Rookie", removed: false },
    ratingHidden: true,
    rating: { rating: 1238, gamesPlayed: 12, provisional: false },
    nights: [
      { night: night("1", "2026-10-30T23:00:00Z"), rating: 1190 },
      { night: night("2", "2026-11-06T23:00:00Z"), rating: 1216 },
      { night: night("3", "2026-11-13T23:00:00Z"), rating: 1238 },
    ],
    record: recordOf([
      { colour: "white", opponent: "o1", result: "1-0", change: 14 },
      { colour: "black", opponent: "o2", result: "1/2-1/2", change: -2 },
      { colour: "white", opponent: null, result: "+/-", change: null },
    ]),
    seasons: [
      { season: { id: "s2", name: "Autumn season", startsOn: "2026-09-01" }, place: 3, points: 86, nightsPlayed: 6 },
      { season: { id: "s1", name: "Spring season", startsOn: "2026-03-01" }, place: 1, points: 1, nightsPlayed: 1 },
    ],
    gameCount: 3,
  };

  async function showWith(loadCard: ProfileStore["loadCard"], profile: LoadedProfile = loaded) {
    render(
      <AuthContext.Provider value={{ state: { status: "signed-in", session }, refresh: () => Promise.resolve(), signOut: () => Promise.resolve() }}>
        <MemoryRouter>
          <Me
            now={() => NOW}
            profiles={{
              load: () => Promise.resolve(profile),
              save: () => Promise.resolve(),
              agree: () => Promise.resolve(),
              loadRating: () => Promise.resolve(rated),
              loadHistory: () => Promise.resolve(noGames),
              ...(loadCard ? { loadCard } : {}),
            }}
          />
        </MemoryRouter>
      </AuthContext.Provider>,
    );
    await settle();
  }

  it("draws the rating night by night under the number, one dashed line with a dot a night, with words", async () => {
    const loadCard = vi.fn<NonNullable<ProfileStore["loadCard"]>>(() => Promise.resolve(card));
    await showWith(loadCard);
    expect(loadCard).toHaveBeenCalledExactlyOnceWith(ID);
    const rating = within(screen.getByRole("region", { name: "Club rating" }));
    const line = rating.getByRole("img", { name: "Rating over your last 3 meetups, from 1190 to 1238." });
    expect(line.querySelectorAll("line")).toHaveLength(3);
    // The one drawing on the profile: the design system allows one dashed red line to a screen.
    expect(document.querySelectorAll("svg")).toHaveLength(1);
    // The player sees their own, though they hid it from everyone else.
    expect(rating.getByText("1238", { selector: ".rating-number" })).toBeInTheDocument();
    expect(screen.queryByText("Rating hidden")).toBeNull();
  });

  it("has the record and the seasons under the rating, above the form", async () => {
    await showWith(() => Promise.resolve(card));
    const record = screen.getByRole("region", { name: "Record" });
    expect(screen.getByRole("region", { name: "Club rating" }).nextElementSibling).toBe(record);
    expect(within(record).getByRole("table")).toBeInTheDocument();
    expect(within(record).getByRole("row", { name: /^Rating change/ })).toHaveTextContent("+12+14−2");
    expect(within(record).getByText("Byes 1 · Opponent didn't come 0 · Not there 0")).toBeInTheDocument();
    const seasons = screen.getByRole("region", { name: "Seasons" });
    expect(record.nextElementSibling).toBe(seasons);
    expect(seasons.compareDocumentPosition(nameField()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Each a link to its table, with the player's row marked.
    expect(within(seasons).getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["Autumn season 3rd · 86 pts · 6 meetups", `/season/s2?player=${ID}`],
      ["Spring season 1st · 1 pt · 1 meetup", `/season/s1?player=${ID}`],
    ]);
  });

  it("says when the line starts, before a second night", async () => {
    await showWith(() => Promise.resolve({ ...card, nights: card.nights.slice(0, 1) }));
    expect(screen.getByText("The line starts after your second meetup.")).toBeInTheDocument();
    expect(document.querySelector("svg")).toBeNull();
  });

  it("is not there when it could not be fetched, or on a first visit, and the rest still is", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    await showWith(() => Promise.reject(new Error("offline")));
    expect(screen.queryByRole("region", { name: "Record" })).toBeNull();
    expect(screen.getByRole("region", { name: "Club rating" })).toHaveTextContent("1238");
    logged.mockRestore();
    cleanup();

    const loadCard = vi.fn<NonNullable<ProfileStore["loadCard"]>>(() => Promise.resolve(card));
    await showWith(loadCard, unnamed);
    expect(loadCard).not.toHaveBeenCalled();
    expect(screen.queryByRole("region", { name: "Record" })).toBeNull();
  });

  it("is not there with a store that cannot say", async () => {
    await showWith(undefined);
    expect(screen.getByRole("region", { name: "Club rating" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Seasons" })).toBeNull();
  });
});

describe("signing out", () => {
  it("is a quiet link to look at, a button to use, at the foot of the profile, and signs out on one tap", async () => {
    const signOut = vi.fn(() => Promise.resolve());
    render(
      <AuthContext.Provider value={{ state: { status: "signed-in", session }, refresh: () => Promise.resolve(), signOut }}>
        <MemoryRouter>
          <Me
            profiles={{
              load: () => Promise.resolve(loaded),
              save: () => Promise.resolve(),
              agree: () => Promise.resolve(),
              loadRating: () => Promise.resolve(unplayed),
              loadHistory: () => Promise.resolve(noGames),
            }}
          />
        </MemoryRouter>
      </AuthContext.Provider>,
    );
    await settle();
    const button = screen.getByRole("button", { name: "Sign out" });
    expect(button).toHaveClass("button-quiet", "sign-out");
    // The last thing on the screen, under everything a player comes here for.
    expect(button.parentElement?.lastElementChild).toBe(button);
    expect(signOut).not.toHaveBeenCalled();
    fireEvent.click(button);
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it("is there on a new player's first visit too", async () => {
    await show(unnamed);
    expect(screen.getByRole("button", { name: "Sign out" })).toBeInTheDocument();
  });
});

// A new account's first save agrees to the rules and terms, and says they are the club's youngest age or older.
describe("agreeing to the rules and terms on a first visit", () => {
  it("asks with one tick, last before Save, with a link to each page that keeps the form as it is", async () => {
    await show(unnamed);
    const box = agreeBox();
    expect(box).not.toBeChecked();
    expect(box).toBeRequired();
    expect(box.compareDocumentPosition(saveButton()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const label = box.closest("label")!;
    for (const [name, href] of [
      ["rules of engagement", "/rules"],
      ["terms of use", "/terms"],
    ] as const) {
      const link = within(label).getByRole("link", { name });
      expect(link).toHaveAttribute("href", href);
      // A new tab, so the name typed above is still there when they come back.
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAccessibleDescription("Opens in a new tab");
    }
  });

  it("asks a player who signed up with Google too", async () => {
    await show(fromGoogle);
    expect(agreeBox()).toBeInTheDocument();
  });

  it("will not save without the tick, says why, and puts the keyboard on the box", async () => {
    const { store } = await show(unnamed);
    type(nameField(), "Rosa Rookie");
    fireEvent.click(saveButton());
    expect(store.save).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Tick the box to say you're 18 or older and you agree.");
    expect(agreeBox()).toHaveFocus();
    expect(agreeBox()).toHaveAttribute("aria-invalid", "true");
    expect(agreeBox()).toHaveAccessibleDescription("Tick the box to say you're 18 or older and you agree.");

    // Ticking it takes the problem away; saving then goes ahead with the agreement.
    fireEvent.click(agreeBox());
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(saveButton());
    expect(store.save).toHaveBeenCalledExactlyOnceWith(
      ID,
      { displayName: "Rosa Rookie", rating: null, ratingSource: null, ratingHidden: false },
      TERMS_VERSION,
    );
  });

  it("says a problem with the name first, and the tick once the rest is right", async () => {
    await show(unnamed);
    fireEvent.click(saveButton());
    expect(screen.getByRole("alert")).toHaveTextContent("A name needs 2 to 40 characters.");
    expect(nameField()).toHaveFocus();
    type(nameField(), "Rosa Rookie");
    fireEvent.click(saveButton());
    expect(screen.getByRole("alert")).toHaveTextContent("Tick the box");
  });

  it("says to reload when the rules and terms changed while the page was open", async () => {
    const { store, saving } = await show(unnamed);
    type(nameField(), "Rosa Rookie");
    fireEvent.click(agreeBox());
    fireEvent.click(saveButton());
    await settle(() => saving.reject(new TermsChangedError()));
    expect(path()).toBe("/me");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "The rules and terms changed while this page was open. Reload the page to read them, then save.",
    );
    expect(saveButton()).toBeEnabled();
    expect(store.save).toHaveBeenCalledOnce();
  });

  it("is not on the profile once it is saved: a later save carries no agreement", async () => {
    const { store } = await show();
    expect(screen.queryByRole("checkbox", { name: agreement() })).toBeNull();
    type(nameField(), "Rosa R.");
    fireEvent.click(saveButton());
    expect(store.save).toHaveBeenCalledExactlyOnceWith(ID, { displayName: "Rosa R.", rating: 1432, ratingSource: "lichess_rapid", ratingHidden: false });
  });

  it("links to the three pages anyone can read, at the foot", async () => {
    await show();
    expect(screen.getByRole("link", { name: "How we play" })).toHaveAttribute("href", "/rules");
    expect(screen.getByRole("link", { name: "Terms of use" })).toHaveAttribute("href", "/terms");
    expect(screen.getByRole("link", { name: "What we keep about you" })).toHaveAttribute("href", "/privacy");
  });

  it("links to how to volunteer or host a night, on How we play", async () => {
    await show();
    expect(screen.getByRole("link", { name: "Volunteer or host a meetup" })).toHaveAttribute("href", "/rules#help-or-host");
  });
});

describe("the outside rating after the first rated game", () => {
  /** A player with rated games behind them: the outside rating no longer counts. */
  const played: ClubRatingRecord = { rating: 1398, gamesPlayed: 3, provisional: true, recent: [] };
  const help = () => document.querySelector(".rating-help");

  it("can be changed until the first rated game, as before", async () => {
    const { store, saving, refreshing } = await show(loaded, unplayed);
    expect(ratingField()).toHaveValue("1432");
    expect(ratingField()).toHaveAccessibleDescription("Only used to start your club rating.");
    type(ratingField(), "1500");
    fireEvent.click(saveButton());
    expect(store.save).toHaveBeenCalledExactlyOnceWith(ID, { ...saved, rating: 1500 });
    await settle(saving.resolve);
    await settle(refreshing.resolve);
    expect(screen.getByText("Saved.")).toBeInTheDocument();
  });

  it("is a line saying where the club rating started once there is one, in place of the two fields", async () => {
    await show(loaded, played);
    expect(screen.queryByLabelText("Outside rating")).toBeNull();
    expect(screen.queryByLabelText("Where it's from")).toBeNull();
    expect(help()).toHaveTextContent("Your club rating started from 1432 (Lichess rapid). How ratings work");
    // The line about what the field is for goes with the field.
    expect(screen.queryByText(/Only used to start your club rating/)).toBeNull();
    // How ratings work still has the rest, that changing it after the first rated game moves nothing among it.
    fireEvent.click(screen.getByRole("button", { name: "How ratings work" }));
    expect(
      screen.getByText("After your first rated game here your club rating stands on its own, and changing your outside rating won't move it."),
    ).toBeVisible();
  });

  it("says where the club rating started without one, from the start every player without one gets", async () => {
    await show({ ...loaded, rating: null, ratingSource: null }, played);
    expect(help()).toHaveTextContent("Your club rating started at 400. How ratings work");
  });

  it("says no source in brackets for a rating from somewhere else", async () => {
    await show({ ...loaded, rating: 1500, ratingSource: "other" }, { ...played, gamesPlayed: 1 });
    expect(help()).toHaveTextContent("Your club rating started from 1500. How ratings work");
  });

  it("is left out of a save, which keeps the line as it was", async () => {
    const { store, saving, refreshing } = await show(loaded, played);
    type(nameField(), "Rosa R.");
    fireEvent.click(hideSwitch());
    fireEvent.click(saveButton());
    // Neither the rating nor where it is from is written: the database keeps them as they are.
    expect(store.save).toHaveBeenCalledExactlyOnceWith(ID, { displayName: "Rosa R.", ratingHidden: true });
    await settle(saving.resolve);
    await settle(refreshing.resolve);
    expect(screen.getByText("Saved.")).toBeInTheDocument();
    expect(help()).toHaveTextContent("Your club rating started from 1432 (Lichess rapid).");
  });

  it("is neither the fields nor the line until the rating has arrived", async () => {
    const rating = deferred<ClubRatingRecord>();
    render(
      <AuthContext.Provider value={{ state: { status: "signed-in", session }, refresh: () => Promise.resolve(), signOut: () => Promise.resolve() }}>
        <MemoryRouter>
          <Me
            profiles={{
              load: () => Promise.resolve(loaded),
              save: () => Promise.resolve(),
              agree: () => Promise.resolve(),
              loadRating: () => rating.promise,
              loadHistory: () => Promise.resolve(noGames),
            }}
          />
        </MemoryRouter>
      </AuthContext.Provider>,
    );
    await settle();
    expect(nameField()).toHaveValue("Rosa Rookie");
    expect(screen.queryByLabelText("Outside rating")).toBeNull();
    expect(help()).toBeNull();
    await settle(() => rating.resolve(unplayed));
    expect(ratingField()).toHaveValue("1432");
  });

  it("is still offered when the rating cannot be fetched: the database refuses a change that no longer counts", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <AuthContext.Provider value={{ state: { status: "signed-in", session }, refresh: () => Promise.resolve(), signOut: () => Promise.resolve() }}>
        <MemoryRouter>
          <Me
            profiles={{
              load: () => Promise.resolve(loaded),
              save: () => Promise.resolve(),
              agree: () => Promise.resolve(),
              loadRating: () => Promise.reject(new Error("offline")),
              loadHistory: () => Promise.resolve(noGames),
            }}
          />
        </MemoryRouter>
      </AuthContext.Provider>,
    );
    await settle();
    expect(ratingField()).toHaveValue("1432");
    error.mockRestore();
  });
});
