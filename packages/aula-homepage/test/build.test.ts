// build.ts writes the homepage and the docs pages in the shell, with their pictures (#1533, #2499).
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtempDisposable, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test } from "vitest";

const BUILD = fileURLToPath(new URL("../build.ts", import.meta.url));
/** Each page of the site, as its folder. */
const PAGES = ["", "docs", "docs/ask", "docs/watch", "docs/drafts", "docs/share", "voice"];
/** The addresses of the videos, which `aula build` writes beside these pages. */
const VIDEOS = /^(en|pt-br|es)\/([a-z-]+\/)?$/;

/** Builds the site into a temporary folder. */
async function build() {
  const temp = await mkdtempDisposable(join(tmpdir(), "aula-homepage-"));
  const child = spawn("node", [BUILD, temp.path], { stdio: ["ignore", "ignore", "pipe"] });
  let stderr = "";
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => (stderr += chunk));
  const code = await new Promise((done) => child.on("close", done));
  expect({ code, stderr }).toEqual({ code: 0, stderr: "" });
  return {
    path: temp.path,
    read: (page: string): Promise<string> => readFile(join(temp.path, page, "index.html"), "utf8"),
    [Symbol.asyncDispose]: (): Promise<void> => temp[Symbol.asyncDispose](),
  };
}

/** The values of an attribute in the page. */
const values = (html: string, attribute: string): string[] =>
  [...html.matchAll(new RegExp(` ${attribute}="([^"]*)"`, "g"))].map((match) => match[1] ?? "");

test("each link and each picture of the pages is in the site", async () => {
  await using site = await build();
  for (const page of PAGES) {
    const html = await site.read(page);
    expect(html).not.toMatch(/<!-- aula:|{{|<say/);
    for (const href of values(html, "href")) {
      if (/^(https:|data:)/.test(href) || VIDEOS.test(href)) continue;
      const [path = "", anchor] = href.split("#");
      const target = join(site.path, page, path, "index.html");
      const found = existsSync(target) && (await readFile(target, "utf8")).includes(anchor ? ` id="${anchor}"` : "");
      expect({ page, href, found }).toEqual({ page, href, found: true });
    }
    for (const picture of [...values(html, "src"), ...values(html, "srcset")]) {
      expect({ page, picture, found: existsSync(join(site.path, page, picture)) }).toEqual({
        page,
        picture,
        found: true,
      });
    }
  }
});

test("the name of a picture has the hash of its bytes, and a page uses each picture", async () => {
  await using site = await build();
  const home = await site.read("");
  const files = (await readdir(site.path, { withFileTypes: true })).filter((entry) => entry.isFile());
  for (const { name } of files.filter((file) => file.name !== "index.html")) {
    const bytes = await readFile(join(site.path, name));
    expect(name).toContain(`-${createHash("sha256").update(bytes).digest("hex").slice(0, 8)}.`);
    expect(home).toContain(name);
  }
  // The preview of a link in a chat needs the whole address.
  expect(home).toMatch(
    /<meta property="og:image" content="https:\/\/lucasavila00\.github\.io\/aula\/social-[0-9a-f]{8}\.png" \/>/,
  );
});

test("the homepage plays a video, gives the install line and leads to the videos, the docs and aula-cloud", async () => {
  await using site = await build();
  const home = await site.read("");
  expect(home).toMatch(/<p id="say-1"[^>]*>Install aula: /);
  // Without the script, no button that does nothing.
  expect(home).toContain('<button type="button" hidden data-copy="say-1"');
  const links = values(home, "href");
  for (const link of [
    "en/",
    "en/from-request-to-video/",
    "en/from-chapter-module-to-video/",
    "en/inside-the-rust-engine/",
    "pt-br/from-request-to-video/",
    "es/from-request-to-video/",
    "./docs/",
    "https://github.com/lucasavila00/aula/blob/main/docs/cloud/install.md",
  ]) {
    expect(links).toContain(link);
  }
});

test("a docs page has the list of the docs pages and its Next link", async () => {
  await using site = await build();
  const ask = await site.read("docs/ask");
  expect(ask).toMatch(/<a href="\.\.\/\.\.\/docs\/ask\/" aria-current="page"[^>]*>Ask for a video<\/a>/);
  expect(ask).toMatch(/<a [^>]*href="\.\.\/\.\.\/docs\/watch\/">Next: Watch and change<\/a>/);
  expect(await site.read("docs/share")).not.toContain("Next:");
});
