// The limits of MCP calls (`tokensPerPersonPerHour` and `toolCallsPerPersonPerHour`) through the
// Workers Rate Limiting bindings of the install, with a key that is the email of the person (the
// user of the grant of the call). A call over a limit gets HTTP 429 with the message and the time
// to try again.

import { text } from "./env.ts";
import { clockOf, HOUR_MS, type Limits, tokenLimitReachedMessage, toolCallLimitReachedMessage } from "./limits.ts";

/** The bindings that limit MCP calls. */
export interface RateLimitEnv {
  readonly TOKEN_LIMIT: RateLimit;
  readonly TOOL_CALL_LIMIT: RateLimit;
}

/** The tools called by the JSON-RPC request `request`: each `tools/call` with its name. A request
 * that is not JSON, or names no tool, gives no tool call (the MCP server handles it). */
async function toolCallsOf(request: Request): Promise<readonly string[]> {
  if (request.method !== "POST") return [];
  try {
    const body = await request.clone().text();
    if (body === "") return [];
    const json: unknown = JSON.parse(body);
    const entries: readonly unknown[] = Array.isArray(json) ? json : [json];
    const calls: string[] = [];
    for (const entry of entries) {
      if (Reflect.get(Object(entry), "method") !== "tools/call") continue;
      const params: unknown = Reflect.get(Object(entry), "params");
      const name: unknown = Reflect.get(Object(params), "name");
      if (typeof name === "string") calls.push(name);
    }
    return calls;
  } catch {
    return [];
  }
}

/** The HTTP 429 answer of a call over a limit, or null when the call is allowed. */
export async function limitMcpRequest(
  env: RateLimitEnv,
  limits: Limits,
  user: string,
  request: Request,
  now: number,
): Promise<Response | null | undefined> {
  const calls = await toolCallsOf(request);
  if (calls.length === 0) return null;
  const after = clockOf(now + HOUR_MS);
  for (const name of calls) {
    const tool = await env.TOOL_CALL_LIMIT.limit({ key: user });
    if (!tool.success) {
      return text(429, toolCallLimitReachedMessage({ limit: limits.toolCallsPerPersonPerHour, email: user, after }));
    }
    if (name === "remote") {
      const token = await env.TOKEN_LIMIT.limit({ key: user });
      if (!token.success) {
        return text(429, tokenLimitReachedMessage({ limit: limits.tokensPerPersonPerHour, email: user, after }));
      }
    }
  }
  return null;
}
