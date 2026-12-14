// The pre-push hook of .githooks: a push with a format, lint or type error stops before it leaves
// the machine, and the hook names the check that failed; a clean push goes through. The test
// pushes from a git worktree, from a subfolder, to a bare repository. The temporary repository
// runs the real `pnpm check:static` (check-static.ts), with check scripts on the root's tools
// (oxfmt, oxlint, tsc). It has no Cargo.toml, so the Rust checks do not run.
import { spawnSync } from "node:child_process";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test } from "vitest";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));

/** A clean git environment: no user or system config (and so no hooks path of another tool). */
const ENV = {
  ...process.env,
  CI: "",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "test",
  GIT_AUTHOR_EMAIL: "test@example.invalid",
  GIT_COMMITTER_NAME: "test",
  GIT_COMMITTER_EMAIL: "test@example.invalid",
};

function run(
  cwd: string,
  command: string,
  args: readonly string[],
): { status: number | null | undefined; output: string } {
  const result = spawnSync(command, args, { cwd, env: ENV, encoding: "utf8" });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

function git(cwd: string, ...args: string[]): void {
  const result = run(cwd, "git", args);
  expect(result).toMatchObject({ status: 0 });
}

const CLEAN = "export const answer: number = 42;\n";

/** In `folder`: a bare remote, a clone with the hooks installed by `.githooks/install`, and a
 * worktree of it. */
async function setup(folder: string): Promise<{ worktree: string; subfolder: string }> {
  const remote = path.join(folder, "remote.git");
  const clone = path.join(folder, "clone");
  git(folder, "init", "--quiet", "--bare", remote);
  git(folder, "init", "--quiet", clone);
  await fs.cp(path.join(ROOT, ".githooks"), path.join(clone, ".githooks"), { recursive: true });
  await fs.writeFile(
    path.join(clone, "package.json"),
    JSON.stringify({
      private: true,
      type: "module",
      scripts: {
        prepare: "sh .githooks/install",
        "check:static": `node ${path.join(ROOT, "packages/dev-scripts/check-static.ts")}`,
        "diy:check": "true",
        knip: "true",
        "format:check": "oxfmt --check src",
        lint: "oxlint --deny-warnings src",
        typecheck: "tsc --noEmit -p .",
      },
    }),
  );
  await fs.writeFile(
    path.join(clone, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: { strict: true, noEmit: true, skipLibCheck: true, types: [] },
      include: ["src"],
    }),
  );
  await fs.writeFile(path.join(clone, ".gitignore"), "node_modules\n");
  await fs.mkdir(path.join(clone, "src"));
  await fs.writeFile(path.join(clone, "src/index.ts"), CLEAN);
  await fs.symlink(path.join(ROOT, "node_modules"), path.join(clone, "node_modules"));
  const install = run(clone, "pnpm", ["run", "--silent", "prepare"]);
  expect(install).toMatchObject({ status: 0 });
  git(clone, "add", ".");
  git(clone, "commit", "--quiet", "-m", "start");
  git(clone, "remote", "add", "origin", remote);

  const worktree = path.join(folder, "worktree");
  git(clone, "worktree", "add", "--quiet", "-b", "work", worktree);
  await fs.symlink(path.join(ROOT, "node_modules"), path.join(worktree, "node_modules"));
  return { worktree, subfolder: path.join(worktree, "src") };
}

/** Commits `source` as src/index.ts in the worktree and pushes from the subfolder. */
async function push(
  worktree: string,
  subfolder: string,
  source: string,
): Promise<{ status: number | null | undefined; output: string }> {
  await fs.writeFile(path.join(worktree, "src/index.ts"), source);
  git(worktree, "commit", "--quiet", "--allow-empty", "-am", "change");
  return run(subfolder, "git", ["push", "--quiet", "origin", "HEAD:refs/heads/work"]);
}

test(
  "the pre-push hook stops a push with a check error, names the check and its fix",
  { timeout: 60_000 },
  async () => {
    await using folder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-pre-push-"));
    const { worktree, subfolder } = await setup(folder.path);

    const format = await push(worktree, subfolder, "export const answer:number=42\n");
    expect(format.status).not.toBe(0);
    expect(format.output).toContain("  format: pnpm --silent format:check: exit 1\n    fix: pnpm format");

    const lint = await push(worktree, subfolder, "export const answer: number = 42;\ndebugger;\n");
    expect(lint.status).not.toBe(0);
    expect(lint.output).toContain("  lint: ");
    expect(lint.output).not.toContain("  format: ");

    const types = await push(worktree, subfolder, 'export const answer: number = "42";\n');
    expect(types.status).not.toBe(0);
    expect(types.output).toContain("  typecheck: ");
    expect(types.output).not.toContain("  lint: ");

    const clean = await push(worktree, subfolder, CLEAN);
    expect(clean).toMatchObject({ status: 0 });
  },
);
