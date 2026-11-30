// The text guard: the spoken text of a project against a Git revision. The revision's module
// files are extracted into a temporary folder, its entry module is loaded, and the text pass of
// each of its chapters gives the same texts that `lonim script` uses. Chapters match by heading.

import path from "node:path";

import type { Capabilities } from "@beff/diy";

import type { ChapterText, Location } from "@beff/lonim/text";
import type { FsCapability, RunnerCapability, SpawnCapability } from "./capabilities.ts";
import type { Diagnostic } from "./problems.ts";
import { Problems, error, warning, withSource } from "./problems.ts";
import { run } from "./process.ts";
import type { Workspace, Project } from "./project.ts";
import { exists, findWorkspace, relative } from "./project.ts";
import { texts } from "./texts.ts";

/** The files of a revision that its modules can need: code and package.json files. */
const MODULE = /(\.[cm]?[jt]s|(^|\/)package\.json)$/;

async function git(
  capabilities: Capabilities<SpawnCapability>,
  args: readonly string[],
  cwd: string,
): Promise<string | null> {
  const ran = await run(capabilities, "git", args, { cwd });
  return ran.code === 0 ? ran.stdout : null;
}

/** Extracts the module files of revision `sha` of the repository at `root` into `folder`, and
 * links each package folder's `node_modules` to the one of the checkout: the revision's modules
 * run with the installed packages. */
async function extract(
  capabilities: Capabilities<FsCapability | SpawnCapability>,
  root: string,
  sha: string,
  folder: string,
): Promise<void> {
  const listing = (await git(capabilities, ["ls-tree", "-r", "-z", "--name-only", sha], root)) ?? "";
  const files = listing.split("\0").filter((f) => MODULE.test(f));
  if (files.length === 0) return;
  const tar = path.join(folder, "revision.tar");
  const pathspecs = files.map((f) => `:(literal)${f}`);
  if ((await git(capabilities, ["archive", "--format=tar", "-o", tar, sha, "--", ...pathspecs], root)) === null) {
    throw new Error(`cannot extract ${sha} with git archive`);
  }
  const untar = await run(capabilities, "tar", ["-xf", tar, "-C", folder]);
  if (untar.code !== 0) throw new Error(`tar: ${untar.stderr.trim()}`);
  await capabilities.fs.rm(tar);
  for (const file of files.filter((f) => f === "package.json" || f.endsWith("/package.json"))) {
    const modules = path.join(root, path.dirname(file), "node_modules");
    if (await exists(capabilities, modules)) {
      await capabilities.fs.symlink(modules, path.join(folder, path.dirname(file), "node_modules"));
    }
  }
}

/** The text of each chapter of project `slug` on revision `reference`, or null when the
 * revision has no such project. */
async function textsAt(
  capabilities: Capabilities<FsCapability | RunnerCapability | SpawnCapability>,
  workspace: Workspace,
  slug: string,
  reference: string,
): Promise<ChapterText[] | null> {
  const top = await git(capabilities, ["rev-parse", "--show-toplevel"], workspace.root);
  if (top === null) throw new Error(`${workspace.root}: not in a Git checkout`);
  const root = await capabilities.fs.realpath(top.trim());
  const sha = (await git(capabilities, ["rev-parse", "--verify", "--quiet", `${reference}^{commit}`], root))?.trim();
  if (sha === undefined) throw new Error(`${reference}: not a Git revision`);
  const cache = path.join(workspace.root, ".cache/lonim");
  await capabilities.fs.mkdir(cache, { recursive: true });
  const folder = await capabilities.fs.realpath(await capabilities.fs.mkdtemp(path.join(cache, "guard-")));
  try {
    await extract(capabilities, root, sha, folder);
    const at = path.join(folder, path.relative(root, workspace.root));
    const there = await findWorkspace(capabilities, at).catch(() => null);
    if (there?.root !== at) throw new Error(`${reference} has no lonim workspace at the path of this one`);
    try {
      const project = (await capabilities.runner.projectsAt(there)).find((p) => p.slug === slug);
      if (project === undefined) return null;
      return await texts(capabilities, there, project);
    } catch (e) {
      if (!(e instanceof Problems)) throw e;
      const why = error("E-GUARD-REVISION", `the modules of ${reference} do not run with the installed packages`, {
        hint: "the guard runs the chapters of the revision with this checkout's lonim and kit; compare with a revision that uses the same API",
      });
      throw new Problems([why, ...e.diagnostics]);
    }
  } finally {
    await capabilities.fs.rm(folder, { recursive: true, force: true });
  }
}

const HINT = "adding animations must not change the spoken text: restore it, or narrate again if the change is meant";

const spoken = (t: ChapterText): string[] => t.paragraphs.map((p) => p.says.map((s) => s.text).join(" "));
const quote = (s: string | undefined): string => JSON.stringify(s ?? "(none)");

/** The guard findings of a project against the Git revision `reference` (`W-GUARD-TEXT-CHANGED`):
 * each chapter compares with the chapter of the revision that has the same heading, paragraph by
 * paragraph. A chapter or a project that only one side has is a finding too. */
export async function guardFindings(
  capabilities: Capabilities<FsCapability | RunnerCapability | SpawnCapability>,
  workspace: Workspace,
  project: Project,
  reference: string,
): Promise<Diagnostic[]> {
  const now = await texts(capabilities, workspace, project);
  const before = await textsAt(capabilities, workspace, project.slug, reference);
  const out: Diagnostic[] = [];
  const add = async (message: string, location: Location): Promise<void> => {
    const d = warning("W-GUARD-TEXT-CHANGED", message, { location, hint: HINT });
    out.push(await withSource(capabilities, workspace.root, d));
  };
  const projectAt = { file: relative(workspace, project.file), line: 1, col: 0 };
  if (before === null) {
    await add(`${reference} has no project ${project.slug}`, projectAt);
    return out;
  }
  const byHeading = new Map(before.map((t) => [t.heading, t]));
  for (const t of now) {
    const old = byHeading.get(t.heading);
    const chapterAt = t.place ?? projectAt;
    if (old === undefined) {
      await add(`no chapter of ${reference} has the heading ${JSON.stringify(t.heading)}`, chapterAt);
      continue;
    }
    const was = spoken(old);
    const is = spoken(t);
    const at = Array.from({ length: Math.max(was.length, is.length) }, (_, i) => i).find((i) => was[i] !== is[i]);
    if (at === undefined) continue;
    const place = (t.paragraphs[at] ?? t.paragraphs.at(-1))?.place ?? chapterAt;
    await add(
      `paragraph ${String(at + 1)} differs from ${reference}: was ${quote(was[at])}, now ${quote(is[at])}`,
      place,
    );
  }
  const headings = new Set(now.map((t) => t.heading));
  for (const t of before) {
    if (!headings.has(t.heading))
      await add(`the chapter ${JSON.stringify(t.heading)} of ${reference} is gone`, projectAt);
  }
  return out;
}
