import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { expect, test } from "vitest";

const CLI = fileURLToPath(new URL("../src/cli.ts", import.meta.url));

/** `aula-cloud` with `args`: its exit code and its two outputs. */
const run = (...args: string[]) => spawnSync("node", [CLI, ...args], { encoding: "utf8" });

test("help and --help print the commands, the settings of .env and where OPERATING.md is", () => {
  const help = run("help");
  expect(help.status).toBe(0);
  expect(help.stderr).toBe("");
  for (const phrase of [
    "aula-cloud init <folder> --language <en|pt-BR|es>",
    "aula-cloud deploy [--dry-run]",
    "aula-cloud dev",
    "aula-cloud help",
    ".env",
    "APP_URL",
    "MEDIA_URL",
    "OIDC_ISSUER",
    "OIDC_CLIENT_ID",
    "OIDC_CLIENT_SECRET",
    "AULA_LANGUAGE",
    "VISIBILITY",
    "UPLOAD_SECRET",
    "CLOUDFLARE_ACCOUNT_ID",
    "CLOUDFLARE_API_TOKEN",
    fileURLToPath(new URL("../OPERATING.md", import.meta.url)),
  ]) {
    expect(help.stdout).toContain(phrase);
  }
  expect(run("--help").stdout).toBe(help.stdout);
});

test("an unknown argument prints the same text as an error", () => {
  const unknown = run("nope");
  expect(unknown.status).toBe(1);
  expect(unknown.stdout).toBe("");
  expect(unknown.stderr).toBe(run("help").stdout);
});
