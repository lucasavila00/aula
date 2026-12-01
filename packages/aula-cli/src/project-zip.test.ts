import { existsSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";
import * as esbuild from "esbuild-wasm";
import { expect, test } from "vitest";

import type { FsCapability } from "./capabilities.ts";
import { projectFiles } from "./project-zip.ts";

const capabilities = Capabilities.create<FsCapability>({ fs: { ...fs, existsSync } });

/** A new folder with `files`; its path. */
async function folder(files: Record<string, string>): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "aula-zip-"));
  for (const [file, text] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await fs.writeFile(path.join(root, file), text);
  }
  return root;
}

test("a project zip: the files that the project uses, the kit in node_modules, and the project folder", async () => {
  const root = await folder({
    "package.json": JSON.stringify({ aula: { entry: "videos/index.ts", theme: "my-kit" } }),
    "pnpm-workspace.yaml": "packages:\n  - kit\n",
    "kit/package.json": JSON.stringify({ name: "my-kit", exports: { ".": "./index.ts" } }),
    "kit/index.ts": `import { m } from "@beff/aula";\nimport { ink } from "./palette.ts";\nexport const theme = { ink, m };\n`,
    "kit/palette.ts": `export const ink = "#000";\n`,
    "kit/unused.ts": "export const unused = 1;\n",
    "node_modules/lib/package.json": JSON.stringify({ name: "lib", main: "main.js" }),
    "node_modules/lib/main.js": "export const twice = (x) => 2 * x;\n",
    "node_modules/lib/other.js": "export const other = 1;\n",
    "videos/index.ts": [
      `import { defineProject } from "@beff/aula";`,
      `import { paragraph } from "@beff/aula-method";`,
      `import { theme } from "my-kit";`,
      `import { twice } from "lib";`,
      `import chapter from "./chapter.ts";`,
      `export default defineProject({ title: String(twice(1)), chapters: [chapter], theme, paragraph });`,
    ].join("\n"),
    "videos/chapter.ts": "export default 1;\n",
    "videos/notes.md": "# Notes\n",
    "videos/pictures/vault.png": "png",
    "videos/.hidden": "x",
    "other/index.ts": "export default 2;\n",
  });
  const files = await projectFiles(capabilities, esbuild, root, "videos/index.ts", "my-kit");
  await fs.rm(root, { recursive: true });
  expect(Object.fromEntries(files)).toMatchInlineSnapshot(`
    {
      "node_modules/lib/main.js": "node_modules/lib/main.js",
      "node_modules/lib/package.json": "node_modules/lib/package.json",
      "node_modules/my-kit/index.ts": "kit/index.ts",
      "node_modules/my-kit/package.json": "kit/package.json",
      "node_modules/my-kit/palette.ts": "kit/palette.ts",
      "package.json": null,
      "videos/chapter.ts": "videos/chapter.ts",
      "videos/index.ts": "videos/index.ts",
      "videos/notes.md": "videos/notes.md",
      "videos/pictures/vault.png": "videos/pictures/vault.png",
    }
  `);
});
