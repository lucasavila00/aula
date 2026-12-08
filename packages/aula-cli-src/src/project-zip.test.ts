import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";
import * as esbuild from "esbuild-wasm";
import { expect, test } from "vitest";

import type { FsCapability } from "./capabilities.ts";
import { projectFiles } from "./project-zip.ts";

const capabilities = Capabilities.create<FsCapability>({ fs: { ...fs, existsSync, statSync, readFileSync } });

/** A new temporary folder with `files` (`await using` removes it). */
async function folder(files: Record<string, string>): Promise<fs.DisposableTempDir> {
  const root = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-zip-"));
  for (const [file, text] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(root.path, file)), { recursive: true });
    await fs.writeFile(path.join(root.path, file), text);
  }
  return root;
}

test("a project zip: the project folder at the root, and each package it imports in node_modules", async () => {
  await using rootFolder = await folder({
    "pnpm-workspace.yaml": "packages:\n  - kit\n",
    "kit/package.json": JSON.stringify({ name: "my-kit", exports: { ".": "./index.ts" } }),
    "kit/index.ts": `import { m } from "@beff/aula";\nimport { ink } from "./palette.ts";\nexport const theme = { ink, m };\n`,
    "kit/palette.ts": `export const ink = "#000";\n`,
    "kit/unused.ts": "export const unused = 1;\n",
    "node_modules/lib/package.json": JSON.stringify({ name: "lib", main: "main.js" }),
    "node_modules/lib/main.js": "export const twice = (x) => 2 * x;\n",
    "node_modules/lib/other.js": "export const other = 1;\n",
    "projects/vault/index.ts": [
      `import { defineProject } from "@beff/aula";`,
      `import { paragraph } from "@beff/aula-method";`,
      `import { theme } from "my-kit";`,
      `import { twice } from "lib";`,
      `import chapter from "./chapter.ts";`,
      `export default defineProject({ music: false, title: String(twice(1)), chapters: [chapter], theme, paragraph });`,
    ].join("\n"),
    "projects/vault/chapter.ts": "export default 1;\n",
    "projects/vault/notes.md": "# Notes\n",
    "projects/vault/pictures/vault.png": "png",
    "projects/vault/.hidden": "x",
    "projects/other/index.ts": "export default 2;\n",
  });
  const root = rootFolder.path;
  const files = await projectFiles(capabilities, esbuild, root, "projects/vault");
  expect(Object.fromEntries(files)).toMatchInlineSnapshot(`
    {
      "chapter.ts": "projects/vault/chapter.ts",
      "index.ts": "projects/vault/index.ts",
      "node_modules/lib/main.js": "node_modules/lib/main.js",
      "node_modules/lib/package.json": "node_modules/lib/package.json",
      "node_modules/my-kit/index.ts": "kit/index.ts",
      "node_modules/my-kit/package.json": "kit/package.json",
      "node_modules/my-kit/palette.ts": "kit/palette.ts",
      "notes.md": "projects/vault/notes.md",
      "pictures/vault.png": "projects/vault/pictures/vault.png",
    }
  `);
});

test("a file outside the project folder that is in no package stops the zip", async () => {
  await using rootFolder = await folder({
    "projects/shared.ts": "export const helper = 1;\n",
    "projects/vault/index.ts": `import { helper } from "../shared.ts";\nexport default helper;\n`,
  });
  const root = rootFolder.path;
  const failed = projectFiles(capabilities, esbuild, root, "projects/vault");
  await expect(failed).rejects.toThrowErrorMatchingInlineSnapshot(
    `[Error: projects/vault/ imports projects/shared.ts, which is not in the project folder and not in a package: move the file into projects/vault/, or import it from a package (a kit)]`,
  );
});
