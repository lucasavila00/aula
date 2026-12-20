// The limits of MCP calls (`tokensPerPersonPerHour` and `toolCallsPerPersonPerHour`), counted in
// the table `starts` of D1 by the email of the person (the user of the grant of the call) and the
// time, as `buildsPerPersonPerHour` counts the builds of D1 (records.ts). A call over a limit gets
// HTTP 429 with the message and the time to try again: one hour after the oldest counted call.

import type { Capabilities } from "@beff/diy";
import { parseJson } from "aula-engine/errors";

import type { BindingsCapability, WallClockCapability } from "./capabilities.ts";
import { settings, text } from "./env.ts";
import { clockOf, HOUR_MS, tokenLimitReachedMessage, toolCallLimitReachedMessage } from "./limits.ts";
import { Parsers } from "./parsers.ts";

/** What a limit counts: a write token of `remote`, or an MCP tool call. */
type Kind = "token" | "tool";

/** The table of the starts of the last hour and its index. */
const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS starts (kind TEXT NOT NULL, person TEXT NOT NULL, at INTEGER NOT NULL)",
  "CREATE INDEX IF NOT EXISTS starts_kind_person_at ON starts (kind, person, at)",
];

/** The databases of this isolate that have the table. */
const made = new WeakSet<D1Database>();

/** Counts one start of `kind` for `person` at `now` (ms) when the last hour has fewer than
 * `limit`, and gives null. Over the limit it counts none, and gives the time (ms) of the oldest
 * start of the hour. The same batch deletes the starts older than one hour. */
async function claimStart(
  capabilities: Capabilities<BindingsCapability>,
  kind: Kind,
  person: string,
  limit: number,
  now: number,
): Promise<number | null | undefined> {
  if (!made.has(capabilities.bindings.DB)) {
    await capabilities.bindings.DB.batch(SCHEMA.map((sql) => capabilities.bindings.DB.prepare(sql)));
    made.add(capabilities.bindings.DB);
  }
  const [, claimed, oldest] = await capabilities.bindings.DB.batch<{ readonly oldest: number | null | undefined }>([
    capabilities.bindings.DB.prepare("DELETE FROM starts WHERE at <= ?").bind(now - HOUR_MS),
    capabilities.bindings.DB.prepare(
      `INSERT INTO starts (kind, person, at) SELECT ?, ?, ?
         WHERE (SELECT COUNT(*) FROM starts WHERE kind = ? AND person = ?) < ?`,
    ).bind(kind, person, now, kind, person, limit),
    capabilities.bindings.DB.prepare("SELECT MIN(at) AS oldest FROM starts WHERE kind = ? AND person = ?").bind(
      kind,
      person,
    ),
  ]);
  if ((claimed?.meta.changes ?? 0) > 0) return null;
  return oldest?.results[0]?.oldest ?? now;
}

/** The tools called by the JSON-RPC request `request`: each `tools/call` with its name. A request
 * that is not JSON, or names no tool, gives no tool call (the MCP server handles it). */
async function toolCallsOf(request: Request): Promise<readonly string[]> {
  if (request.method !== "POST") return [];
  const body = await request.clone().text();
  if (body === "") return [];
  const json = parseJson(body);
  if (json._tag === "Left") return [];
  const entries: readonly unknown[] = Array.isArray(json.right) ? json.right : [json.right];
  const calls: string[] = [];
  for (const entry of entries) {
    const call = Parsers.McpToolCall.safeParse(entry);
    if (call.success) calls.push(call.data.params.name);
  }
  return calls;
}

/** The HTTP 429 answer of a call over a limit, or null when the call is allowed. */
export async function limitMcpRequest(
  capabilities: Capabilities<WallClockCapability | BindingsCapability>,
  user: string,
  request: Request,
): Promise<Response | null | undefined> {
  const limits = settings(capabilities.bindings).limits;
  const now = capabilities.clock.wall();
  for (const name of await toolCallsOf(request)) {
    const tool = await claimStart(capabilities, "tool", user, limits.toolCallsPerPersonPerHour, now);
    if (tool != null) {
      const after = clockOf(tool + HOUR_MS);
      return text(429, toolCallLimitReachedMessage({ limit: limits.toolCallsPerPersonPerHour, email: user, after }));
    }
    if (name === "remote") {
      const token = await claimStart(capabilities, "token", user, limits.tokensPerPersonPerHour, now);
      if (token != null) {
        const after = clockOf(token + HOUR_MS);
        return text(429, tokenLimitReachedMessage({ limit: limits.tokensPerPersonPerHour, email: user, after }));
      }
    }
  }
  return null;
}
