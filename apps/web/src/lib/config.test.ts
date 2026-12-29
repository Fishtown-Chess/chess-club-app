import { readConfig } from "./config";

const good = { VITE_SUPABASE_URL: "http://127.0.0.1:54321", VITE_SUPABASE_ANON_KEY: "anon-key" };

describe("readConfig", () => {
  it("returns both values when they are set", () => {
    expect(readConfig(good)).toEqual({ supabaseUrl: "http://127.0.0.1:54321", supabaseAnonKey: "anon-key" });
  });

  it("names the missing variable and how to fix it", () => {
    expect(() => readConfig({ ...good, VITE_SUPABASE_ANON_KEY: undefined })).toThrow(
      /Missing VITE_SUPABASE_ANON_KEY\. Copy apps\/web\/\.env\.example/,
    );
  });

  it("names both when both are missing", () => {
    expect(() => readConfig({})).toThrow("Missing VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.");
  });

  it("treats blank values as missing, as in a fresh copy of .env.example", () => {
    expect(() => readConfig({ ...good, VITE_SUPABASE_ANON_KEY: "  " })).toThrow("Missing VITE_SUPABASE_ANON_KEY.");
  });

  it.each(["not a url", "localhost:54321", "ftp://example.com"])("rejects %s as the URL", (url) => {
    expect(() => readConfig({ ...good, VITE_SUPABASE_URL: url })).toThrow(
      "VITE_SUPABASE_URL must be an http or https URL",
    );
  });

  it("accepts an https project URL", () => {
    expect(readConfig({ ...good, VITE_SUPABASE_URL: "https://abc.supabase.co" }).supabaseUrl).toBe(
      "https://abc.supabase.co",
    );
  });

  // Both are off unless the build names them.
  it("leaves the bot check and page views out unless the build has them, and reads them when it does", () => {
    const plain = readConfig(good);
    expect(plain).not.toHaveProperty("turnstileSiteKey");
    expect(plain).not.toHaveProperty("goatCounterUrl");
    expect(readConfig({ ...good, VITE_TURNSTILE_SITE_KEY: " 0x4AAA ", VITE_GOATCOUNTER_URL: "https://example.goatcounter.com/count" })).toMatchObject({
      turnstileSiteKey: "0x4AAA",
      goatCounterUrl: "https://example.goatcounter.com/count",
    });
    expect(readConfig({ ...good, VITE_TURNSTILE_SITE_KEY: "", VITE_GOATCOUNTER_URL: "  " })).toEqual(plain);
  });

  it("reads the meetup rooms' Worker's address when the club runs one", () => {
    expect(readConfig({ ...good, VITE_ROOM_URL: " https://rooms.example.com " }).roomUrl).toBe("https://rooms.example.com");
    expect(readConfig(good)).not.toHaveProperty("roomUrl");
  });
});
