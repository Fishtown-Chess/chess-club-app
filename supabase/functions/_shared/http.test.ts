import { assertEquals, assertThrows } from "@std/assert";
import {
  countField,
  flagField,
  HttpError,
  listField,
  objectField,
  oneOfField,
  optionalOneOfField,
  optionalTextField,
  optionalUuidField,
  readBody,
  serve,
  textField,
  uuidField,
  uuidListField,
} from "./http.ts";

const post = (body: string, method = "POST") =>
  new Request("http://localhost/fn", { method, body: method === "GET" ? null : body });

Deno.test("a preflight is answered with the CORS headers and no body", async () => {
  const handler = serve(() => Promise.reject(new Error("never called")));
  const response = await handler(new Request("http://localhost/fn", { method: "OPTIONS" }));
  assertEquals(response.status, 204);
  assertEquals(response.headers.get("Access-Control-Allow-Origin"), "*");
  assertEquals(
    response.headers.get("Access-Control-Allow-Headers"),
    "authorization, x-client-info, apikey, content-type",
  );
  assertEquals(await response.text(), "");
});

Deno.test("what the work returns is the 200 answer, as JSON with CORS", async () => {
  const response = await serve(() => Promise.resolve({ ok: 1 }))(post("{}"));
  assertEquals(response.status, 200);
  assertEquals(response.headers.get("Content-Type"), "application/json");
  assertEquals(response.headers.get("Access-Control-Allow-Origin"), "*");
  assertEquals(await response.json(), { ok: 1 });
});

Deno.test("only POST is accepted", async () => {
  const response = await serve(() => Promise.resolve({}))(post("", "GET"));
  assertEquals(response.status, 405);
  assertEquals(await response.json(), { error: "method-not-allowed", message: "Use POST." });
});

Deno.test("an HttpError becomes its status and code", async () => {
  const response = await serve(() => Promise.reject(new HttpError("not-staff", "No.")))(post("{}"));
  assertEquals(response.status, 403);
  assertEquals(await response.json(), { error: "not-staff", message: "No." });
});

Deno.test("anything else is a 500 that gives nothing away", async () => {
  const quiet = console.error;
  console.error = () => {};
  try {
    const response = await serve(() => Promise.reject(new Error("password=hunter2")))(post("{}"));
    assertEquals(response.status, 500);
    assertEquals(await response.json(), { error: "server-error", message: "Something went wrong on the server." });
  } finally {
    console.error = quiet;
  }
});

Deno.test("the body must be a JSON object", async () => {
  assertEquals(await readBody(post('{"a":1}')), { a: 1 });
  for (const bad of ["", "not json", "[]", "null", "3"]) {
    const error = await readBody(post(bad)).then(() => null, (e: unknown) => e);
    assertEquals(error instanceof HttpError && error.status, 400, bad);
  }
});

Deno.test("a uuid field is checked", () => {
  const id = "c0000000-0000-4000-8000-000000000002";
  assertEquals(uuidField({ eventId: id }, "eventId"), id);
  for (const bad of [undefined, 3, "", "c0000000", `${id}x`]) {
    assertThrows(() => uuidField({ eventId: bad }, "eventId"), HttpError, "eventId must be a uuid.");
  }
});

Deno.test("a refusal can carry details, which never replace its code or message", async () => {
  const refuse = () =>
    Promise.reject(
      new HttpError("cannot-pair", "Not yet.", { blockers: [{ kind: "unreported", boards: [4] }], error: "x" }),
    );
  const response = await serve(refuse)(post("{}"));
  assertEquals(response.status, 409);
  assertEquals(await response.json(), {
    blockers: [{ kind: "unreported", boards: [4] }],
    error: "cannot-pair",
    message: "Not yet.",
  });
});

Deno.test("a flag field is true or false, and false when it is left out", () => {
  assertEquals(flagField({ roundRobin: true }, "roundRobin"), true);
  assertEquals(flagField({ roundRobin: false }, "roundRobin"), false);
  assertEquals(flagField({}, "roundRobin"), false);
  for (const bad of ["true", 1, 0, null, "yes", {}]) {
    assertThrows(() => flagField({ roundRobin: bad }, "roundRobin"), HttpError, "roundRobin must be true or false.");
  }
});

Deno.test("a count field is a whole number in range", () => {
  assertEquals(countField({ round: 1 }, "round", 9), 1);
  assertEquals(countField({ round: 9 }, "round", 9), 9);
  for (const bad of [undefined, 0, 10, 2.5, "2", null]) {
    assertThrows(() => countField({ round: bad }, "round", 9), HttpError, "round must be a whole number from 1 to 9.");
  }
});

Deno.test("a field that is one of a few words, an object, or a list of the words", () => {
  const words = ["draft", "open"] as const;
  assertEquals(oneOfField({ status: "open" }, "status", words), "open");
  assertThrows(
    () => oneOfField({ status: "closed" }, "status", words),
    HttpError,
    "status must be one of draft, open.",
  );
  assertThrows(() => oneOfField({}, "status", words), HttpError);
  assertEquals(optionalOneOfField({}, "status", words), null);
  assertEquals(optionalOneOfField({ status: null }, "status", words), null);
  assertEquals(optionalOneOfField({ status: "draft" }, "status", words), "draft");
  assertThrows(() => optionalOneOfField({ status: 1 }, "status", words), HttpError);
  assertEquals(objectField({ night: { name: "A" } }, "night"), { name: "A" });
  for (const night of [null, [], "A", undefined]) {
    assertThrows(() => objectField({ night }, "night"), HttpError, "night must be an object.");
  }
  assertEquals(listField({ from: ["draft", "open"] }, "from", words), ["draft", "open"]);
  assertThrows(() => listField({ from: [] }, "from", words), HttpError, "from must be a list.");
  assertThrows(() => listField({ from: "open" }, "from", words), HttpError, "from must be a list.");
  assertThrows(() => listField({ from: ["open", "closed"] }, "from", words), HttpError, "from must be one of");
});

Deno.test("the database's refusal is a 409", async () => {
  const response = await serve(() => Promise.reject(new HttpError("refused", "No.", { sqlState: "42501" })))(
    post("{}"),
  );
  assertEquals(response.status, 409);
  assertEquals(await response.json(), { sqlState: "42501", error: "refused", message: "No." });
});

Deno.test("a uuid that may be left out is none, and a list of uuids may be empty", () => {
  const id = "0b6a7c1e-2f3d-4a5b-8c9d-0e1f2a3b4c5d";
  assertEquals(optionalUuidField({ leagueId: id }, "leagueId"), id);
  assertEquals(optionalUuidField({}, "leagueId"), null);
  assertEquals(optionalUuidField({ leagueId: null }, "leagueId"), null);
  assertThrows(() => optionalUuidField({ leagueId: "the club" }, "leagueId"), HttpError, "leagueId must be a uuid.");
  assertEquals(uuidListField({ organizers: [id, id] }, "organizers"), [id, id]);
  assertEquals(uuidListField({ organizers: [] }, "organizers"), []);
  for (const bad of [undefined, null, id, { 0: id }]) {
    assertThrows(
      () => uuidListField({ organizers: bad }, "organizers"),
      HttpError,
      "organizers must be a list of uuids.",
    );
  }
  assertThrows(() => uuidListField({ organizers: [id, "olu"] }, "organizers"), HttpError, "organizers must be a uuid.");
});

Deno.test("a field of words, and one that may be left out", () => {
  assertEquals(textField({ name: "Winter 2027" }, "name"), "Winter 2027");
  assertEquals(textField({ name: "" }, "name"), "", "what the words may be is the database's to say");
  for (const bad of [undefined, null, 7, ["Winter"]]) {
    assertThrows(() => textField({ name: bad }, "name"), HttpError, "name must be text.");
  }
  assertEquals(optionalTextField({ place: "Upstairs" }, "place"), "Upstairs");
  assertEquals(optionalTextField({}, "place"), null);
  assertEquals(optionalTextField({ place: null }, "place"), null);
  assertThrows(() => optionalTextField({ place: 7 }, "place"), HttpError, "place must be text, or left out.");
});
