// `aula install` of the aula program: the output, the exit code and what is in the folder, for each kind of
// folder. The package managers are shell scripts, so nothing uses the network.
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import * as fs from "node:fs/promises";
import path from "node:path";

import { expect, test } from "vitest";

import { AULA } from "../program.ts";
import { ROOT, temporary, writeFiles } from "./run.ts";

const { version }: { version: string } = JSON.parse(
  await fs.readFile(new URL("../../package.json", import.meta.url), "utf8"),
);
const SKILLS = "node_modules/@beff/aula-method/skills";
const SKILL_NAMES = ["aula-video", "aula-video-research"] as const;

/** Each lockfile, with its package manager. */
const LOCKFILES = [
  ["package-lock.json", "npm"],
  ["bun.lockb", "bun"],
  ["bun.lock", "bun"],
  ["yarn.lock", "yarn"],
  ["pnpm-lock.yaml", "pnpm"],
] as const;

/** Writes the skills of `@beff/aula-method` in `folder`, as an install does. */
async function writeSkills(folder: string): Promise<void> {
  for (const skill of SKILL_NAMES) await fs.mkdir(path.join(folder, SKILLS, skill), { recursive: true });
}

/** The files of the person that install writes in a new folder, and an old link at the path of a skill. */
async function withOldLink(folder: string): Promise<void> {
  await writeSkills(folder);
  await writeFiles(folder, { "package.json": "{}\n", ".gitignore": "out/\n", "tsconfig.json": "{}\n" });
  await fs.mkdir(path.join(folder, ".claude/skills"), { recursive: true });
  await fs.symlink("../../somewhere", path.join(folder, ".claude/skills/aula-video"));
}

/** A folder and a file of the person at the paths of two links. */
async function withOwnSkills(folder: string): Promise<void> {
  await writeSkills(folder);
  await fs.mkdir(path.join(folder, ".claude/skills/aula-video"), { recursive: true });
  await fs.mkdir(path.join(folder, ".agents/skills"), { recursive: true });
  await fs.writeFile(path.join(folder, ".agents/skills/aula-video-research"), "a file of the person\n");
}

/** A package manager that writes its call on its two outputs and installs the skills. */
const INSTALLS = `#!/bin/sh
echo "$0 $* in $(pwd)"
echo "a warning of $0" >&2
/bin/mkdir -p ${SKILL_NAMES.map((name) => `${SKILLS}/${name}`).join(" ")}
`;

interface Case {
  name: string;
  /** Makes the folder of the install. */
  make: (folder: string) => Promise<unknown>;
  /** The script of the package manager, in place of `INSTALLS`. */
  script?: string | null | undefined;
  /** True: no package manager is on the PATH. */
  none?: boolean | null | undefined;
  mode?: number | null | undefined;
  args?: readonly string[] | null | undefined;
  /** The exit code of the install, and of the dry run. */
  code: number;
  dryCode?: number | null | undefined;
}

const file =
  (name: string, text: string) =>
  async (folder: string): Promise<void> => {
    await fs.mkdir(path.dirname(path.join(folder, name)), { recursive: true });
    await fs.writeFile(path.join(folder, name), text);
  };
/** Makes the folder `name`, which nobody can write in. */
const closed =
  (name: string) =>
  async (folder: string): Promise<void> => {
    await writeSkills(folder);
    await fs.mkdir(path.join(folder, name), { recursive: true });
    await fs.chmod(path.join(folder, name), 0o555);
  };
const nothing = async (): Promise<void> => {};

const CASES: readonly Case[] = [
  { name: "a new folder", make: nothing, code: 0 },
  ...LOCKFILES.map(([lockfile]) => ({ name: `a folder with ${lockfile}`, make: file(lockfile, ""), code: 0 })),
  {
    name: "a folder of a repository, by its path",
    make: async (folder) => {
      await file("pnpm-lock.yaml", "")(folder);
      await fs.mkdir(path.join(folder, "videos"));
    },
    args: ["--repository", "videos"],
    code: 0,
  },
  {
    name: "a repository of another aula version, with an aula.json that does not parse",
    make: async (folder) => {
      await file("node_modules/@beff/aula/package.json", '{"version":"0.1.0"}')(folder);
      await file("aula.json", "{")(folder);
    },
    code: 0,
  },
  { name: "an old link", make: withOldLink, code: 0 },
  { name: "skills of the person", make: withOwnSkills, code: 1, dryCode: 1 },
  {
    name: "a package manager that fails",
    make: writeSkills,
    script: `${INSTALLS}exit 3\n`,
    code: 1,
  },
  {
    name: "a package manager that a signal stops",
    make: nothing,
    script: "#!/bin/sh\nkill -9 $$\n",
    code: 1,
  },
  { name: "no package manager", make: nothing, none: true, code: 1 },
  { name: "a package manager that does not run", make: nothing, mode: 0o644, code: 1 },
  { name: "a folder that is not there", make: nothing, args: ["--repository", "none"], code: 0 },
  { name: "a file in place of the skills", make: file(SKILLS, ""), code: 1 },
  {
    name: "files in place of the folders of the links",
    make: async (folder) => {
      await writeSkills(folder);
      await file(".claude", "")(folder);
      await file(".agents/skills", "")(folder);
    },
    code: 1,
  },
  { name: "folders of links that are closed", make: closed(".claude/skills"), code: 1 },
  { name: "a closed folder above the links", make: closed(".agents"), code: 1 },
  {
    name: "an old link in a closed folder",
    make: async (folder) => {
      await withOldLink(folder);
      await closed(".claude/skills")(folder);
    },
    code: 1,
  },
  { name: "a closed folder", make: closed("."), code: 1 },
];

/** What is under `folder`: the text of each file, the target of each link, and the folders. */
async function treeOf(folder: string): Promise<Record<string, string>> {
  const found: Record<string, string> = {};
  for (const entry of await fs.readdir(folder, { recursive: true, withFileTypes: true })) {
    const at = path.join(entry.parentPath, entry.name);
    const name = path.relative(folder, at);
    if (entry.isSymbolicLink()) found[name] = `link to ${await fs.readlink(at)}`;
    else found[name] = entry.isDirectory() ? "a folder" : await fs.readFile(at, "utf8");
  }
  return found;
}

/** Opens each folder of `folder`, so that it can be removed. */
async function open(folder: string): Promise<void> {
  await fs.chmod(folder, 0o755);
  for (const entry of await fs.readdir(folder, { withFileTypes: true })) {
    if (entry.isDirectory()) await open(path.join(folder, entry.name));
  }
}

/** A folder for an install, and a folder of PATH with each package manager as `script`. */
async function installIn({ make, script, none, mode }: Omit<Case, "name" | "code">) {
  const temp = await temporary();
  const [folder, bin] = [temp.at("repository"), temp.at("bin")];
  await fs.mkdir(folder);
  await fs.mkdir(bin);
  await make(folder);
  if (none !== true) {
    for (const manager of new Set(LOCKFILES.map(([, name]) => name)))
      await fs.writeFile(path.join(bin, manager), script ?? INSTALLS, { mode: mode ?? 0o755 });
  }
  return {
    folder,
    env: { ...process.env, PATH: bin },
    /** `text` with no path and no version of this run. */
    plain: (text: string): string =>
      text.replaceAll(bin, "<bin>").replaceAll(folder, "<folder>").replaceAll(version, "<version>"),
    [Symbol.asyncDispose]: async () => {
      await open(folder);
      await temp[Symbol.asyncDispose]();
    },
  };
}

test.each(CASES)("install in $name", { tags: ["program"], timeout: 30_000 }, async (one) => {
  await using made = await installIn(one);
  const { folder, env, plain } = made;
  const run = (...more: string[]) => {
    const args = ["install", ...(one.args ?? []), ...more];
    const { status, stdout, stderr } = spawnSync(AULA, args, { cwd: folder, encoding: "utf8", env });
    return { status, stdout: plain(stdout), stderr: plain(stderr) };
  };
  const before = await treeOf(folder);
  const dry = run("--dry-run");
  expect(dry.status).toBe(one.dryCode ?? 0);
  expect(await treeOf(folder)).toEqual(before);
  const done = run();
  expect(done.status).toBe(one.code);
  expect({ dry, done, files: await treeOf(folder) }).toMatchSnapshot();
});

/** A video with a lazy thumbnail and a lazy chapter, as in the reference of `@beff/aula-method`. */
const VIDEO = {
  "a-circle/index.ts": `import { AulaVideo, say } from "@beff/aula";
export default AulaVideo({
  id: "a-circle",
  title: say\`A circle\`,
  music: false,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [() => import("./the-circle.ts")],
});
`,
  "a-circle/thumbnail.ts": `import { AulaThumbnail, m } from "@beff/aula";
export default AulaThumbnail((theme) => m.Circle({ radius: 2, color: theme.picture.accent }));
`,
  "a-circle/the-circle.ts": `import { AulaChapter, m, paragraph, say, show } from "@beff/aula";
export default AulaChapter({
  id: "the-circle",
  heading: say\`The circle\`,
  metaphor: "a circle",
  camera: "off",
  timeline: () => [
    paragraph(),
    say\`A circle appears.\`,
    show\`a circle\`\`25%\`((s) => {
      s.play(m.FadeIn(m.Circle()));
    }),
  ],
});
`,
};

test("a video in a new folder has no type error", { tags: ["program"], timeout: 60_000 }, async () => {
  await using made = await installIn({ make: nothing });
  const { folder, env } = made;
  expect(spawnSync(AULA, ["install"], { cwd: folder, env }).status).toBe(0);
  await writeFiles(folder, VIDEO);
  // The packages of this checkout, in place of those of npm.
  await fs.mkdir(path.join(folder, "node_modules/@types"));
  await fs.symlink(path.join(ROOT, "packages/aula"), path.join(folder, "node_modules/@beff/aula"));
  await fs.symlink(path.join(ROOT, "node_modules/@types/node"), path.join(folder, "node_modules/@types/node"));
  // The sources of @beff/aula import the types of MathJax, which have errors. The npm package does not.
  const tsc = [path.join(ROOT, "node_modules/typescript/bin/tsc"), "--noEmit", "--skipLibCheck"];
  const { status, stdout } = spawnSync(process.execPath, tsc, { cwd: folder, encoding: "utf8" });
  expect({ status, stdout }).toEqual({ status: 0, stdout: "" });
});

test.each(["SIGINT", "SIGTERM"] as const)(
  "%s of the terminal stops install and its package manager",
  { tags: ["program"], timeout: 60_000 },
  async (signal) => {
    await using made = await installIn({ make: nothing, script: "#!/bin/sh\necho started\nexec /bin/sleep 60\n" });
    const { folder, env } = made;
    const child = spawn(AULA, ["install"], { cwd: folder, detached: true, env, stdio: ["ignore", "pipe", "ignore"] });
    // The output closes when the last process that has it ends: the package manager too.
    const ends = once(child, "close", { signal: AbortSignal.timeout(30_000) });
    await once(child.stdout, "data");
    if (child.pid == null) throw new Error("the program did not start");
    process.kill(-child.pid, signal);
    expect(await ends).toEqual([null, signal]);
  },
);
