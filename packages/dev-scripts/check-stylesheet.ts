// `pnpm check:stylesheet`: the player, the aula-cloud web app, its MCP card, the Storybook and the
// homepage ship the one Tailwind build of the repository (generated/app.css of aula-ui, #2156) byte
// for byte. It reads the builds that exist: `pnpm install` makes the player, `pnpm build-storybook`
// the Storybook, and pack-check.sh the web app and the card. It
// builds only the homepage, which takes about a second. CI's lint job runs it after these builds.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { mkdtempDisposable } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const folderOf = (file: string): string => dirname(fileURLToPath(file));
const PLAYER = folderOf(import.meta.resolve("@beff/aula-player/site/index.html"));
const CLOUD = folderOf(import.meta.resolve("aula-cloud-client/card.html"));
const STORYBOOK = folderOf(import.meta.resolve("aula-storybook/index.html"));

for (const [folder, command] of [
  [PLAYER, "pnpm install"],
  [CLOUD, "pnpm --filter aula-cloud-client build"],
  [STORYBOOK, "pnpm build-storybook"],
] as const) {
  if (!existsSync(folder)) throw new Error(`${folder} does not exist: run ${command}`);
}

const css = readFileSync(new URL(import.meta.resolve("aula-ui/app.css")));
const hash = createHash("sha256").update(css).digest("hex");

/** The text of each `<style>` of an HTML file. */
const styles = (file: string): Buffer[] =>
  [...readFileSync(file, "utf8").matchAll(/<style>([\s\S]*?)<\/style>/g)].map((match) => Buffer.from(match[1] ?? ""));

// The stylesheet that the page of the player links, named by its content.
const link = /<link\b[^>]*\brel="stylesheet"[^>]*>/.exec(readFileSync(join(PLAYER, "index.html"), "utf8"))?.[0];
const href = /\bhref="([^"]+)"/.exec(link ?? "")?.[1];
if (href?.endsWith(`/app-${hash.slice(0, 8)}.css`) !== true) {
  throw new Error(`the page of the player links ${String(href)}, not app-${hash.slice(0, 8)}.css: run pnpm install`);
}

await using temp = await mkdtempDisposable(join(tmpdir(), "aula-homepage-"));
execFileSync(process.execPath, [fileURLToPath(import.meta.resolve("aula-homepage/build")), temp.path], {
  stdio: "inherit",
});

/** The stylesheets of each app: one of them is the Tailwind build. */
const apps: Record<string, Buffer[]> = {
  "the player": [readFileSync(join(PLAYER, href))],
  "the aula-cloud web app": readdirSync(join(CLOUD, "app"))
    .filter((name) => name.endsWith(".css"))
    .map((name) => readFileSync(join(CLOUD, "app", name))),
  "the MCP card": styles(join(CLOUD, "card.html")),
  "the Storybook": [readFileSync(join(STORYBOOK, "aula-app.css"))],
  "the homepage": styles(join(temp.path, "index.html")),
};
const other = Object.keys(apps).filter((app) => apps[app]?.some((bytes) => bytes.equals(css)) !== true);
if (other.length > 0) {
  throw new Error(
    `the stylesheet of ${other.join(", ")} is not packages/aula-ui/generated/app.css: build it again, and copy that file with no change`,
  );
}
console.log(`stylesheet check ok: ${Object.keys(apps).join(", ")}`);
