// The Node bundler: `await using` stops esbuild at the end of the scope, also after an error.
// And `nodeTree`: its `diskPath` is the one of @beff/aula-project/node, so `aula site`/`web`
// and `aula export` read the same copy of a nested package.
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";
import { diskPath, host } from "@beff/aula-project/node";
import { expect, test } from "vitest";

import { createNodeBundler, nodeTree } from "./bundler.ts";
import type { FsCapability } from "./capabilities.ts";

test("a build error in the scope of a bundler stops esbuild", async () => {
  let stops = 0;
  const esbuild = {
    build: () => Promise.reject(new Error("the build stopped")),
    stop: () => {
      stops += 1;
      return Promise.resolve();
    },
  };
  const bundle = async (): Promise<void> => {
    await using bundler = createNodeBundler(() => Promise.resolve(esbuild));
    await bundler.build({ entryPoints: ["index.ts"], write: false });
  };
  await expect(bundle()).rejects.toThrow("the build stopped");
  expect(stops).toBe(1);
});

test("a nested package is the copy the host loaded, in the tree and in diskPath", async () => {
  await using folder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-diskpath-"));
  const root = folder.path;
  const nested = path.join(root, "node_modules", "kit-a", "node_modules", "nested-copy-pkg");
  const top = path.join(root, "node_modules", "nested-copy-pkg");
  await fs.mkdir(nested, { recursive: true });
  await fs.mkdir(top, { recursive: true });
  await fs.writeFile(path.join(nested, "logo.svg"), "nested");
  await fs.writeFile(path.join(top, "logo.svg"), "top");
  const capabilities = Capabilities.create<FsCapability>({
    fs: { ...fs, existsSync, statSync, readFileSync },
  });
  const tree = nodeTree(capabilities, root);
  // The host of Node loaded the package from the nested copy (its `name` records the folder):
  // walking up from the root would find the other copy instead.
  expect(host(capabilities, root).name(path.join(nested, "logo.svg"))).toBe("node_modules/nested-copy-pkg/logo.svg");
  const file = "node_modules/nested-copy-pkg/logo.svg";
  expect(diskPath(capabilities, root, file)).toBe(path.join(nested, "logo.svg"));
  expect(tree.diskPath(file)).toBe(path.join(nested, "logo.svg"));
  expect(await tree.read(file)).toBe("nested");
});
