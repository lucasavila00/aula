// The `test` of the web tests: Playwright's, with a check on the context of the fixtures. The
// sites of the tests load the hosted files from the hosts server of the tests (hosts.ts): a
// request of the context to a real host of aula fails the test.
import { test as base } from "@playwright/test";

import { isPublicHost } from "./hosts.ts";

export { expect } from "@playwright/test";

export const test = base.extend({
  context: async ({ context }, use) => {
    const publicRequests: string[] = [];
    context.on("request", (request) => {
      if (isPublicHost(request.url())) publicRequests.push(request.url());
    });
    await use(context);
    if (publicRequests.length > 0) {
      throw new Error(`the page asked a real host of aula, not the hosts of the tests: ${publicRequests.join(", ")}`);
    }
  },
});
