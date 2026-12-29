// Requests and answers, the same for every function.
//
// Every answer is JSON. A refusal is `{ error, message }`: `error` is a short code the web app can
// switch on, `message` is a sentence for whoever reads the logs. Some refusals add what the screen
// needs to say more, such as the boards holding a round up. The browser calls from the club's
// own address, a preview or localhost, with the signed-in player's token in a header and no
// cookies, so any origin may ask: the token is what decides.
import type { FunctionErrorCode } from "../../../packages/rules/src/index.ts";

export const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

/** The codes a function refuses with, from the contract the web app reads too (packages/rules). */
export type ErrorCode = FunctionErrorCode;

const STATUS: Record<ErrorCode, number> = {
  "bad-request": 400,
  "not-signed-in": 401,
  "not-staff": 403,
  "not-found": 404,
  "method-not-allowed": 405,
  "cannot-pair": 409,
  "cannot-seat": 409,
  "cannot-unseat": 409,
  "wrong-round": 409,
  "cannot-unpair": 409,
  "cannot-close": 409,
  "cannot-recompute": 409,
  "busy": 409,
  "refused": 409,
  "server-error": 500,
};

/** Thrown anywhere inside a function to refuse the request with that code. `details` join the body. */
export class HttpError extends Error {
  readonly status: number;
  constructor(readonly code: ErrorCode, message: string, readonly details: Record<string, unknown> = {}) {
    super(message);
    this.name = "HttpError";
    this.status = STATUS[code];
  }
}

export function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
}

/**
 * Wraps a function's work: answers the browser's CORS preflight, accepts POST only, turns an
 * `HttpError` into its status and anything else into a 500 that says nothing about the inside.
 */
export function serve(work: (request: Request) => Promise<unknown>): (request: Request) => Promise<Response> {
  return async (request) => {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS_HEADERS });
    try {
      if (request.method !== "POST") throw new HttpError("method-not-allowed", "Use POST.");
      return json(200, await work(request));
    } catch (error) {
      if (error instanceof HttpError) {
        return json(error.status, { ...error.details, error: error.code, message: error.message });
      }
      console.error(error);
      return json(500, { error: "server-error", message: "Something went wrong on the server." });
    }
  };
}

/** The request body as a JSON object, or a 400. */
export async function readBody(request: Request): Promise<Record<string, unknown>> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new HttpError("bad-request", "The body must be JSON.");
  }
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    throw new HttpError("bad-request", "The body must be a JSON object.");
  }
  return body as Record<string, unknown>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A uuid field of the body, or a 400 naming it. */
export function uuidField(body: Record<string, unknown>, name: string): string {
  const value = body[name];
  if (typeof value !== "string" || !UUID.test(value)) {
    throw new HttpError("bad-request", `${name} must be a uuid.`);
  }
  return value;
}

/** A uuid field that may be left out or null, which is none. Anything else that is not a uuid is a 400 naming it. */
export function optionalUuidField(body: Record<string, unknown>, name: string): string | null {
  const value = body[name];
  if (value === undefined || value === null) return null;
  return uuidField(body, name);
}

/** A list of uuids, which may be empty, or a 400 naming it. */
export function uuidListField(body: Record<string, unknown>, name: string): string[] {
  const value = body[name];
  if (!Array.isArray(value)) throw new HttpError("bad-request", `${name} must be a list of uuids.`);
  return value.map((item) => uuidField({ [name]: item }, name));
}

/** A field that has to be words, or a 400 naming it. */
export function textField(body: Record<string, unknown>, name: string): string {
  const value = body[name];
  if (typeof value !== "string") throw new HttpError("bad-request", `${name} must be text.`);
  return value;
}

/** A field that may be left out or null, which is none, and is words when it is there. */
export function optionalTextField(body: Record<string, unknown>, name: string): string | null {
  const value = body[name];
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") throw new HttpError("bad-request", `${name} must be text, or left out.`);
  return value;
}

/** A yes-or-no field of the body that may be left out, which is a no. Anything but true or false is a 400 naming it. */
export function flagField(body: Record<string, unknown>, name: string): boolean {
  const value = body[name];
  if (value === undefined) return false;
  if (typeof value !== "boolean") throw new HttpError("bad-request", `${name} must be true or false.`);
  return value;
}

/**
 * The section a request names on a night in sections: `section`, 1 or 2, or left
 * out, or null, for none. Anything else is a 400.
 */
export function optionalSectionField(body: Record<string, unknown>): number | undefined {
  const value = body.section;
  if (value === undefined || value === null) return undefined;
  if (value !== 1 && value !== 2) throw new HttpError("bad-request", "section must be 1 or 2.");
  return value;
}

/** A whole-number field of the body from 1 to `max`, or a 400 naming it. */
export function countField(body: Record<string, unknown>, name: string, max: number): number {
  const value = body[name];
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > max) {
    throw new HttpError("bad-request", `${name} must be a whole number from 1 to ${max}.`);
  }
  return value;
}

/** A field that is one of `values`, or a 400 naming it. */
export function oneOfField<T extends string>(body: Record<string, unknown>, name: string, values: readonly T[]): T {
  const value = body[name];
  if (typeof value !== "string" || !(values as readonly string[]).includes(value)) {
    throw new HttpError("bad-request", `${name} must be one of ${values.join(", ")}.`);
  }
  return value as T;
}

/** A field that is one of `values`, or null when it is null or left out; anything else is a 400. */
export function optionalOneOfField<T extends string>(
  body: Record<string, unknown>,
  name: string,
  values: readonly T[],
): T | null {
  if (body[name] === undefined || body[name] === null) return null;
  return oneOfField(body, name, values);
}

/** A field that is a JSON object, or a 400 naming it. */
export function objectField(body: Record<string, unknown>, name: string): Record<string, unknown> {
  const value = body[name];
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new HttpError("bad-request", `${name} must be an object.`);
  }
  return value as Record<string, unknown>;
}

/** A field that is a list of one or more of `values`, or a 400 naming it. */
export function listField<T extends string>(body: Record<string, unknown>, name: string, values: readonly T[]): T[] {
  const value = body[name];
  if (!Array.isArray(value) || value.length === 0) throw new HttpError("bad-request", `${name} must be a list.`);
  return value.map((item) => oneOfField({ [name]: item }, name, values));
}
