// The folders of the tests of `aula install`: install.test.ts reads their plan, and compare-install.ts
// installs in them.
import * as fs from "node:fs/promises";
import path from "node:path";

export const SKILLS = "node_modules/@beff/aula-method/skills";
export const SKILL_NAMES = ["aula-video", "aula-video-research"] as const;

/** Each lockfile, with its package manager and the arguments that add an exact version. */
export const LOCKFILES = [
  ["package-lock.json", "npm", "install", "--save-exact"],
  ["bun.lockb", "bun", "add", "--exact"],
  ["bun.lock", "bun", "add", "--exact"],
  ["yarn.lock", "yarn", "add", "--exact"],
  ["pnpm-lock.yaml", "pnpm", "add", "--save-exact"],
] as const;

/** Writes the skills of `@beff/aula-method` in `folder`, as an install does. */
export async function writeSkills(folder: string): Promise<void> {
  for (const skill of SKILL_NAMES) await fs.mkdir(path.join(folder, SKILLS, skill), { recursive: true });
}

/** A tsconfig.json of the person, and an old link at the path of a skill. */
export async function withOldLink(folder: string): Promise<void> {
  await writeSkills(folder);
  await fs.writeFile(path.join(folder, "tsconfig.json"), "{}\n");
  await fs.mkdir(path.join(folder, ".claude/skills"), { recursive: true });
  await fs.symlink("../../somewhere", path.join(folder, ".claude/skills/aula-video"));
}

/** A folder and a file of the person at the paths of two links. */
export async function withOwnSkills(folder: string): Promise<void> {
  await writeSkills(folder);
  await fs.mkdir(path.join(folder, ".claude/skills/aula-video"), { recursive: true });
  await fs.mkdir(path.join(folder, ".agents/skills"), { recursive: true });
  await fs.writeFile(path.join(folder, ".agents/skills/aula-video-research"), "a file of the person\n");
}
