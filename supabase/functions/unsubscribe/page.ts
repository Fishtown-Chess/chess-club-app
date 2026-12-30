// The unsubscribe function's work: a small page in the club's voice, and the
// one write. Opening the link (GET) only shows a button; the button (POST) turns the emails off. Mail
// scanners open every link in an email to look at it, so a GET that unsubscribed would turn people's
// emails off without them knowing. A mail app's own "Unsubscribe" (RFC 8058, the List-Unsubscribe
// headers every email carries) POSTs to the same address, and is done at once.
import { type Club, escapeHtml } from "../../../packages/rules/src/index.ts";

/** The one write: unsubscribe_calendar_emails() in the database. True when the token is a player's. */
export type Unsubscribe = (token: string) => Promise<boolean>;

const TOKEN = /^[0-9a-f]{64}$/;

function page(status: number, title: string, body: string, club: Pick<Club, "name">): Response {
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)}</title>
<style>
  body { background: #141210; color: #F2D4A6; font: 16px/1.5 system-ui, sans-serif; margin: 0; padding: 32px 20px; }
  main { max-width: 32rem; }
  /* The design tokens' dark ground, text and red-text (design/design-system/tokens.json). */
  h1 { font-size: 24px; margin: 0 0 16px; }
  button { background: #F2D4A6; color: #141210; border: 0; border-radius: 4px; font: inherit; min-height: 48px; padding: 0 20px; }
  button:focus-visible { outline: 2px solid #E8774F; outline-offset: 2px; }
</style>
</head>
<body>
<main>
<h1>${escapeHtml(title)}</h1>
${body}
<p>${escapeHtml(club.name)}</p>
</main>
</body>
</html>
`;
  return new Response(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      // The web app's /unsubscribe page POSTs here from another origin and reads the answer, to say
      // "Done" or "This link doesn't work". Nothing here is secret beyond the token the caller sent.
      "Access-Control-Allow-Origin": "*",
    },
  });
}

const badLink = (club: Pick<Club, "name">) =>
  page(
    404,
    "This link doesn't work",
    "<p>It may have been copied only in part. You can turn calendar emails off on your profile in the app.</p>",
    club,
  );

/** The token from the address, or from a form's field. */
async function tokenOf(request: Request, url: URL): Promise<string> {
  const fromUrl = url.searchParams.get("token");
  if (fromUrl) return fromUrl;
  if ((request.headers.get("Content-Type") ?? "").includes("application/x-www-form-urlencoded")) {
    const form = new URLSearchParams(await request.text());
    return form.get("token") ?? "";
  }
  return "";
}

/** Answers one request. `club` is whose page it is: its name is at the foot. */
export async function unsubscribeResponse(
  request: Request,
  unsubscribe: Unsubscribe,
  club: Pick<Club, "name">,
): Promise<Response> {
  const url = new URL(request.url);
  if (request.method === "GET" || request.method === "HEAD") {
    const token = url.searchParams.get("token") ?? "";
    if (!TOKEN.test(token)) return badLink(club);
    return page(
      200,
      "Stop calendar emails?",
      `<p>The club will stop emailing you when you sign up for a meetup, when a space opens up for you, when a meetup you signed up for moves or is cancelled, and to remind you of a meetup. Sign-in emails still come when you ask for one.</p>
<form method="post" action="?token=${escapeHtml(encodeURIComponent(token))}">
<input type="hidden" name="token" value="${escapeHtml(token)}">
<button type="submit">Stop calendar emails</button>
</form>
<p>Changed your mind? Close this page and nothing changes.</p>`,
      club,
    );
  }
  if (request.method !== "POST") {
    return new Response("Use GET or POST.\n", {
      status: 405,
      headers: { Allow: "GET, HEAD, POST", "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  const token = await tokenOf(request, url);
  if (!TOKEN.test(token) || !(await unsubscribe(token))) return badLink(club);
  return page(
    200,
    "Calendar emails are off",
    "<p>The club won't email you about meetups any more. To turn them back on, open your profile in the app.</p>",
    club,
  );
}
