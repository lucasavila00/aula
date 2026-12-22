// The commands of aula with no Node, in a bare V8 context of Node (fixtures/bare/host.ts), are those of
// the Node CLI (fixtures/bare/commands.ts).
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test } from "vitest";

import { writeBare } from "../scripts/build-bare.ts";
import { compareCommands } from "./fixtures/bare/commands.ts";

const HOST = fileURLToPath(new URL("fixtures/bare/host.ts", import.meta.url));

test(
  "run(args, host) gives the output, the files and the exit code of the Node CLI",
  { timeout: 300_000 },
  async () => {
    await using out = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-package-"));
    await writeBare(out.path);
    const host = [process.execPath, "--no-warnings", "--experimental-vm-modules", HOST, out.path] as const;
    await expect(compareCommands(host)).resolves.toBeUndefined();
  },
);
