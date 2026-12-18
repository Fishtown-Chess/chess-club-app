import { feedAddresses, functionsBase, isCalendarToken, sampleLines } from "./calendar";

// Made up. The comment at the end keeps a secret scanner from reporting it (runbook, "Publish the public copy").
const TOKEN = "0123456789abcdef".repeat(4); // gitleaks:allow

describe("the calendar feed's address", () => {
  it("is the calendar function under the Supabase URL, as webcal to subscribe and as it is to copy", () => {
    expect(feedAddresses("https://ref.supabase.co", TOKEN)).toEqual({
      webcal: `webcal://ref.supabase.co/functions/v1/calendar?token=${TOKEN}`,
      web: `https://ref.supabase.co/functions/v1/calendar?token=${TOKEN}`,
    });
    // The local stack is plain http, and a trailing slash is not doubled.
    expect(feedAddresses("http://127.0.0.1:54321/", TOKEN).webcal).toBe(`webcal://127.0.0.1:54321/functions/v1/calendar?token=${TOKEN}`);
    expect(functionsBase("https://ref.supabase.co//")).toBe("https://ref.supabase.co/functions/v1");
  });
});

describe("a calendar secret", () => {
  it("is 64 lowercase hex digits, as the database makes them", () => {
    expect(isCalendarToken(TOKEN)).toBe(true);
    expect(isCalendarToken(null)).toBe(false);
    expect(isCalendarToken("")).toBe(false);
    expect(isCalendarToken(TOKEN.slice(1))).toBe(false);
    expect(isCalendarToken(TOKEN.toUpperCase())).toBe(false);
    expect(isCalendarToken(`${TOKEN.slice(1)}g`)).toBe(false);
  });
});

describe("a sample email's lines", () => {
  it("splits the text into paragraphs and lines, and makes each 'Label: address' a link", () => {
    expect(
      sampleLines(
        "Hi Ellie,\n\nWhen: Friday, November 20, 2026, 7:00 PM (Rookwood time)\nCheck-in opens at 6:00 PM.\nAdd to calendar: data:text/calendar,X\nSubscribe to the calendar: webcal://x/feed\n\nStop calendar emails: https://club.example/unsubscribe?token=a\n",
      ),
    ).toEqual([
      [{ text: "Hi Ellie," }],
      [
        { text: "When: Friday, November 20, 2026, 7:00 PM (Rookwood time)" },
        { text: "Check-in opens at 6:00 PM." },
        { label: "Add to calendar", href: "data:text/calendar,X" },
        { label: "Subscribe to the calendar", href: "webcal://x/feed" },
      ],
      [{ label: "Stop calendar emails", href: "https://club.example/unsubscribe?token=a" }],
    ]);
  });
});
