import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BrowserContext, BrowserContextOptions, PlaywrightWorkerArgs } from "@playwright/test";

import { serveHosts } from "./hosts.ts";

/** A browser profile on disk, as a viewer's browser has. The usual context of a test is
 * ephemeral, and WebKit's ephemeral session does not keep the entries of Cache Storage from one
 * load of a page to the next: a test of the page's kept files (src/asset-cache.ts of aula-app)
 * needs this profile. Its context serves the hosts (hosts.ts), as the fixtures do. `reopen` closes
 * the browser and opens the same profile again: a later visit, as a viewer comes back. A reload
 * in the same browser is not one: in CI, WebKit's Cache Storage once missed the 34 MB weight file
 * at the start of a reload, 0.4 s after the page had kept it and read it back. Its disposal closes
 * it and deletes the profile. */
export interface Profile {
  /** The open context of the profile. */
  readonly context: BrowserContext;
  /** Closes the browser and opens the same profile again. */
  reopen(): Promise<BrowserContext>;
  [Symbol.asyncDispose](): Promise<void>;
}

export async function profileContext(
  playwright: PlaywrightWorkerArgs["playwright"],
  browserName: "chromium" | "firefox" | "webkit",
  options: BrowserContextOptions,
): Promise<Profile> {
  const dir = await mkdtemp(join(tmpdir(), "aula-profile-"));
  const open = async (): Promise<BrowserContext> => {
    const opened = await playwright[browserName].launchPersistentContext(dir, options);
    await serveHosts(opened);
    return opened;
  };
  let context = await open();
  return {
    get context() {
      return context;
    },
    reopen: async () => {
      await context.close();
      context = await open();
      return context;
    },
    [Symbol.asyncDispose]: async () => {
      await context.close();
      await rm(dir, { recursive: true, force: true });
    },
  };
}
