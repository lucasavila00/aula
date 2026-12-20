// The bags of the tests (ADR 19): a clock that the test sets, and a network that has nothing.

import { Capabilities } from "@beff/diy";

import type { FetchCapability, WallClockCapability } from "../src/capabilities.ts";

/** A time of the tests: 2026-12-19 13:20 UTC, in milliseconds. */
export const NOW = 1797686400000;

/** A clock whose time is `wall()`. */
export const clockAt = (wall: () => number): Capabilities<WallClockCapability> =>
  Capabilities.create<WallClockCapability>({ clock: { wall } });

/** A network whose each request fails the test. */
export const NO_NETWORK: Capabilities<FetchCapability> = Capabilities.create<FetchCapability>({
  http: async () => {
    throw new Error("a test has no network");
  },
});
