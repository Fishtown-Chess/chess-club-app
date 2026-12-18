import { DEFAULT_WORDING } from "../wording/defaults";
import { setWording } from "../wording/wording";
import { agreement, needsAgreement, TERMS_VERSION } from "./terms";

// The version is kept in two places: here, and the database's terms_version(), which refuses an
// agreement to any other. Each migration that raises it replaces the function, so the newest
// definition in the migrations is the one the database has. The folder may hold a history of
// migrations or one that makes the whole database, written by pg_dump in capitals.
const migrations = import.meta.glob<string>("../../../../supabase/migrations/*.sql", {
  query: "?raw",
  import: "default",
  eager: true,
});

/** The number the newest definition of public.terms_version() returns. */
function databaseVersion(): number {
  const definitions = Object.keys(migrations)
    .sort()
    .flatMap((name) => [...(migrations[name] ?? "").matchAll(/function public\.terms_version\(\)[^;]*?\$\$\s*select\s+(\d+)\s*;\s*\$\$/gi)]);
  const newest = definitions.at(-1)?.[1];
  if (newest === undefined) throw new Error("No migration defines public.terms_version()");
  return Number(newest);
}

const ID = "a0000000-0000-4000-8000-000000000020";
const agreedTo = (termsVersion: number | null) => ({ displayName: "Ellie Park", confirmed: true, termsVersion });

describe("the version of the rules and terms", () => {
  it("is the one the database asks for", () => {
    expect(TERMS_VERSION).toBe(databaseVersion());
  });

  it("is a whole number from 1", () => {
    expect(Number.isInteger(TERMS_VERSION) && TERMS_VERSION >= 1).toBe(true);
  });
});

describe("whether a player is asked to agree first", () => {
  it("asks a player who signed up before there was anything to agree to", () => {
    expect(needsAgreement(agreedTo(null), ID)).toBe(true);
  });

  it("asks a player who agreed to an older version", () => {
    expect(needsAgreement(agreedTo(TERMS_VERSION - 1), ID)).toBe(true);
  });

  it("does not ask a player who agreed to this one, or to a newer one than this page knows", () => {
    expect(needsAgreement(agreedTo(TERMS_VERSION), ID)).toBe(false);
    expect(needsAgreement(agreedTo(TERMS_VERSION + 1), ID)).toBe(false);
  });

  it("leaves a new account to agree on the profile screen, in its first save", () => {
    expect(needsAgreement({ displayName: "Gina Okafor", confirmed: false, termsVersion: null }, ID)).toBe(false);
    // Still on the name the database made up: the profile screen comes first.
    expect(needsAgreement({ displayName: "Player a0000000", confirmed: true, termsVersion: null }, ID)).toBe(false);
  });

  it("does not ask when it cannot tell", () => {
    expect(needsAgreement({ displayName: "Ellie Park", confirmed: true }, ID)).toBe(false);
  });
});

describe("the words of the agreement", () => {
  afterEach(() => setWording(DEFAULT_WORDING));

  it("are the ticket's, in the club's voice", () => {
    expect(agreement()).toBe("I'm 18 or older, and I agree to the rules of engagement and terms of use");
    expect(agreement()).not.toMatch(/[—!]/);
  });

  it("say the age the club's terms give", () => {
    setWording({ ...DEFAULT_WORDING, terms: { ...DEFAULT_WORDING.terms, minimumAge: 21 } });
    expect(agreement()).toBe("I'm 21 or older, and I agree to the rules of engagement and terms of use");
  });
});
