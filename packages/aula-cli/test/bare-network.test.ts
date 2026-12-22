// The downloads of aula with no Node, in a bare V8 context of Node (fixtures/bare/host.ts), are those of
// the Node CLI (fixtures/bare/network.ts).
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { expect, test } from "vitest";

import { writeBare } from "../scripts/build-bare.ts";
import { compareNetwork } from "./fixtures/bare/network.ts";
import { nodeHost } from "./fixtures/bare/ways.ts";

test(
  "run(args, host) downloads and narrates as the Node CLI, and its errors are the same",
  { timeout: 300_000 },
  async () => {
    await using out = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-package-"));
    await writeBare(out.path);
    await expect(compareNetwork(nodeHost(out.path))).resolves.toBeUndefined();
  },
);
