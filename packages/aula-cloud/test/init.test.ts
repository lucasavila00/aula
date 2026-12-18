import { cp, mkdir, mkdtempDisposable, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { expect, test } from "vitest";

import { init } from "../src/init.ts";

const fs = { cp, mkdir, readFile, writeFile };

/** Writes a player of the version `aula` and the format `format` into `folder`. */
async function player(folder: string, aula: string, format: number): Promise<string> {
  await mkdir(join(folder, "assets"), { recursive: true });
  await writeFile(join(folder, "aula-player.json"), JSON.stringify({ format, aula }));
  await writeFile(join(folder, "index.html"), `<html lang="{{aula:lang}}"></html>`);
  await writeFile(join(folder, "assets/index.js"), "");
  return folder;
}

test("init writes a Wrangler project with each player in players/<version>/", async () => {
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-cloud-"));
  const players = [await player(join(temp.path, "p1"), "0.35.0", 1), await player(join(temp.path, "p2"), "0.36.0", 1)];
  const out = join(temp.path, "videos-app");
  expect(await init(fs, out, players)).toEqual(["0.35.0", "0.36.0"]);
  const wrangler = await readFile(join(out, "wrangler.jsonc"), "utf8");
  expect(wrangler).toContain(`"main": "src/index.js"`);
  expect(wrangler).toContain(`"directory": "./players"`);
  expect(await readFile(join(out, "src/index.js"), "utf8")).toContain("env.ASSETS.fetch");
  for (const version of ["0.35.0", "0.36.0"]) {
    expect(JSON.parse(await readFile(join(out, "players", version, "aula-player.json"), "utf8"))).toEqual({
      format: 1,
      aula: version,
    });
    expect(await readFile(join(out, "players", version, "assets/index.js"), "utf8")).toBe("");
  }
});

test("init refuses a player of another format", async () => {
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-cloud-"));
  const other = await player(join(temp.path, "p"), "0.35.0", 2);
  await expect(init(fs, join(temp.path, "out"), [other])).rejects.toThrow(
    "has the format 2, and aula-cloud reads the format 1",
  );
});
