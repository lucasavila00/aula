// `aula export` with no Node, in a bare V8 context of Node (fixtures/bare/host.ts), is that of the Node CLI
// (fixtures/bare/export.ts). No sound plays: ffmpeg writes files.
import { spawnSync } from "node:child_process";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { expect, test } from "vitest";

import { writeBare } from "../scripts/build-bare.ts";
import { compareExports } from "./fixtures/bare/export.ts";
import { nodeHost } from "./fixtures/bare/ways.ts";

/** True when ffmpeg and ffprobe are on the PATH: in CI, they are. */
const media = ["ffmpeg", "ffprobe"].every((tool) => spawnSync(tool, ["-version"]).error == null);

test.skipIf(!media && process.env["CI"] == null)(
  "run(args, host) exports the video of the Node CLI",
  { timeout: 400_000 },
  async () => {
    await using out = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-package-"));
    await writeBare(out.path);
    await expect(compareExports(nodeHost(out.path))).resolves.toBeUndefined();
  },
);
