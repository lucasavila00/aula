// The messages of the limits, the MCP rate limit answers (rate.ts), and the FIFO gate of
// `buildsAtOnce` (slots.ts).

import { expect, test } from "vitest";

import {
  buildLimitReachedMessage,
  clockOf,
  HOUR_MS,
  tokenLimitReachedMessage,
  toolCallLimitReachedMessage,
} from "../src/limits.ts";
import { limitMcpRequest } from "../src/rate.ts";
import { Slots } from "../src/slots.ts";
import { bindingsOf, clockAt, NOW } from "./capabilities.ts";

/** One row of the table `starts` of rate.ts. */
interface Start {
  readonly kind: unknown;
  readonly person: unknown;
  readonly at: number;
}

/** A plain fake D1 with the table `starts`: it answers the statements of rate.ts on an array. */
function startsDb(): { readonly db: D1Database; readonly starts: Start[] } {
  const starts: Start[] = [];
  const statement = (sql: string, args: readonly unknown[]) => ({
    sql,
    args,
    bind: (...next: unknown[]) => statement(sql, next),
  });
  const run = ({ sql, args }: ReturnType<typeof statement>) => {
    if (sql.startsWith("DELETE"))
      starts.splice(0, starts.length, ...starts.filter((start) => start.at > Number(args[0])));
    if (sql.startsWith("INSERT")) {
      const [kind, person, at, , , limit] = args;
      const count = starts.filter((start) => start.kind === kind && start.person === person).length;
      if (count >= Number(limit)) return { meta: { changes: 0 }, results: [] };
      starts.push({ kind, person, at: Number(at) });
      return { meta: { changes: 1 }, results: [] };
    }
    if (sql.startsWith("SELECT")) {
      const [kind, person] = args;
      const times = starts.filter((start) => start.kind === kind && start.person === person).map((start) => start.at);
      return { meta: { changes: 0 }, results: [{ oldest: times.length === 0 ? null : Math.min(...times) }] };
    }
    return { meta: { changes: 0 }, results: [] };
  };
  const fake = {
    prepare: (sql: string) => statement(sql, []),
    batch: async (statements: readonly ReturnType<typeof statement>[]) => statements.map(run),
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a fake D1 with the methods rate.ts uses
  return { db: fake as unknown as D1Database, starts };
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

const remote = () => mcpRequest(toolCall("remote", { repository: "finance" }));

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

test("a remote call over tokensPerPersonPerHour gets HTTP 429 with the time one hour after the oldest token", async () => {
  const { db } = startsDb();
  let now = NOW;
  const capabilities = { ...clockAt(() => now), ...bindingsOf({ DB: db, TOKENS_PER_PERSON_PER_HOUR: 1 }) };
  expect(await limitMcpRequest(capabilities, "ana@acme.com", remote())).toBeNull();
  now = NOW + 10 * 60_000;
  const refused = await limitMcpRequest(capabilities, "ana@acme.com", remote());
  expect(refused?.status).toBe(429);
  expect(await refused?.text()).toBe(
    "Token limit reached: 1 write token in one hour (tokensPerPersonPerHour) for ana@acme.com.\nTry again after 14:20.\n",
  );
  // Another person has a count of their own, and one hour after the first token the hour is free.
  expect(await limitMcpRequest(capabilities, "bo@acme.com", remote())).toBeNull();
  now = NOW + HOUR_MS;
  expect(await limitMcpRequest(capabilities, "ana@acme.com", remote())).toBeNull();
});

test("a tool call over toolCallsPerPersonPerHour gets HTTP 429, and other methods count none", async () => {
  const fake = startsDb();
  const capabilities = { ...clockAt(() => NOW), ...bindingsOf({ DB: fake.db, TOOL_CALLS_PER_PERSON_PER_HOUR: 1 }) };
  const initialize = mcpRequest({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} });
  expect(await limitMcpRequest(capabilities, "ana@acme.com", initialize)).toBeNull();
  expect(fake.starts).toEqual([]);
  expect(await limitMcpRequest(capabilities, "ana@acme.com", mcpRequest(toolCall("list", {})))).toBeNull();
  const refused = await limitMcpRequest(capabilities, "ana@acme.com", mcpRequest(toolCall("list", {})));
  expect(refused?.status).toBe(429);
  expect(await refused?.text()).toBe(
    "Tool call limit reached: 1 MCP tool call in one hour (toolCallsPerPersonPerHour) for ana@acme.com.\nTry again after 14:20.\n",
  );
  expect(fake.starts.map((start) => start.kind)).toEqual(["tool"]);
});

test("a malformed request is not a tool call: no limit is spent", async () => {
  const fake = startsDb();
  const capabilities = { ...clockAt(() => NOW), ...bindingsOf({ DB: fake.db }) };
  const bad = new Request("https://videos.example.com/mcp", { method: "POST", body: "{" });
  expect(await limitMcpRequest(capabilities, "ana@acme.com", bad)).toBeNull();
  expect(fake.starts).toEqual([]);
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

test("the gate drops a released key that still waits: a dead waiter never takes a slot", async () => {
  const slots = new Slots(1, ["a"]);
  // The pipeline c died while it waited: its Durable Object releases its key.
  void slots.acquire("c");
  await Promise.resolve();
  slots.release("c");
  const order: string[] = [];
  const d = slots.acquire("d").then(() => order.push("d"));
  slots.release("a");
  await d;
  expect(order).toEqual(["d"]);
  expect(slots.activeKeys()).toEqual(["d"]);
});
