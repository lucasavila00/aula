import { mkdir, mkdtempDisposable, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "vitest";

import { init } from "../src/init.ts";

test("init writes a project whose package.json lists each player", async () => {
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-cloud-"));
  const out = join(temp.path, "videos-app");
  expect(await init({ mkdir, writeFile }, out, ["0.36.0", "0.35.0", "0.36.0"])).toEqual(["0.35.0", "0.36.0"]);
  const manifest: unknown = JSON.parse(await readFile(join(out, "package.json"), "utf8"));
  expect(Reflect.get(Object(manifest), "dependencies")).toEqual({
    "aula-player-0.35.0": "npm:@beff/aula-player@0.35.0",
    "aula-player-0.36.0": "npm:@beff/aula-player@0.36.0",
  });
  expect(Reflect.get(Object(manifest), "scripts")).toEqual({
    dev: "node copy-players.js && wrangler dev",
    deploy: "node copy-players.js && wrangler deploy",
  });
  expect(await readFile(join(out, ".gitignore"), "utf8")).toBe("node_modules/\n.wrangler/\npublic/players/\n");
  expect(await readFile(join(out, "wrangler.jsonc"), "utf8")).toContain(`"directory": "./public"`);
  expect(await readFile(join(out, "README.md"), "utf8")).toContain("npm run dev");
});
