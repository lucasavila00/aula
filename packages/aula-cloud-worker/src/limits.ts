// The limits of an install (aula-cloud.jsonc): the fields of its `limits` object, and the
// messages and times that the Worker gives when a limit is reached.

/** The limits of an install, each a whole number of 1 or more. */
export interface Limits {
  /** The builds that one person's pushes start in one hour. */
  readonly buildsPerPersonPerHour: number;
  /** The builds that run at once in the install; a new build waits for a free one. */
  readonly buildsAtOnce: number;
  /** The write tokens that `remote` gives one person in one hour. */
  readonly tokensPerPersonPerHour: number;
  /** The MCP tool calls of one person in one hour. */
  readonly toolCallsPerPersonPerHour: number;
}

/** The fields of `limits`, in the order of the example and the schema. */
export const LIMIT_FIELDS = [
  "buildsPerPersonPerHour",
  "buildsAtOnce",
  "tokensPerPersonPerHour",
  "toolCallsPerPersonPerHour",
] as const satisfies readonly (keyof Limits)[];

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
