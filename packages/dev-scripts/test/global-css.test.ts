// One global Tailwind build (#2156): the player, the cloud app, the MCP card, the homepage and the
// Storybook ship the same CSS file byte for byte (the same hash). The test builds the apps that
// `pnpm install` does not build, and reads the player that its prepare script built.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtempDisposable } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test } from "vitest";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const GENERATED = join(ROOT, "packages/aula-ui/generated/app.css");
const PLAYER_SITE = join(ROOT, "packages/aula-cli/web/site");
const CLOUD = join(ROOT, "packages/aula-cloud-client/dist");
const STORYBOOK = join(ROOT, "packages/aula-storybook/storybook-static");
const HOMEPAGE = join(ROOT, "packages/aula-homepage/build.ts");

/** The SHA-256 of `bytes`, as hex. */
const sha = (bytes: Buffer | string): string => createHash("sha256").update(bytes).digest("hex");

/** Runs a command in the root, and fails with its output when it fails. */
function run(command: string, args: readonly string[]): void {
  execFileSync(command, args, { cwd: ROOT, stdio: "pipe" });
}

test("every app ships the one Tailwind stylesheet byte for byte", { timeout: 180_000 }, async () => {
  const css = readFileSync(GENERATED);
  const hash = sha(css);
  if (!existsSync(join(PLAYER_SITE, "index.html"))) run("pnpm", ["--silent", "--filter", "@beff/aula-player", "build"]);
  run("pnpm", ["--silent", "--filter", "aula-cloud-client", "build"]);
  run("pnpm", ["--silent", "build-storybook"]);

  const same = (bytes: Buffer | string, name: string): void => {
    expect({ name, hash: sha(bytes) }).toEqual({ name, hash });
  };

  // The player: the stylesheet that its page links, named by its content.
  const playerHtml = readFileSync(join(PLAYER_SITE, "index.html"), "utf8");
  const href = [...playerHtml.matchAll(/<link\b[^>]*>/g)]
    .map(([tag]) => tag)
    .find((tag) => /\brel="stylesheet"/.test(tag))
    ?.match(/\bhref="([^"]+)"/)?.[1];
  expect(href).toBeDefined();
  const playerCss = join(PLAYER_SITE, href?.replace(/^\.\//, "") ?? "");
  expect(playerCss.endsWith(`/app-${hash.slice(0, 8)}.css`)).toBe(true);
  same(readFileSync(playerCss), playerCss);

  // The web app and its MCP card.
  const cloudCss = join(CLOUD, "app", readdirSync(join(CLOUD, "app")).find((name) => name.endsWith(".css")) ?? "");
  same(readFileSync(cloudCss), cloudCss);
  const cardHtml = readFileSync(join(CLOUD, "card.html"), "utf8");
  const cardStyle = /<style>([\s\S]*?)<\/style>/.exec(cardHtml)?.[1];
  expect(cardStyle).toBeDefined();
  same(cardStyle ?? "", "card.html");

  // The Storybook.
  const storybookCss = join(STORYBOOK, "aula-app.css");
  same(readFileSync(storybookCss), storybookCss);

  // The homepage, with the fake still that its build asks for.
  await using temp = await mkdtempDisposable(join(tmpdir(), "aula-global-css-"));
  const posters = join(temp.path, "posters");
  const stills = join(posters, "en", "watch-then-ask", "stills");
  mkdirSync(stills, { recursive: true });
  for (let move = 1; move <= 6; move++) {
    writeFileSync(join(stills, `L${String(move * 10).padStart(4, "0")}.png`), "still");
  }
  const site = join(temp.path, "site");
  run(process.execPath, [HOMEPAGE, site, posters]);
  const home = readFileSync(join(site, "index.html"), "utf8");
  const styles = [...home.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((match) => match[1] ?? "");
  expect(styles).toContain(css.toString("utf8"));
  expect(styles.map((style) => sha(Buffer.from(style)))).toContain(hash);
});
