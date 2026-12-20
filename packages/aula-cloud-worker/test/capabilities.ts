// The bags of the tests (ADR 19): a clock that the test sets, a network that has nothing, and
// fake bindings of workerd. A test fakes only the I/O.

import { Capabilities } from "@beff/diy";

import type { BindingsCapability, FetchCapability, WallClockCapability } from "../src/capabilities.ts";
import type { Env } from "../src/env.ts";

/** A time of the tests: 2026-12-19 13:20 UTC, in milliseconds. */
export const NOW = 1797686400000;

/** The vars that `settings` reads, with the defaults of the tests. */
const SETTINGS: Pick<
  Env,
  | "APP_URL"
  | "MEDIA_URL"
  | "OIDC_ISSUER"
  | "OIDC_CLIENT_ID"
  | "OIDC_CLIENT_SECRET"
  | "AULA_LANGUAGE"
  | "BUILDS_PER_PERSON_PER_HOUR"
  | "BUILDS_AT_ONCE"
  | "TOKENS_PER_PERSON_PER_HOUR"
  | "TOOL_CALLS_PER_PERSON_PER_HOUR"
> = {
  APP_URL: "https://videos.example.com",
  MEDIA_URL: "https://media.example.com",
  OIDC_ISSUER: "https://issuer.example.com",
  OIDC_CLIENT_ID: "aula-cloud",
  OIDC_CLIENT_SECRET: "client secret",
  AULA_LANGUAGE: "en",
  BUILDS_PER_PERSON_PER_HOUR: 20,
  BUILDS_AT_ONCE: 4,
  TOKENS_PER_PERSON_PER_HOUR: 30,
  TOOL_CALLS_PER_PERSON_PER_HOUR: 600,
};

/** A clock whose time is `wall()`. */
export const clockAt = (wall: () => number): Capabilities<WallClockCapability> =>
  Capabilities.create<WallClockCapability>({ clock: { wall } });

/** A network whose each request fails the test. */
export const NO_NETWORK: Capabilities<FetchCapability> = Capabilities.create<FetchCapability>({
  http: async () => {
    throw new Error("a test has no network");
  },
});

/** Fake bindings: the settings vars, and the I/O of `parts`. */
export const bindingsOf = (parts: Partial<Env>): Capabilities<BindingsCapability> => {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a test fakes only the bindings that it uses
  const bindings = { ...SETTINGS, ...parts } as Env;
  return Capabilities.create<BindingsCapability>({ bindings });
};
