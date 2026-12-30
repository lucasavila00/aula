import { mkdtempDisposable } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect } from "@playwright/test";

import { GIT_BUILD, installImages, LOW_LIMITS, test } from "../cloud-setup.ts";

// The lock of the folder `data`, with the Docker images of aula-cloud. Only the git + build server
// (crates/aula-cloud-git-build) uses the folder.

const health = async () => (await fetch(`${GIT_BUILD}/health`)).status;

test("a second git + build server on the same data does not start, and a new one starts after a SIGKILL", async () => {
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-cloud-lock-"));
  // Nobody signs in: no issuer.
  const installed = await installImages(temp.path, "http://127.0.0.1:9", LOW_LIMITS, null);
  {
    await using _stopped = await installed.start();
    await expect(installed.startGitBuild()).rejects.toThrow(
      "another server of aula-cloud uses the folder /data: stop it first",
    );
    expect(await health()).toBe(200);
    installed.kill();
    await expect(health()).rejects.toThrow("fetch failed");
  }
  await using _stopped = await installed.start();
  expect(await health()).toBe(200);
});
