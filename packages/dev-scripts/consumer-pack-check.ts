// Packs @beff/aula and @beff/aula-cli, installs them in a temp project, and checks:
// - Vitest can `await checkChapter` from `@beff/aula/check` with no setup file
// - `import("@beff/aula/run")` fails with ERR_PACKAGE_PATH_NOT_EXPORTED
// - the packed @beff/aula has no `@beff/aula-core` in package.json, JS or .d.ts
// - `npx aula check` passes with an older @beff/aula package.json version in the project
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const temp = mkdtempSync(join(tmpdir(), "aula-consumer-"));

function run(cmd: string, args: string[], cwd: string): void {
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8", env: process.env });
  if (r.status !== 0) {
    process.stderr.write(r.stdout + r.stderr);
    throw new Error(`${cmd} ${args.join(" ")} failed`);
  }
}

try {
  const aulaTgz = process.env.AULA_TGZ ?? join(temp, "aula.tgz");
  const cliTgz = process.env.CLI_TGZ ?? join(temp, "aula-cli.tgz");
  if (process.env.AULA_TGZ === undefined || process.env.CLI_TGZ === undefined) {
    run("pnpm", ["--filter", "@beff/aula", "build"], ROOT);
    run("pnpm", ["--filter", "aula-cli-src", "build"], ROOT);
    run("pnpm", ["pack", "--out", aulaTgz], join(ROOT, "packages/aula"));
    run("pnpm", ["pack", "--out", cliTgz], join(ROOT, "packages/aula-cli"));
  }

  // Packed package must not mention the private core.
  const list = execFileSync("tar", ["-tzf", aulaTgz], { encoding: "utf8" });
  const names = list.split("\n").filter(Boolean);
  for (const name of names) {
    if (!name.startsWith("package/")) continue;
    if (name.endsWith("/")) continue;
    if (!/\.(js|d\.ts|json|map)$/.test(name) && name !== "package/package.json") continue;
    const body = execFileSync("tar", ["-xOzf", aulaTgz, name], { encoding: "utf8" });
    if (body.includes("@beff/aula-core")) {
      throw new Error(`${name} still names @beff/aula-core`);
    }
  }
  const manifest = execFileSync("tar", ["-xOzf", aulaTgz, "package/package.json"], { encoding: "utf8" });
  if (manifest.includes("@beff/aula-core")) throw new Error("packed package.json names @beff/aula-core");
  if (manifest.includes('"./run"')) throw new Error("packed package.json still exports ./run");

  const install = join(temp, "app");
  mkdirSync(install);
  writeFileSync(
    join(install, "package.json"),
    JSON.stringify({ private: true, type: "module", scripts: { test: "vitest run" } }, null, 2) + "\n",
  );
  // Minimal chapter for checkChapter and aula check.
  writeFileSync(
    join(install, "chapter.ts"),
    `import { defineChapter, paragraph, say, show, m } from "@beff/aula";
export default defineChapter({
  heading: "One",
  metaphor: "a test",
  rows: () => [
    paragraph\`a square.\`({ sources: [] }),
    say\`A square appears.\`,
    show\`a square\`\`25%\`((s) => { s.play(m.FadeIn(m.Square({ sideLength: 2 }))); }),
  ],
});
`,
  );
  writeFileSync(
    join(install, "index.ts"),
    `import { defineProject } from "@beff/aula";
import chapter from "./chapter.ts";
export default defineProject({ title: "Consumer", chapters: [chapter] });
`,
  );
  writeFileSync(
    join(install, "check.test.ts"),
    `import { expect, test } from "vitest";
import project from "./index.ts";
import { checkChapter } from "@beff/aula/check";

test("checkChapter loads the engine itself", async () => {
  const result = await checkChapter(project, 1);
  expect(result.ok).toBe(true);
});

test("@beff/aula/run is not exported", async () => {
  await expect(import("@beff/aula/run")).rejects.toMatchObject({ code: "ERR_PACKAGE_PATH_NOT_EXPORTED" });
});
`,
  );
  writeFileSync(
    join(install, "vitest.config.ts"),
    `import { defineConfig } from "vitest/config";
export default defineConfig({ test: { include: ["*.test.ts"] } });
`,
  );

  run("npm", ["install", aulaTgz, cliTgz, "vitest@5.1.2"], install);
  run("npx", ["vitest", "run"], install);

  // Older @beff/aula version string in the project must not block the CLI.
  const installedRaw: unknown = JSON.parse(
    readFileSync(join(install, "node_modules/@beff/aula/package.json"), "utf8"),
  );
  if (typeof installedRaw !== "object" || installedRaw === null) throw new Error("installed @beff/aula package.json missing");
  writeFileSync(
    join(install, "node_modules/@beff/aula/package.json"),
    JSON.stringify({ ...installedRaw, version: "0.0.0-old" }, null, 2) + "\n",
  );
  run("npx", ["aula", "check", "."], install);

  console.log("consumer pack check ok");
} finally {
  rmSync(temp, { recursive: true, force: true });
}
