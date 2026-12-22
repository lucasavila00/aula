// The commands of aula with no Node, in a bare V8 context of Node (fixtures/bare/host.ts), are those of
// the Node CLI (fixtures/bare/commands.ts).
import { fileURLToPath } from "node:url";

import { expect, test } from "vitest";

import { compareCommands } from "./fixtures/bare/commands.ts";

const HOST = fileURLToPath(new URL("fixtures/bare/host.ts", import.meta.url));

test(
  "run(args, host) gives the output, the files and the exit code of the Node CLI",
  { timeout: 300_000 },
  async () => {
    const host = [process.execPath, "--no-warnings", "--experimental-vm-modules", HOST] as const;
    await expect(compareCommands(host)).resolves.toBeUndefined();
  },
);
