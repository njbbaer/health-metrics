// The people who use the app. Each has their own database, `<name>.db` in the data directory, and
// their own chat. Cloudflare Access signs people in and tells the app each request's email.

import { join } from "node:path";
import type { Hono } from "hono";
import { z } from "zod";

export const EMAIL_HEADER = "Cf-Access-Authenticated-User-Email";

// Each person's name, which names their files, and the email they sign in with.
const peopleInput = z.record(z.string().regex(/^[a-z]+$/), z.email());

/** The people in `PEOPLE`, a JSON object of each person's name and email. */
export function readPeople(json = process.env.PEOPLE) {
  if (!json) throw new Error("Set PEOPLE to a JSON object of each person's name and email.");
  return peopleInput.parse(JSON.parse(json));
}

export function dbPath(name: string, dir = process.env.DATA_DIR ?? ".") {
  return join(dir, `${name}.db`);
}

/** A person's name as it's shown, capitalized. */
export function displayName(name: string) {
  return name[0].toUpperCase() + name.slice(1);
}

type Fetch = Hono["fetch"];

/** Sends each request to the app of the person who signed in, and turns away anyone else. */
export function byEmail(people: { email: string; app: { fetch: Fetch } }[]): Fetch {
  const apps = new Map(people.map(({ email, app }) => [email.toLowerCase(), app]));
  return (request, ...rest) => {
    const app = apps.get(request.headers.get(EMAIL_HEADER)?.toLowerCase() ?? "");
    return app
      ? app.fetch(request, ...rest)
      : new Response("No account for this email.", { status: 403 });
  };
}
