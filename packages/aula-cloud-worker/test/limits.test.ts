// The messages of the limits, the MCP rate limit answers (rate.ts), and the FIFO gate of
// `buildsAtOnce` (slots.ts).

import { expect, test } from "vitest";

import {
  buildLimitReachedMessage,
  clockOf,
  type Limits,
  tokenLimitReachedMessage,
  toolCallLimitReachedMessage,
} from "../src/limits.ts";
import { limitMcpRequest } from "../src/rate.ts";
import { Slots } from "../src/slots.ts";

const LIMITS: Limits = {
  buildsPerPersonPerHour: 20,
  buildsAtOnce: 4,
  tokensPerPersonPerHour: 30,
  toolCallsPerPersonPerHour: 600,
};

/** A plain fake Rate Limit binding that counts calls by key. */
function limiter(max: number): { readonly binding: RateLimit; readonly calls: string[] } {
  const calls: string[] = [];
  const counts = new Map<string, number>();
  const binding: RateLimit = {
    async limit({ key, delta }): Promise<RateLimitOutcome> {
      calls.push(key);
      const count = counts.get(key) ?? 0;
      if (count >= max) return { success: false };
      counts.set(key, count + (delta ?? 1));
      return { success: true };
    },
  };
  return { binding, calls };
}

const mcpRequest = (body: unknown): Request =>
  new Request("https://videos.example.com/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify(body),
  });

const toolCall = (name: string, args: object) => ({
  jsonrpc: "2.0",
  id: 1,
  method: "tools/call",
  params: { name, arguments: args },
});

const NOW = 1797686400000;

test("clockOf formats the UTC time of day as HH:MM", () => {
  expect(clockOf(NOW)).toBe("13:20");
});

test("the message of a refused build gives the limit, the person, the commit and the time", () => {
  const commit = "c3d4abc000000000000000000000000000000001";
  expect(buildLimitReachedMessage({ limit: 20, email: "ana@acme.com", commit, after: "14:20" })).toBe(
    [
      "Build limit reached: 20 builds in one hour (buildsPerPersonPerHour) for ana@acme.com.",
      "The commit c3d4abc was not built. After 14:20, push a new commit to build it:",
      'git commit --allow-empty -m "Build again" && git push',
    ].join("\n"),
  );
  expect(buildLimitReachedMessage({ limit: 1, email: "ana@acme.com", commit, after: "14:20" })).toContain(
    "1 build in one hour",
  );
});

test("the token and tool call messages name their field, person and time", () => {
  expect(tokenLimitReachedMessage({ limit: 30, email: "ana@acme.com", after: "14:20" })).toBe(
    "Token limit reached: 30 write tokens in one hour (tokensPerPersonPerHour) for ana@acme.com.\nTry again after 14:20.",
  );
  expect(toolCallLimitReachedMessage({ limit: 1, email: "ana@acme.com", after: "14:20" })).toBe(
    "Tool call limit reached: 1 MCP tool call in one hour (toolCallsPerPersonPerHour) for ana@acme.com.\nTry again after 14:20.",
  );
});

test("a remote call over tokensPerPersonPerHour gets HTTP 429 with the message", async () => {
  const tokens = limiter(1);
  const tools = limiter(10);
  const env = { TOKEN_LIMIT: tokens.binding, TOOL_CALL_LIMIT: tools.binding };
  expect(
    await limitMcpRequest(env, LIMITS, "ana@acme.com", mcpRequest(toolCall("remote", { repository: "finance" })), NOW),
  ).toBeNull();
  const refused = await limitMcpRequest(
    env,
    LIMITS,
    "ana@acme.com",
    mcpRequest(toolCall("remote", { repository: "finance" })),
    NOW,
  );
  expect(refused?.status).toBe(429);
  expect(await refused?.text()).toBe(
    "Token limit reached: 30 write tokens in one hour (tokensPerPersonPerHour) for ana@acme.com.\nTry again after 14:20.\n",
  );
  expect(tokens.calls).toEqual(["ana@acme.com", "ana@acme.com"]);
});

test("a tool call over toolCallsPerPersonPerHour gets HTTP 429, and other methods count none", async () => {
  const tokens = limiter(10);
  const tools = limiter(1);
  const env = { TOKEN_LIMIT: tokens.binding, TOOL_CALL_LIMIT: tools.binding };
  const initialize = mcpRequest({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
  expect(await limitMcpRequest(env, LIMITS, "ana@acme.com", initialize, NOW)).toBeNull();
  expect(tools.calls).toEqual([]);
  expect(await limitMcpRequest(env, LIMITS, "ana@acme.com", mcpRequest(toolCall("list", {})), NOW)).toBeNull();
  const refused = await limitMcpRequest(env, LIMITS, "ana@acme.com", mcpRequest(toolCall("list", {})), NOW);
  expect(refused?.status).toBe(429);
  expect(await refused?.text()).toBe(
    "Tool call limit reached: 600 MCP tool calls in one hour (toolCallsPerPersonPerHour) for ana@acme.com.\nTry again after 14:20.\n",
  );
  expect(tokens.calls).toEqual([]);
});

test("a malformed request is not a tool call: no limit is spent", async () => {
  const tokens = limiter(1);
  const tools = limiter(1);
  const env = { TOKEN_LIMIT: tokens.binding, TOOL_CALL_LIMIT: tools.binding };
  const bad = new Request("https://videos.example.com/mcp", { method: "POST", body: "{" });
  expect(await limitMcpRequest(env, LIMITS, "ana@acme.com", bad, NOW)).toBeNull();
  expect(tools.calls).toEqual([]);
});

test("the gate runs at most buildsAtOnce builds and gives a free slot in FIFO order", async () => {
  const slots = new Slots(2, []);
  await slots.acquire("a");
  await slots.acquire("b");
  expect(slots.activeKeys()).toEqual(["a", "b"]);
  const order: string[] = [];
  const c = slots.acquire("c").then(() => {
    order.push("c");
  });
  const d = slots.acquire("d").then(() => {
    order.push("d");
  });
  await Promise.resolve();
  expect(order).toEqual([]);
  slots.release("a");
  await c;
  expect(order).toEqual(["c"]);
  expect(slots.activeKeys()).toEqual(["b", "c"]);
  slots.release("b");
  await d;
  expect(order).toEqual(["c", "d"]);
  slots.release("c");
  slots.release("d");
  expect(slots.activeKeys()).toEqual([]);
  // Releasing a key that holds no slot changes nothing, and the same key holds one place.
  await slots.acquire("a");
  await slots.acquire("a");
  slots.release("a");
  slots.release("a");
  expect(slots.activeKeys()).toEqual([]);
});

test("the gate keeps an active build across a wait when no slot is free", async () => {
  const slots = new Slots(1, ["already"]);
  const order: string[] = [];
  const next = slots.acquire("next").then(() => order.push("next"));
  await Promise.resolve();
  expect(order).toEqual([]);
  slots.release("not-active");
  expect(order).toEqual([]);
  slots.release("already");
  await next;
  expect(order).toEqual(["next"]);
  expect(slots.activeKeys()).toEqual(["next"]);
});
