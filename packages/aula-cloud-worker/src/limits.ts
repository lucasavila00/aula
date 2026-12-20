// The messages and times that the Worker gives when a limit of an install is reached. The names of
// the limits and their vars are in aula-cloud-core.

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
