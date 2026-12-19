// The preferences of a person: a row of the D1 table `preferences`, keyed by the user that the
// session gives (the email, else the subject). Until v1 an install is disposable (ADR 27): the
// Worker makes the table on first use, with no migration. Developer mode hides the code of the
// videos; it does not protect it (ADR 25).

import { type Env, text } from "./env.ts";

/** The D1 databases whose `preferences` table this isolate has made. */
const ready = new WeakMap<D1Database, Promise<void>>();

async function makeTable(db: D1Database): Promise<void> {
  await db
    .prepare('CREATE TABLE IF NOT EXISTS preferences ("user" TEXT PRIMARY KEY, developer_mode INTEGER NOT NULL)')
    .run();
}

/** Makes the `preferences` table when it is not there yet. */
function ensureTable(db: D1Database): Promise<void> {
  const current = ready.get(db);
  if (current != null) return current;
  const created = makeTable(db);
  ready.set(db, created);
  return created;
}

/** Whether the person `user` turned on developer mode: off when the person has no row. */
export async function developerModeOf(db: D1Database, user: string): Promise<boolean> {
  await ensureTable(db);
  const row = await db
    .prepare('SELECT developer_mode FROM preferences WHERE "user" = ?')
    .bind(user)
    .first<{ readonly developer_mode: number }>();
  return row?.developer_mode === 1;
}

/** Saves whether the person `user` turned on developer mode. */
async function setDeveloperMode(db: D1Database, user: string, developerMode: boolean): Promise<void> {
  await ensureTable(db);
  await db
    .prepare(
      'INSERT INTO preferences ("user", developer_mode) VALUES (?, ?) ON CONFLICT("user") DO UPDATE SET developer_mode = excluded.developer_mode',
    )
    .bind(user, developerMode ? 1 : 0)
    .run();
}

/** The body of POST /api/preferences: its `developerMode` boolean, or null when absent or not
 * JSON. */
async function preferenceBody(request: Request): Promise<boolean | null | undefined> {
  try {
    const value: unknown = Reflect.get(Object(await request.json()), "developerMode");
    return typeof value === "boolean" ? value : null;
  } catch {
    return null;
  }
}

/** POST /api/preferences: saves the developer mode of the signed-in person `user`. The request
 * comes from a page of `origin` (the app or the media origin). */
export async function updatePreferences(
  request: Request,
  env: Env,
  origin: string,
  user: string | null | undefined,
): Promise<Response> {
  if (request.method !== "POST") return text(405, "save preferences with POST");
  if (request.headers.get("Origin") !== origin) return text(403, "an action of the web app comes from its own pages");
  if (user == null || user === "") return text(401, "sign in to change your preferences");
  const developerMode = await preferenceBody(request);
  if (developerMode == null) return text(400, "the body needs developerMode: true or false");
  await setDeveloperMode(env.DB, user, developerMode);
  return Response.json({ developerMode }, { headers: { "Cache-Control": "no-store" } });
}
