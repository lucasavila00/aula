// The limits of an install (aula-cloud.jsonc): the fields of its `limits` object, and the
// messages and times that the Worker gives when a limit is reached.

/** The limits of an install: the fields of `limits` of aula-cloud.jsonc. The Worker reads each as a
 * `number`; the settings schema (cli/parsers.ts) gives each as a whole number of 1 or more. */
export interface LimitsOf<Value> {
  /** The builds that one person's pushes start in one hour. */
  readonly buildsPerPersonPerHour: Value;
  /** The builds that run at once in the install; a new build waits for a free one. */
  readonly buildsAtOnce: Value;
  /** The write tokens that `remote` gives one person in one hour. */
  readonly tokensPerPersonPerHour: Value;
  /** The MCP tool calls of one person in one hour. */
  readonly toolCallsPerPersonPerHour: Value;
}

/** The limits of an install, each a whole number of 1 or more. */
export type Limits = LimitsOf<number>;

/** The var of the Worker that gives each limit (`npx aula-cloud wrangler` writes them). */
export const LIMIT_VARS = {
  buildsPerPersonPerHour: "BUILDS_PER_PERSON_PER_HOUR",
  buildsAtOnce: "BUILDS_AT_ONCE",
  tokensPerPersonPerHour: "TOKENS_PER_PERSON_PER_HOUR",
  toolCallsPerPersonPerHour: "TOOL_CALLS_PER_PERSON_PER_HOUR",
} as const satisfies Record<keyof Limits, string>;

/** The var of the Worker of one limit. */
export type LimitVar = (typeof LIMIT_VARS)[keyof Limits];

/** The value of each limit: `of(name)`. */
export function limitsOf<Value>(of: (name: keyof Limits) => Value): LimitsOf<Value> {
  return {
    buildsPerPersonPerHour: of("buildsPerPersonPerHour"),
    buildsAtOnce: of("buildsAtOnce"),
    tokensPerPersonPerHour: of("tokensPerPersonPerHour"),
    toolCallsPerPersonPerHour: of("toolCallsPerPersonPerHour"),
  };
}

/** The check of a limit: a whole number of 1 or more. */
export const isLimit = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 1;

/** One hour, in milliseconds. */
export const HOUR_MS = 3_600_000;

/** A time of day in UTC, as `HH:MM`. */
export function clockOf(ms: number): string {
  const date = new Date(ms);
  return `${String(date.getUTCHours()).padStart(2, "0")}:${String(date.getUTCMinutes()).padStart(2, "0")}`;
}

const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);

/** The message of a build refused by `buildsPerPersonPerHour`. `after` is `HH:MM`. */
export function buildLimitReachedMessage({
  limit,
  email,
  commit,
  after,
}: {
  readonly limit: number;
  readonly email: string;
  readonly commit: string;
  readonly after: string;
}): string {
  return [
    `Build limit reached: ${String(limit)} ${plural(limit, "build", "builds")} in one hour (buildsPerPersonPerHour) for ${email}.`,
    `The commit ${commit.slice(0, 7)} was not built. After ${after}, push a new commit to build it:`,
    'git commit --allow-empty -m "Build again" && git push',
  ].join("\n");
}

/** The message of an MCP tool call to `remote` refused by `tokensPerPersonPerHour`. */
export function tokenLimitReachedMessage({
  limit,
  email,
  after,
}: {
  readonly limit: number;
  readonly email: string;
  readonly after: string;
}): string {
  return `Token limit reached: ${String(limit)} ${plural(limit, "write token", "write tokens")} in one hour (tokensPerPersonPerHour) for ${email}.\nTry again after ${after}.`;
}

/** The message of an MCP tool call refused by `toolCallsPerPersonPerHour`. */
export function toolCallLimitReachedMessage({
  limit,
  email,
  after,
}: {
  readonly limit: number;
  readonly email: string;
  readonly after: string;
}): string {
  return `Tool call limit reached: ${String(limit)} ${plural(limit, "MCP tool call", "MCP tool calls")} in one hour (toolCallsPerPersonPerHour) for ${email}.\nTry again after ${after}.`;
}
