// The answers of `aula dev` with no Node, in a bare V8 context of Node (fixtures/bare/host.ts), are those of
// the Node CLI (fixtures/bare/dev.ts).
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { expect, test } from "vitest";

import { writeBare } from "../scripts/build-bare.ts";
import { compareDev } from "./fixtures/bare/dev.ts";
import { nodeHost } from "./fixtures/bare/ways.ts";

test("run(args, host) serves aula dev as the Node CLI", { timeout: 300_000 }, async () => {
  await using out = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-package-"));
  await writeBare(out.path);
  await expect(compareDev(nodeHost(out.path))).resolves.toBeUndefined();
});
