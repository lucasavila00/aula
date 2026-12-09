// `node build-site.ts <folder> <out> [<base>]`: the site of a folder, as `aula site <folder> <out>
// [--base <base>]` makes it (`site` of aula-cli-src), with the hosts of the tests (`TEST_HOSTS`,
// hosts.ts) in place of aula's hosts. The paths are from the root of the repository.
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";

import type { FsCapability, HostedFilesCapability, LogCapability } from "../aula-cli-src/src/capabilities.ts";
import { site } from "../aula-cli-src/src/site.ts";
import { TEST_HOSTS } from "./hosts.ts";

const [folder, out, base, ...more] = process.argv.slice(2);
if (folder === undefined || out === undefined || more.length > 0) {
  throw new Error("usage: node build-site.ts <folder> <out> [<base>]");
}
const root = fileURLToPath(new URL("../../", import.meta.url));
const capabilities = Capabilities.create<FsCapability | HostedFilesCapability | LogCapability>({
  fs: { ...fs, existsSync, statSync, readFileSync },
  hostedFiles: () => Promise.reject(new Error("a site with the hosts of the tests has no copy of the hosted files")),
  log: {
    out: (line) => console.log(line),
    write: (text) => process.stdout.write(text),
    err: (line) => console.error(line),
  },
});
const built = await site(capabilities, {
  folder: path.resolve(root, folder),
  out: path.resolve(root, out),
  base: base ?? null,
  hosts: TEST_HOSTS,
});
if (!built) process.exit(1);
