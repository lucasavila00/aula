import { mkdir, mkdtempDisposable, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "vitest";

import { init } from "../src/init.ts";

test("init writes a project whose package.json lists each player and pins each dependency", async () => {
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-cloud-"));
  const out = join(temp.path, "videos-app");
  expect(await init({ mkdir, writeFile }, out, ["0.36.0", "0.35.0", "0.36.0"], "s3cret")).toEqual(["0.35.0", "0.36.0"]);
  const manifest: unknown = JSON.parse(await readFile(join(out, "package.json"), "utf8"));
  expect(Reflect.get(Object(manifest), "dependencies")).toEqual({
    "@modelcontextprotocol/server": "2.4.0",
    agents: "0.37.1",
    "aula-player-0.35.0": "npm:@beff/aula-player@0.35.0",
    "aula-player-0.36.0": "npm:@beff/aula-player@0.36.0",
    jose: "6.3.1",
  });
  expect(Reflect.get(Object(manifest), "scripts")).toEqual({
    dev: "node copy-players.js && wrangler dev",
    deploy: "node copy-players.js && wrangler deploy",
  });
  expect(await readFile(join(out, ".gitignore"), "utf8")).toBe(
    "node_modules/\n.wrangler/\n.dev.vars\npublic/players/\n",
  );
  expect(await readFile(join(out, ".dev.vars"), "utf8")).toContain("UPLOAD_SECRET=s3cret\n");
  expect(await readFile(join(out, "wrangler.jsonc"), "utf8")).toContain(`"bucket_name": "aula-cloud-bundles"`);
  expect(await readFile(join(out, "README.md"), "utf8")).toContain("OIDC_ISSUER");
});
