import { mkdtempDisposable } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect } from "@playwright/test";

import { APP, installImage, LOW_LIMITS, test } from "../cloud-setup.ts";

// The lock of the folder `data`, with the Docker image of aula-cloud (crates/aula-cloud-server).

const health = async () => (await fetch(`${APP}/health`)).status;

test("a second server on the same data does not start, and a new one starts after a SIGKILL", async () => {
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-cloud-lock-"));
  // Nobody signs in: no issuer.
  const installed = await installImage(temp.path, "http://127.0.0.1:9", LOW_LIMITS, null);
  {
    await using _stopped = await installed.start();
    await expect(installed.start()).rejects.toThrow(
      "another server of aula-cloud uses the folder /data: stop it first",
    );
    expect(await health()).toBe(200);
    installed.kill();
    await expect(health()).rejects.toThrow("fetch failed");
  }
  await using _stopped = await installed.start();
  expect(await health()).toBe(200);
});
