// The limits of an install (aula-cloud.jsonc): the fields of its `limits` object, the var of the
// Worker of each, and the check of a value. The command `aula-cloud wrangler` and the Worker share
// them.

/** The limits of an install: the fields of `limits` of aula-cloud.jsonc. The Worker reads each as a
 * `number`; the settings schema (parsers.ts of @beff/aula-cloud) gives each as a whole number of 1
 * or more. */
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
