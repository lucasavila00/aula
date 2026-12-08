import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BrowserContext, BrowserContextOptions, PlaywrightWorkerArgs } from "@playwright/test";

import { serveHosts } from "./hosts.ts";

/** A browser context with a profile on disk, as a viewer's browser has. The usual context of a
 * test is ephemeral, and WebKit's ephemeral session does not keep the entries of Cache Storage
 * from one load of a page to the next: a test of the page's kept files (src/asset-cache.ts of
 * aula-app) needs this context. It serves the hosts (hosts.ts), as the fixtures do. Its disposal closes it and deletes the profile. */
export async function profileContext(
  playwright: PlaywrightWorkerArgs["playwright"],
  browserName: "chromium" | "firefox" | "webkit",
  options: BrowserContextOptions,
): Promise<{ context: BrowserContext; [Symbol.asyncDispose](): Promise<void> }> {
  const dir = await mkdtemp(join(tmpdir(), "aula-profile-"));
  const context = await playwright[browserName].launchPersistentContext(dir, options);
  await serveHosts(context);
  return {
    context,
    [Symbol.asyncDispose]: async () => {
      await context.close();
      await rm(dir, { recursive: true, force: true });
    },
  };
}
