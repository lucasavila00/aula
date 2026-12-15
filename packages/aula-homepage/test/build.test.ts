// build.ts writes the homepage and copies one still of `aula preview` for each picture (#1533).
import { spawn } from "node:child_process";
import { mkdtempDisposable, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test } from "vitest";

const BUILD = fileURLToPath(new URL("../build.ts", import.meta.url));

/** Runs build.ts; its exit code and its stderr. */
function build(site: string, posters: string): Promise<{ code: number | null | undefined; stderr: string }> {
  const child = spawn("node", [BUILD, site, posters], { stdio: ["ignore", "ignore", "pipe"] });
  let stderr = "";
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => (stderr += chunk));
  return new Promise((done) => child.on("close", (code) => done({ code, stderr })));
}

/** Writes `count` stills (L0010.png, L0020.png, ...) of a chapter, each holding its own name. */
async function stills(posters: string, lang: string, chapter: string, count: number): Promise<void> {
  const folder = join(posters, lang, chapter, "stills");
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, "sheet-00.png"), "sheet");
  for (let move = 1; move <= count; move++) {
    const name = `L${String(move * 10).padStart(4, "0")}.png`;
    await writeFile(join(folder, name), name);
  }
}

test("a missing still is an error that names the aula preview command to run", async () => {
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-homepage-"));
  const { code, stderr } = await build(join(temp.path, "site"), join(temp.path, "posters"));
  expect(code).not.toBe(0);
  expect(stderr).toContain("no still 6");
  expect(stderr).toContain(
    `pnpm aula preview projects/en ${join(temp.path, "posters", "en")} watch-then-ask --video from-request-to-video --no-guides`,
  );
});

test("each picture is the still of its move, counted in the order of the lines", async () => {
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-homepage-"));
  const posters = join(temp.path, "posters");
  await stills(posters, "en", "watch-then-ask", 9);
  for (const lang of ["en", "pt-br", "es-419"]) await stills(posters, lang, "words-and-pictures-together", 12);
  const site = join(temp.path, "site");
  expect(await build(site, posters)).toEqual({ code: 0, stderr: "" });
  expect(await readFile(join(site, "hero.png"), "utf8")).toBe("L0060.png");
  for (const lang of ["en", "pt-br", "es-419"]) {
    expect(await readFile(join(site, `poster-${lang}.png`), "utf8")).toBe("L0090.png");
  }
  const html = await readFile(join(site, "index.html"), "utf8");
  expect(html).not.toMatch(/<!-- aula:|\/\* aula:/);
});
