// The preferences of a person: a row of the D1 table `preferences`, keyed by the user that the
// session gives (the email, else the subject). Code mode hides the code of the
// videos; it does not protect it (ADR 25).

import type { Capabilities } from "@beff/diy";

import type { BindingsCapability } from "./capabilities.ts";

/** Whether the person `user` turned on code mode: off when the person has no row. */
export async function codeModeOf(capabilities: Capabilities<BindingsCapability>, user: string): Promise<boolean> {
  const row = await capabilities.bindings.DB.prepare('SELECT code_mode FROM preferences WHERE "user" = ?')
    .bind(user)
    .first<{ readonly code_mode: number }>();
  return row?.code_mode === 1;
}

/** Saves whether the person `user` turned on code mode. */
export async function setCodeMode(
  capabilities: Capabilities<BindingsCapability>,
  user: string,
  codeMode: boolean,
): Promise<void> {
  await capabilities.bindings.DB.prepare(
    'INSERT INTO preferences ("user", code_mode) VALUES (?, ?) ON CONFLICT("user") DO UPDATE SET code_mode = excluded.code_mode',
  )
    .bind(user, codeMode ? 1 : 0)
    .run();
}
