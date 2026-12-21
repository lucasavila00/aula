// build.ts writes the homepage and the docs pages in the shell, and copies one still of
// `aula preview` for each picture (#1533).
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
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
    `cd projects/en && pnpm aula preview ${join(temp.path, "posters", "en")} 6 --video from-request-to-video --no-guides`,
  );
});

test("the picture is the still of its move, counted in the order of the lines", async () => {
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-homepage-"));
  const posters = join(temp.path, "posters");
  await stills(posters, "en", "watch-then-ask", 9);
  const site = join(temp.path, "site");
  expect(await build(site, posters)).toEqual({ code: 0, stderr: "" });
  // The name has the hash of the bytes, and the page and its Open Graph tag have the name.
  const hero = `hero-${createHash("sha256").update("L0060.png").digest("hex").slice(0, 8)}.png`;
  expect(await readFile(join(site, hero), "utf8")).toBe("L0060.png");
  const html = await readFile(join(site, "index.html"), "utf8");
  expect(html).toContain(` src="${hero}"`);
  expect(html).toContain(`<meta property="og:image" content="https://lucasavila00.github.io/aula/${hero}" />`);
  expect(html).not.toMatch(/<!-- aula:|\/\* aula:|{{/);
});

test("a docs page has the row of the docs pages, its Next link, and relative links", async () => {
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-homepage-"));
  const posters = join(temp.path, "posters");
  await stills(posters, "en", "watch-then-ask", 9);
  const site = join(temp.path, "site");
  expect(await build(site, posters)).toEqual({ code: 0, stderr: "" });
  const ask = await readFile(join(site, "docs", "ask", "index.html"), "utf8");
  expect(ask).not.toMatch(/<!-- aula:|\/\* aula:|{{/);
  expect(ask).toContain(
    '<a href="../../docs/ask/" aria-current="page" class="text-page-fg font-semibold no-underline underline-offset-[0.18em] hover:underline">Ask for a video</a>',
  );
  expect(ask).toContain(
    '<a class="text-accent underline underline-offset-[0.18em]" href="../../docs/watch/">Next: Watch and change</a>',
  );
  expect(ask).toContain(
    '<a class="name mr-auto flex items-center gap-2 text-[1.2rem] font-bold text-page-fg no-underline underline-offset-[0.18em]" href="../../">',
  );
  const share = await readFile(join(site, "docs", "share", "index.html"), "utf8");
  expect(share).not.toContain("Next:");
});
