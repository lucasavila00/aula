import { cp, mkdir, mkdtempDisposable, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test } from "vitest";

import { init } from "../src/init.ts";

test("init copies the template and the Worker, and writes a package.json that lists each player", async () => {
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-cloud-"));
  // A stand-in for the build of the Worker.
  await mkdir(join(temp.path, "licenses"));
  await writeFile(join(temp.path, "worker.js"), "export default {};\n");
  await writeFile(join(temp.path, "licenses/jose-LICENSE.txt"), "MIT\n");
  const sources = {
    template: fileURLToPath(new URL("../template/", import.meta.url)),
    worker: join(temp.path, "worker.js"),
    licenses: join(temp.path, "licenses"),
  };
  const out = join(temp.path, "videos-app");
  expect(await init({ mkdir, writeFile, cp }, sources, out, ["0.36.0", "0.35.0", "0.36.0"], "s3cret")).toEqual([
    "0.35.0",
    "0.36.0",
  ]);
  const manifest: unknown = JSON.parse(await readFile(join(out, "package.json"), "utf8"));
  expect(Reflect.get(Object(manifest), "dependencies")).toEqual({
    "aula-player-0.35.0": "npm:@beff/aula-player@0.35.0",
    "aula-player-0.36.0": "npm:@beff/aula-player@0.36.0",
  });
  expect(Reflect.get(Object(manifest), "scripts")).toEqual({
    dev: "node copy-players.js && wrangler dev",
    deploy: "node copy-players.js && wrangler deploy",
  });
  expect(await readFile(join(out, ".gitignore"), "utf8")).toBe(
    "node_modules/\n.wrangler/\n.dev.vars\npublic/players/\n",
  );
  expect(await readFile(join(out, ".dev.vars"), "utf8")).toContain("UPLOAD_SECRET=s3cret\n");
  expect(await readFile(join(out, "src/worker.js"), "utf8")).toBe("export default {};\n");
  expect(await readFile(join(out, "licenses/jose-LICENSE.txt"), "utf8")).toBe("MIT\n");
  expect(await readFile(join(out, "wrangler.jsonc"), "utf8")).toContain(`"main": "src/worker.js"`);
});
