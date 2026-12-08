// The `test` of the web tests: Playwright's, with the hosts of the hosted files served from the
// asset cache (hosts.ts) in each context of the fixtures. A test that makes its own page or
// context calls `serveHosts` on it.
import { test as base } from "@playwright/test";

import { serveHosts } from "./hosts.ts";

export { expect } from "@playwright/test";

export const test = base.extend({
  context: async ({ context }, use) => {
    await serveHosts(context);
    await use(context);
  },
});
