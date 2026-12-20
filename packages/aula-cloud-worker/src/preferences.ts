// The preferences of a person: a row of the D1 table `preferences`, keyed by the user that the
// session gives (the email, else the subject). Until v1 an install is disposable (ADR 27): the
// Worker makes the table on first use, with no migration. Code mode hides the code of the
// videos; it does not protect it (ADR 25).

import type { Env } from "./env.ts";
import { redirect } from "./inertia.ts";

/** The D1 databases whose `preferences` table this isolate has made. */
const ready = new WeakMap<D1Database, Promise<void>>();

async function makeTable(db: D1Database): Promise<void> {
  await db
    .prepare('CREATE TABLE IF NOT EXISTS preferences ("user" TEXT PRIMARY KEY, code_mode INTEGER NOT NULL)')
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

/** Whether the person `user` turned on code mode: off when the person has no row. */
export async function codeModeOf(db: D1Database, user: string): Promise<boolean> {
  await ensureTable(db);
  const row = await db
    .prepare('SELECT code_mode FROM preferences WHERE "user" = ?')
    .bind(user)
    .first<{ readonly code_mode: number }>();
  return row?.code_mode === 1;
}

/** Saves whether the person `user` turned on code mode. */
async function setCodeMode(db: D1Database, user: string, codeMode: boolean): Promise<void> {
  await ensureTable(db);
  await db
    .prepare(
      'INSERT INTO preferences ("user", code_mode) VALUES (?, ?) ON CONFLICT("user") DO UPDATE SET code_mode = excluded.code_mode',
    )
    .bind(user, codeMode ? 1 : 0)
    .run();
}

/** The body of POST /preferences: its `codeMode` boolean and `back`, the path of the page
 * that sent it, or null when one is absent or the body is not JSON. */
async function preferenceBody(
  request: Request,
): Promise<{ readonly codeMode: boolean; readonly back: string } | null | undefined> {
  try {
    const json: unknown = await request.json();
    const codeMode: unknown = Reflect.get(Object(json), "codeMode");
    const back: unknown = Reflect.get(Object(json), "back");
    return typeof codeMode === "boolean" && typeof back === "string" ? { codeMode, back } : null;
  } catch {
    return null;
  }
}

/** POST /preferences, an action of the web app (web.ts checks its session and origin): saves the
 * code mode of the signed-in person `user`, then sends the browser back to the page `back` of
 * the app at `origin` (303). Inertia loads that page as a visit. An error is the answer of `onError`. */
export async function updatePreferences(
  request: Request,
  env: Env,
  origin: string,
  user: string,
  onError: (status: number, message: string) => Response | Promise<Response>,
): Promise<Response> {
  if (request.method !== "POST") return onError(405, "save preferences with POST");
  if (user === "") return onError(401, "sign in to change your preferences");
  const body = await preferenceBody(request);
  if (body == null) return onError(400, "the body needs codeMode (true or false) and back (the path of the page)");
  const back = new URL(body.back, origin);
  if (back.origin !== origin) return onError(400, "back is a path of the web app");
  await setCodeMode(env.DB, user, body.codeMode);
  return redirect(back.pathname + back.search);
}
