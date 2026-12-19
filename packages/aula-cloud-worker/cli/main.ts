// `aula-cloud wrangler`, the command of @beff/aula-cloud (dist/cli.js): in the folder of an install,
// it writes .aula-cloud/wrangler.jsonc from the base config of this release and aula-cloud.jsonc
// (with `--dev`, the binding `AI` is the entrypoint `DevAI` of the Worker, narration-worker.ts),
// and points Wrangler at it with .wrangler/deploy/config.json (Wrangler's redirected config). Then
// `wrangler deploy`, `wrangler dev` and `wrangler secret put` read the generated file.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";

import { SETTINGS_FILE, wranglerConfig } from "./config.ts";

/** The generated config, from the folder of the install. */
const GENERATED = ".aula-cloud/wrangler.jsonc";

function run(args: readonly string[]): void {
  const dev = args[1] === "--dev";
  if (args[0] !== "wrangler" || args.length > 2 || (args.length === 2 && !dev)) {
    throw new Error(
      "usage: npx aula-cloud wrangler [--dev] (in the folder of the install, which has aula-cloud.jsonc; --dev: for wrangler dev, with a fake Cloudflare AI)",
    );
  }
  const install = process.cwd();
  const settings = join(install, SETTINGS_FILE);
  if (!existsSync(settings)) {
    throw new Error(
      `${SETTINGS_FILE} is not in ${install}: run the command in the folder of the install, or copy the file from node_modules/@beff/aula-cloud/example/`,
    );
  }
  const base = readFileSync(new URL("../wrangler.base.jsonc", import.meta.url), "utf8");
  const config = wranglerConfig(base, readFileSync(settings, "utf8"), dev);
  mkdirSync(join(install, ".aula-cloud"), { recursive: true });
  // Git ignores the folder: it is output.
  writeFileSync(join(install, ".aula-cloud/.gitignore"), "*\n");
  writeFileSync(
    join(install, GENERATED),
    `// Written by npx aula-cloud wrangler from ${SETTINGS_FILE}. Do not edit: change ${SETTINGS_FILE}, then run the command again.\n${config}`,
  );
  mkdirSync(join(install, ".wrangler/deploy"), { recursive: true });
  writeFileSync(
    join(install, ".wrangler/deploy/config.json"),
    `${JSON.stringify({ configPath: `../../${GENERATED}` })}\n`,
  );
  process.stdout.write(`wrote ${GENERATED}: npx wrangler deploy reads it\n`);
}

// The one top-level handler of the command: the message of an error, with no stack.
try {
  run(process.argv.slice(2));
} catch (error) {
  process.stderr.write(`aula-cloud: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
