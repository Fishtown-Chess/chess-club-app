/** What went wrong when a sign-in link or Google sent the player back to the app. */
export type ReturnError = "link-expired" | "failed";

/**
 * Supabase Auth reports a failed sign-in in the address it sends the player back to, in the
 * fragment or the query string. Read it before anything else touches the address: the Supabase
 * client clears the fragment and the route guards navigate away from it.
 */
export function readReturnError(address: { search: string; hash: string }): ReturnError | null {
  for (const part of [address.hash.replace(/^#/, ""), address.search]) {
    const params = new URLSearchParams(part);
    if (params.has("error") || params.has("error_code")) {
      return params.get("error_code") === "otp_expired" ? "link-expired" : "failed";
    }
  }
  return null;
}
