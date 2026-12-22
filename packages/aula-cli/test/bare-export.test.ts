// `aula export` with no Node, in a bare V8 context of Node (fixtures/bare/host.ts), is that of the Node CLI
// (fixtures/bare/commands.ts). No sound plays: ffmpeg writes files.
import { spawnSync } from "node:child_process";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test } from "vitest";

import { writeBare } from "../scripts/build-bare.ts";
import { compareExports } from "./fixtures/bare/commands.ts";

const HOST = fileURLToPath(new URL("fixtures/bare/host.ts", import.meta.url));

/** True when ffmpeg and ffprobe are on the PATH: in CI, they are. */
const media = ["ffmpeg", "ffprobe"].every((tool) => spawnSync(tool, ["-version"]).error == null);

test.skipIf(!media && process.env["CI"] == null)(
  "run(args, host) exports the video of the Node CLI",
  { timeout: 400_000 },
  async () => {
    await using out = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-package-"));
    await writeBare(out.path);
    const host = [process.execPath, "--no-warnings", "--experimental-vm-modules", HOST, out.path] as const;
    await expect(compareExports(host)).resolves.toBeUndefined();
  },
);
