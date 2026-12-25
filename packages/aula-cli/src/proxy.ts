#!/usr/bin/env node
// The `aula` command of the npm package. aula is a native program: npm installs the package of this system
// next to this one, and this file becomes the program in it, with the same arguments.
//
// scripts/bundle.ts writes it to dist/proxy.js. It imports only Node.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

/** What this file reads of the package.json that `bundle.ts` writes. */
interface Published {
  /** The packages with the program: one for each system. */
  readonly optionalDependencies: Readonly<Record<string, string>>;
}

const { optionalDependencies }: Published = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
);

/** Stops with `text`. */
function stop(text: string): never {
  console.error(text);
  process.exit(1);
}

const name = `@beff/aula-cli-${process.platform}-${process.arch}`;
if (!Object.hasOwn(optionalDependencies, name)) {
  stop(
    process.platform === "win32"
      ? "aula has no program for Windows: use aula in WSL."
      : "aula has no program for this computer: it runs on Linux (x64 and arm64) and on a Mac with Apple silicon.",
  );
}

/** The path of the program. */
function installed(): string {
  try {
    return createRequire(import.meta.url).resolve(`${name}/aula`);
  } catch {
    return stop(`The program of aula is not installed: there is no package ${name}.
It is an optional package of @beff/aula-cli. Run \`npm install --include=optional\`, then run your command again.`);
  }
}

const program = installed();
if (process.execve == null) stop("aula needs Node 22.15, or 24 or later");
// The program takes the place of this process: its stdio, its signals and its exit code are those of the command.
process.execve(program, [program, ...process.argv.slice(2)]);
