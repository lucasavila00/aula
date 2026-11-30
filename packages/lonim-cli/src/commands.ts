// The commands. Each resolves `true` when clean, `false` when it found problems (it printed
// them), and throws (Problems or Error) with the reason when it could not run.
//
// All commands read the project folder and write only its output folder `<output>/<slug>/`.

import path from "node:path";

import type { Capabilities } from "@beff/diy";

import type {
  ClockCapability,
  EngineCapability,
  EnvCapability,
  FsCapability,
  LocksCapability,
  LogCapability,
  NativeCapability,
  RunnerCapability,
  SpawnCapability,
} from "./capabilities.ts";
import type { SectionText } from "@beff/lonim/text";
import { guardFindings } from "./guard.ts";
import { assemble } from "./media.ts";
import { narrate as narrateScript } from "./narrate.ts";
import type { Narration } from "./narration.ts";
import { LOTTIE_FPS, cueWindow, readNarration, sectionAt, sectionSeconds, sectionStart } from "./narration.ts";
import type { DiagnosticsDocument } from "./parsers.ts";
import { Parsers } from "./parsers.ts";
import type { Diagnostic } from "./problems.ts";
import { Problems, diagnosticJson, diagnosticsOf, error, isError, warning, withSources } from "./problems.ts";
import { run } from "./process.ts";
import { Progress, clock } from "./progress.ts";
import type { Workspace, Project } from "./project.ts";
import { exists, sectionIndex, writeReadings } from "./project.ts";
import { grab, motion, parallel, pngs, stillTimes, tile } from "./stills.ts";
import {
  narrationOrEstimate,
  placeText,
  scriptView,
  sectionMarkdown,
  sectionText,
  storyboardView,
  texts,
  todos,
  writeScript,
} from "./texts.ts";

/** Frames per second of the final video. */
export const FINAL_FPS = 15;
/** Frames per second of drafts (`render --draft`, `section` without `--final`). */
export const DRAFT_FPS = 5;

const seconds = (capabilities: Capabilities<ClockCapability>): number => capabilities.clock.now() / 1000;

/** The text of thrown problems: each diagnostic rendered, as the Rust tools printed them. */
export function problemsText(capabilities: Capabilities<EngineCapability>, e: unknown): string {
  return diagnosticsOf(e)
    .map((d) => capabilities.engine.renderDiagnostic(d))
    .join("\n")
    .trimEnd();
}

// A reason for `build`'s stop line: the message of a plain error, the rendered problems.
function reason(capabilities: Capabilities<EngineCapability>, e: unknown): string {
  if (e instanceof Problems) return problemsText(capabilities, e);
  return e instanceof Error ? e.message : String(e);
}

/** Prints diagnostics rendered, one after the other. */
function printDiagnostics(
  capabilities: Capabilities<EngineCapability | LogCapability>,
  diagnostics: readonly Diagnostic[],
): void {
  for (const d of diagnostics) capabilities.log.out(capabilities.engine.renderDiagnostic(d));
}

/** The `--json` document of diagnostics (without the extra fields of a command). */
function document(command: string, project: string | null, diagnostics: readonly Diagnostic[]): DiagnosticsDocument {
  const errors = diagnostics.filter(isError).length;
  return {
    command,
    project,
    diagnostics: diagnostics.map(diagnosticJson),
    summary: { errors, warnings: diagnostics.length - errors },
  };
}

/** A JSON document with sorted keys, on one line. */
const sorted = { objectKeyOrder: "sorted" } as const;

/** The narration of a project, with the section names. */
interface Narrated {
  directory: string;
  narration: Narration;
  names: string[];
}

async function narrated(capabilities: Capabilities<FsCapability>, project: Project): Promise<Narrated> {
  const file = path.join(project.output, "narration.meta.json");
  if (!(await exists(capabilities, file))) {
    throw new Error(`No narration in ${project.output}; run \`lonim narrate ${project.slug}\``);
  }
  const narration = await readNarration(capabilities, file);
  if (project.names.length !== narration.sections.length) {
    throw new Error(`${String(project.names.length)} scenes for ${String(narration.sections.length)} sections`);
  }
  return { directory: project.output, narration, names: project.names };
}

/** A section line, then its diagnostics. */
function printSection(
  capabilities: Capabilities<EngineCapability | LogCapability>,
  head: string,
  findings: readonly Diagnostic[],
): void {
  capabilities.log.out(head);
  printDiagnostics(capabilities, findings);
}

/** What a section lint or render reports. */
interface Report {
  findings: Diagnostic[];
  /** With cues, the section time where the video starts. */
  windowStart: number | null;
  timing: { total: number; raster: number; encode: number };
}

/** Lints or renders one section: builds its Lottie file with every check and, with a `video`,
 * renders it (the Lottie file next to it, `<name>.json`). Throws the problems that stopped it.
 * The caller holds the heavy lock around renders. */
async function buildSection(
  capabilities: Capabilities<ClockCapability | FsCapability | NativeCapability | RunnerCapability>,
  workspace: Workspace,
  project: Project,
  index: number,
  narration: Narration,
  options: { fps: number; video?: string; cues?: string; text?: SectionText | null } = { fps: FINAL_FPS },
): Promise<Report> {
  const started = seconds(capabilities);
  const text = index > 0 ? (options.text ?? (await sectionText(capabilities, workspace, project, index))) : null;
  const video = options.video;
  const lottiePath = video === undefined ? null : video.replace(/\.mp4$/, ".json");
  if (video !== undefined) await capabilities.fs.mkdir(path.dirname(video), { recursive: true });
  // The Lottie file is always at the Lottie rate; `options.fps` is the video's.
  const built = await capabilities.runner.buildSection(project, index, narration.json, {
    fps: LOTTIE_FPS,
    lint: false,
    cues: null,
    text,
    lottiePath,
  });
  const findings = await withSources(capabilities, workspace.root, built.diagnostics);
  if (!built.ok) throw new Problems(findings);
  const report: Report = { findings, windowStart: null, timing: { total: 0, raster: 0, encode: 0 } };
  if (video !== undefined && lottiePath !== null) {
    let range: [number, number] = [0, built.frames];
    if (options.cues !== undefined) {
      try {
        range = cueWindow(narration, index, options.cues, built.frames);
      } catch (e) {
        throw new Problems([error("E-CLI-CUES", e instanceof Error ? e.message : String(e))]);
      }
      report.windowStart = range[0] / LOTTIE_FPS;
    }
    try {
      const out = await capabilities.native.renderVideo(lottiePath, video, options.fps, range);
      report.timing.raster = out.raster;
      report.timing.encode = out.encode;
    } catch (e) {
      throw new Problems([error("E-RENDER", e instanceof Error ? e.message : String(e))]);
    }
  }
  report.timing.total = seconds(capabilities) - started;
  return report;
}

/** Runs `f` holding the host's heavy lock. */
async function withHeavy<T>(capabilities: Capabilities<LocksCapability>, f: () => Promise<T>): Promise<T> {
  const release = await capabilities.locks.heavy({});
  try {
    return await f();
  } finally {
    await release();
  }
}

/** Runs `f` holding the lock of project `slug` (a second one fails at once). */
async function withProjectLock<T>(
  capabilities: Capabilities<LocksCapability>,
  slug: string,
  f: () => Promise<T>,
): Promise<T> {
  const release = await capabilities.locks.project(slug);
  try {
    return await f();
  } finally {
    await release();
  }
}

/** Narrates holding the heavy lock (the caller holds the project lock). */
async function speak(
  capabilities: Capabilities<
    EngineCapability | EnvCapability | FsCapability | LocksCapability | RunnerCapability | SpawnCapability
  >,
  workspace: Workspace,
  project: Project,
): Promise<void> {
  const file = await writeScript(capabilities, workspace, project);
  const readings = await writeReadings(capabilities, project);
  await withHeavy(capabilities, () => narrateScript(capabilities, file, project.output, readings));
}

/** `lonim narrate`: narrates the joined script into the output folder. */
export async function narrate(
  capabilities: Capabilities<
    EngineCapability | EnvCapability | FsCapability | LocksCapability | RunnerCapability | SpawnCapability
  >,
  workspace: Workspace,
  project: Project,
): Promise<boolean> {
  await withProjectLock(capabilities, project.slug, () => speak(capabilities, workspace, project));
  return true;
}

/** The findings of `check`: the scene errors of the text pass, or the GUIDE.md rules on its
 * text (`W-CHECK-*`), with the open todos and the narration length line. */
async function checkFindings(
  capabilities: Capabilities<EngineCapability | FsCapability | RunnerCapability>,
  workspace: Workspace,
  project: Project,
): Promise<{ findings: Diagnostic[]; open: number; length: string }> {
  let all: SectionText[];
  try {
    all = await texts(capabilities, workspace, project);
  } catch (e) {
    if (e instanceof Problems) return { findings: e.diagnostics, open: 0, length: "" };
    throw e;
  }
  const narration = await narrationOrEstimate(capabilities, workspace, project);
  const estimate = narration.estimated ? " (estimated from the script; not narrated yet)" : "";
  const length = `${capabilities.engine.narrationLength(narration.durationSeconds)}${estimate}`;
  const findings = await withSources(capabilities, workspace.root, capabilities.engine.check(all, narration.json));
  const open = all.reduce((sum, t) => sum + todos(t).length, 0);
  return { findings, open, length };
}

/** `lonim check`: the script and storyboard rules of GUIDE.md on the scenes' text. */
export async function check(
  capabilities: Capabilities<EngineCapability | FsCapability | LogCapability | RunnerCapability>,
  workspace: Workspace,
  project: Project,
  json: boolean,
): Promise<boolean> {
  const { findings, open, length } = await checkFindings(capabilities, workspace, project);
  if (json) {
    const doc = { ...document("check", project.slug, findings), todos: open, narration: length };
    capabilities.log.out(JSON.stringify(Parsers.CheckDocument.parse(doc, sorted)));
    return findings.length === 0;
  }
  if (length) capabilities.log.out(length);
  printDiagnostics(capabilities, findings);
  const verdict = findings.length === 0 ? "OK" : `${String(findings.length)} problems`;
  capabilities.log.out(`check ${project.slug}: ${verdict} (${String(open)} moves still todo)`);
  return findings.length === 0;
}

/** `lonim script`: the narration script with sources and the scene line of each heading
 * and paragraph. */
export async function script(
  capabilities: Capabilities<EngineCapability | FsCapability | LogCapability | RunnerCapability>,
  workspace: Workspace,
  project: Project,
): Promise<boolean> {
  capabilities.log.write(await scriptView(capabilities, workspace, project));
  return true;
}

/** `lonim storyboard`: the storyboard header and every section's notes with lines. */
export async function storyboard(
  capabilities: Capabilities<EngineCapability | FsCapability | LogCapability | RunnerCapability>,
  workspace: Workspace,
  project: Project,
): Promise<boolean> {
  capabilities.log.write(await storyboardView(capabilities, workspace, project));
  return true;
}

/** `lonim timeline`: each say and move of one section with its line and second. */
export async function timeline(
  capabilities: Capabilities<EngineCapability | FsCapability | LogCapability | RunnerCapability>,
  workspace: Workspace,
  project: Project,
  name: string,
): Promise<boolean> {
  const index = sectionIndex(project.names, name);
  if (index === 0) throw new Error("section 0 is the title card: it has no timeline");
  const text = await sectionText(capabilities, workspace, project, index);
  const narration = await narrationOrEstimate(capabilities, workspace, project);
  if (narration.estimated) capabilities.log.out("(estimated from the script; not narrated yet)");
  for (const line of capabilities.engine.timeline(narration.json, index, text)) capabilities.log.out(line);
  return true;
}

/** `lonim guard`: the spoken text of each section against `reference`. */
export async function guard(
  capabilities: Capabilities<EngineCapability | FsCapability | LogCapability | SpawnCapability>,
  workspace: Workspace,
  project: Project,
  reference: string,
): Promise<boolean> {
  const findings = await guardFindings(capabilities, workspace, project, reference);
  printDiagnostics(capabilities, findings);
  const same = findings.length === 0;
  capabilities.log.out(`guard ${project.slug}: ${same ? "the text is unchanged" : "the text changed"}`);
  return same;
}

/** The lint findings of sections `targets` of a narrated project, in parallel, in section order;
 * a failed section has its errors. */
function lintFindings(
  capabilities: Capabilities<ClockCapability | FsCapability | NativeCapability | RunnerCapability>,
  workspace: Workspace,
  project: Project,
  n: Narrated,
  targets: readonly number[],
): Promise<[number, Diagnostic[]][]> {
  return Promise.all(
    targets.map(async (index): Promise<[number, Diagnostic[]]> => {
      try {
        return [index, (await buildSection(capabilities, workspace, project, index, n.narration)).findings];
      } catch (e) {
        return [index, diagnosticsOf(e)];
      }
    }),
  );
}

const indexes = (names: readonly string[], only: readonly string[]): number[] =>
  names.flatMap((name, i) => (only.length === 0 || only.includes(name) ? [i] : []));

/** `lonim lint`: runs every section's scene with all engine checks and no frames. */
export async function lint(
  capabilities: Capabilities<
    ClockCapability | EngineCapability | FsCapability | LogCapability | NativeCapability | RunnerCapability
  >,
  workspace: Workspace,
  project: Project,
  only: readonly string[],
  json: boolean,
): Promise<boolean> {
  const n = await narrated(capabilities, project);
  const results = await lintFindings(capabilities, workspace, project, n, indexes(n.names, only));
  const clean = results.every(([, f]) => f.length === 0);
  if (json) {
    const doc = document(
      "lint",
      project.slug,
      results.flatMap(([, f]) => f),
    );
    capabilities.log.out(JSON.stringify(Parsers.DiagnosticsDocument.parse(doc, sorted)));
    return clean;
  }
  for (const [index, findings] of results) {
    printSection(capabilities, `${n.names[index] ?? ""}: ${findings.some(isError) ? "FAILED" : "ok"}`, findings);
  }
  capabilities.log.out(clean ? "lint: clean" : "lint: fix the problems above");
  return clean;
}

/** `lonim validate`: every check that does not render, on every project of the workspace. */
export async function validate(
  capabilities: Capabilities<
    | ClockCapability
    | EngineCapability
    | FsCapability
    | LogCapability
    | NativeCapability
    | RunnerCapability
    | SpawnCapability
  >,
  workspace: Workspace,
  json: boolean,
): Promise<boolean> {
  const projects = await capabilities.runner.projects();
  const main =
    (await run(capabilities, "git", ["rev-parse", "--verify", "--quiet", "origin/main"], { cwd: workspace.root }))
      .code === 0;
  const all: Diagnostic[] = [];
  const rows: { project: string; errors: number; warnings: number; todos: number }[] = [];
  for (const project of projects) {
    const { findings, open } = await checkFindings(capabilities, workspace, project);
    // Lint needs a narration of this text.
    const lintable =
      !findings.some((d) => isError(d) || d.code === "W-CHECK-NARRATION-STALE") &&
      (await exists(capabilities, path.join(project.output, "narration.meta.json")));
    if (lintable) {
      try {
        const n = await narrated(capabilities, project);
        const results = await lintFindings(capabilities, workspace, project, n, indexes(n.names, []));
        findings.push(...results.flatMap(([, f]) => f));
      } catch (e) {
        const why = e instanceof Error ? e.message : String(e);
        findings.push(
          warning("W-CHECK-NARRATION-STALE", `lint skipped: ${why}`, {
            hint: "run `lonim narrate <project>` again",
          }),
        );
      }
    }
    if (main) findings.push(...(await guardFindings(capabilities, workspace, project, "origin/main")));
    const errors = findings.filter(isError).length;
    rows.push({ project: project.slug, errors, warnings: findings.length - errors, todos: open });
    if (!json) {
      printDiagnostics(capabilities, findings);
      capabilities.log.out(
        `${project.slug}: ${String(errors)} errors, ${String(findings.length - errors)} warnings, ${String(open)} open todos`,
      );
    }
    all.push(...findings);
  }
  const errors = all.filter(isError).length;
  if (json) {
    const doc = { ...document("validate", null, all), projects: rows };
    capabilities.log.out(JSON.stringify(Parsers.ValidateDocument.parse(doc, sorted)));
  } else {
    capabilities.log.out(
      `validate: ${String(projects.length)} projects, ${String(errors)} errors, ${String(all.length - errors)} warnings`,
    );
  }
  return errors === 0;
}

/** The video of a section in a renders folder. */
const sectionVideo = (folder: string, name: string): string => path.join(folder, `${name}.mp4`);

/** Renders sections `targets` in parallel into `folder`, holding the heavy lock; `done` runs
 * as each one finishes, with its report or the error that stopped it. Resolves with the
 * seconds the renders took. */
async function renderSections(
  capabilities: Capabilities<
    ClockCapability | EnvCapability | FsCapability | LocksCapability | NativeCapability | RunnerCapability
  >,
  workspace: Workspace,
  project: Project,
  n: Narrated,
  targets: readonly number[],
  options: { fps: number; folder: string },
  done: (index: number, result: { report: Report } | { error: unknown }) => void,
): Promise<number> {
  await capabilities.native.ensure();
  return withHeavy(capabilities, async () => {
    const started = seconds(capabilities);
    await parallel(
      targets,
      capabilities.env.parallelism,
      async (index): Promise<{ report: Report } | { error: unknown }> => {
        const video = sectionVideo(options.folder, n.names[index] ?? "");
        try {
          return {
            report: await buildSection(capabilities, workspace, project, index, n.narration, {
              fps: options.fps,
              video,
            }),
          };
        } catch (e) {
          return { error: e };
        }
      },
      done,
    );
    return seconds(capabilities) - started;
  });
}

/** `lonim render`: renders the sections in parallel (all, or `only`), holding the heavy
 * lock, then assembles the video with its audio and subtitles and checks sync. Returns the
 * final video. */
async function render(
  capabilities: Capabilities<
    | ClockCapability
    | EngineCapability
    | EnvCapability
    | FsCapability
    | LocksCapability
    | LogCapability
    | NativeCapability
    | RunnerCapability
    | SpawnCapability
  >,
  workspace: Workspace,
  project: Project,
  frames: boolean,
  only: readonly string[],
  draft: boolean,
): Promise<string> {
  const fps = draft ? DRAFT_FPS : FINAL_FPS;
  const n = await narrated(capabilities, project);
  const folder = path.join(n.directory, `sections-${String(fps)}fps`);
  const targets = indexes(n.names, only);
  const progress = new Progress(
    targets.reduce((sum, i) => sum + sectionSeconds(n.narration, i), 0),
    seconds(capabilities),
  );
  let failed = false;
  let warnings = 0;
  await renderSections(capabilities, workspace, project, n, targets, { fps, folder }, (index, result) => {
    const audio = sectionSeconds(n.narration, index);
    progress.advance(audio);
    const name = n.names[index] ?? "";
    if ("report" in result) {
      const line = progress.line(seconds(capabilities), `${name}: rendered (${audio.toFixed(0)} s of audio)`);
      printSection(capabilities, line, result.report.findings);
      warnings += result.report.findings.length;
    } else {
      capabilities.log.out(progress.line(seconds(capabilities), `${name}: FAILED`));
      capabilities.log.out(problemsText(capabilities, result.error));
      failed = true;
    }
  });
  if (failed) throw new Error("a section failed (see above)");
  const videos = n.names.map((name) => sectionVideo(folder, name));
  const present = await Promise.all(videos.map((v) => exists(capabilities, v)));
  const missing = n.names.filter((_, i) => present[i] !== true);
  if (missing.length) throw new Error(`Not rendered yet: [${missing.map((m) => JSON.stringify(m)).join(", ")}]`);
  const suffix = draft ? "-draft" : "";
  const final = await assemble(capabilities, n.directory, n.narration, videos, fps, suffix);
  capabilities.log.out(`Saved ${final}`);
  if (frames)
    await saveStills(capabilities, workspace, project, n, path.join(n.directory, `video-silent${suffix}.mp4`));
  if (warnings > 0) throw new Error(`${String(warnings)} engine warnings: fix them before review`);
  return final;
}

/** `lonim render`: `render` holding the project lock. */
export async function renderCommand(
  capabilities: Capabilities<
    | ClockCapability
    | EngineCapability
    | EnvCapability
    | FsCapability
    | LocksCapability
    | LogCapability
    | NativeCapability
    | RunnerCapability
    | SpawnCapability
  >,
  workspace: Workspace,
  project: Project,
  frames: boolean,
  only: readonly string[],
  draft: boolean,
): Promise<boolean> {
  await withProjectLock(capabilities, project.slug, () =>
    render(capabilities, workspace, project, frames, only, draft),
  );
  return true;
}

async function saveStills(
  capabilities: Capabilities<
    EnvCapability | FsCapability | LogCapability | NativeCapability | RunnerCapability | SpawnCapability
  >,
  workspace: Workspace,
  project: Project,
  n: Narrated,
  silent: string,
): Promise<void> {
  const folder = path.join(n.directory, "frames");
  const times = stillTimes(n.narration, await texts(capabilities, workspace, project));
  await grab(capabilities, silent, times, folder, capabilities.env.parallelism);
  capabilities.log.out(`${String(times.length)} stills in ${folder}`);
  await sheet(capabilities, project);
}

/** `lonim stills`: one review still per storyboard move of the final video. */
export async function stills(
  capabilities: Capabilities<
    EnvCapability | FsCapability | LogCapability | NativeCapability | RunnerCapability | SpawnCapability
  >,
  workspace: Workspace,
  project: Project,
): Promise<boolean> {
  const n = await narrated(capabilities, project);
  const silent = path.join(n.directory, "video-silent.mp4");
  if (!(await exists(capabilities, silent)))
    throw new Error(`No final render; run \`lonim build ${project.slug}\` first`);
  await capabilities.native.ensure();
  await saveStills(capabilities, workspace, project, n, silent);
  return true;
}

/** `lonim sheet`: contact sheets of the review stills. */
export async function sheet(
  capabilities: Capabilities<FsCapability | LogCapability | NativeCapability>,
  project: Project,
): Promise<boolean> {
  const folder = path.join(project.output, "frames");
  const frames = await pngs(capabilities, folder);
  if (frames.length === 0) throw new Error(`No stills in ${folder}; render with --frames first`);
  await capabilities.native.ensure();
  for (const out of await tile(capabilities, frames, folder, 3, 3)) capabilities.log.out(out);
  return true;
}

/** `lonim section`: lints and renders ONE section, or with `line` only the paragraph that
 * holds that scene line, into `polish/<section>/` (or `polish/<section>-L<line>/`): the video, a
 * still at each move, stills every half second and their sheets. */
export async function section(
  capabilities: Capabilities<
    | ClockCapability
    | EngineCapability
    | EnvCapability
    | FsCapability
    | LocksCapability
    | LogCapability
    | NativeCapability
    | RunnerCapability
    | SpawnCapability
  >,
  workspace: Workspace,
  project: Project,
  given: string,
  finalFps: boolean,
  line: number | null,
): Promise<boolean> {
  const n = await narrated(capabilities, project);
  const index = sectionIndex(n.names, given);
  const name = n.names[index] ?? given;
  const all = await texts(capabilities, workspace, project);
  const text = index > 0 ? (all[index - 1] ?? null) : null;
  let cue: number | null = null;
  if (line !== null) {
    if (text === null) throw new Error("section 0 (the title card) has no lines");
    const p = capabilities.engine.paragraphAt(text, line);
    cue = p === undefined ? 0 : p + 1;
  }
  const fps = finalFps ? FINAL_FPS : DRAFT_FPS;
  const work = path.join(n.directory, "polish", line !== null ? `${name}-L${String(line)}` : name);
  const options = { fps, text, ...(cue === null ? {} : { cues: String(cue) }) };
  const checked = await buildSection(capabilities, workspace, project, index, n.narration, options);
  const video = path.join(work, `${name}.mp4`);
  await capabilities.native.ensure();
  const rendered = await withHeavy(capabilities, () =>
    buildSection(capabilities, workspace, project, index, n.narration, { ...options, video }),
  );
  // A paragraph starts at the first animation at or after its cue.
  const offset = rendered.windowStart ?? 0;
  const start = sectionStart(n.narration, index) + offset;
  const times = stillTimes(n.narration, all)
    .filter((still) => still.section === index && (cue === null || still.cue === cue))
    .map((still) => ({ name: still.name, seconds: still.seconds - start }));
  const frames = path.join(work, "frames");
  const moveStills = await grab(capabilities, video, times, frames, capabilities.env.parallelism);
  const sheets = await tile(capabilities, moveStills, frames, 3, 3);
  const motionSheets = await motion(capabilities, video, path.join(work, "motion"), offset);
  printSection(capabilities, `${name}: ${checked.findings.length === 0 ? "clean" : "warnings"}`, checked.findings);
  capabilities.log.out(`video ${video}`);
  capabilities.log.out(`${String(times.length)} stills; sheets: ${sheets.join(", ")}`);
  capabilities.log.out(`every 0.5 s: ${String(motionSheets.length)} sheets in ${path.join(work, "motion")}`);
  return checked.findings.length === 0;
}

/** `lonim review-pack`: per section, from the final render: move stills (with `moves.md`),
 * motion stills, the storyboard notes and the script with its sources. */
export async function reviewPack(
  capabilities: Capabilities<
    | EngineCapability
    | EnvCapability
    | FsCapability
    | LogCapability
    | NativeCapability
    | RunnerCapability
    | SpawnCapability
  >,
  workspace: Workspace,
  project: Project,
  only: string | null,
): Promise<boolean> {
  const n = await narrated(capabilities, project);
  const onlyIndex = only === null ? null : sectionIndex(n.names, only);
  const video = path.join(n.directory, "video-silent.mp4");
  if (!(await exists(capabilities, video)))
    throw new Error(`No final render; run \`lonim build ${project.slug}\` first`);
  await capabilities.native.ensure();
  const all = await texts(capabilities, workspace, project);
  const stillsOfAll = stillTimes(n.narration, all);
  for (const [index, name] of n.names.entries()) {
    if (onlyIndex !== null && onlyIndex !== index) continue;
    const s = sectionAt(n.narration, index);
    const start = s.startFrame / n.narration.sampleRate;
    const length = s.endFrame / n.narration.sampleRate - start;
    const folder = path.join(n.directory, "review", `${String(index).padStart(2, "0")}-${name}`);
    await capabilities.fs.rm(folder, { recursive: true, force: true });
    const mine = stillsOfAll.filter((still) => still.section === index);
    const frames = await grab(capabilities, video, mine, path.join(folder, "frames"), capabilities.env.parallelism);
    await tile(capabilities, frames, path.join(folder, "frames"), 3, 3);
    await motion(capabilities, video, path.join(folder, "motion"), 0, [start, length]);
    const moves = mine
      .map((still) => `- frames/${still.name}.png ${still.place ? placeText(still.place) : ""}: ${still.note}\n`)
      .join("");
    await capabilities.fs.writeFile(path.join(folder, "moves.md"), moves);
    const text = all[index - 1];
    if (index > 0 && text) {
      await capabilities.fs.writeFile(
        path.join(folder, "storyboard.md"),
        capabilities.engine.storyboardView("", [text]),
      );
      await capabilities.fs.writeFile(
        path.join(folder, "script.md"),
        sectionMarkdown(capabilities, project.title, text),
      );
    } else {
      await capabilities.fs.writeFile(path.join(folder, "script.md"), `# ${project.title}\n`);
    }
    capabilities.log.out(`${folder}: ${String(mine.length)} move stills, motion every 0.5 s`);
  }
  return true;
}

/** `lonim profile`: renders the project (or one section) once into an empty `profile/`
 * folder at the final frame rate, holding the heavy lock, and prints the render time against
 * the video length with the split of where the time went. */
export async function profile(
  capabilities: Capabilities<
    | ClockCapability
    | EngineCapability
    | EnvCapability
    | FsCapability
    | LocksCapability
    | LogCapability
    | NativeCapability
    | RunnerCapability
  >,
  workspace: Workspace,
  project: Project,
  only: string | null,
): Promise<boolean> {
  const n = await narrated(capabilities, project);
  const targets = only === null ? indexes(n.names, []) : [sectionIndex(n.names, only)];
  const work = path.join(n.directory, "profile");
  await capabilities.fs.rm(work, { recursive: true, force: true });
  await capabilities.fs.mkdir(work, { recursive: true });
  const reports: Report[] = [];
  let failed = false;
  const elapsed = await renderSections(
    capabilities,
    workspace,
    project,
    n,
    targets,
    { fps: FINAL_FPS, folder: work },
    (index, result) => {
      if ("report" in result) reports.push(result.report);
      else {
        capabilities.log.out(`${n.names[index] ?? ""}: FAILED\n${problemsText(capabilities, result.error)}`);
        failed = true;
      }
    },
  );
  if (failed) return false;
  const video = targets.reduce((sum, i) => sum + sectionSeconds(n.narration, i), 0);
  capabilities.log.out(
    `profile ${project.slug}: ${String(targets.length)} section(s) at ${String(FINAL_FPS)} fps: ${clock(elapsed)} for ${clock(video)} of video (${(elapsed / video).toFixed(2)}x real time)`,
  );
  const sum = (f: (t: Report["timing"]) => number): number => reports.reduce((s, r) => s + f(r.timing), 0);
  const parts: [string, number][] = [
    ["scene, engine and kit", sum((t) => Math.max(t.total - t.raster - t.encode, 0))],
    ["rasterizing (velato + vello_cpu)", sum((t) => t.raster)],
    ["encoding (ffmpeg)", sum((t) => t.encode)],
  ];
  const summed = parts.reduce((s, [, x]) => s + x, 0);
  capabilities.log.out(`time summed over the sections (they render in parallel): ${summed.toFixed(1)} s`);
  for (const [part, time] of parts) {
    const share = (100 * time) / (summed > 0 ? summed : 1);
    capabilities.log.out(`  ${part.padEnd(36)} ${time.toFixed(1).padStart(8)} s ${share.toFixed(0).padStart(4)}%`);
  }
  capabilities.log.out(`videos: ${work}`);
  return true;
}

const mark = (s: boolean | null | undefined): string => (s === true ? "ok" : s === false ? "changed" : "-");

/** True when the project folder is on `origin/main` unchanged (videos merge only after their
 * review); null while it is not on `origin/main`. */
async function reviewed(capabilities: Capabilities<SpawnCapability>, project: Project): Promise<boolean | null> {
  const git = (args: readonly string[]): ReturnType<typeof run> =>
    run(capabilities, "git", args, { cwd: project.folder });
  const tracked = await git(["ls-tree", "-r", "--name-only", "origin/main", "--", "."]);
  if (tracked.stdout.trim() === "") return null;
  const same = (await git(["diff", "--quiet", "origin/main", "--", "."])).code === 0;
  const untracked = await git(["ls-files", "--others", "--exclude-standard", "."]);
  return same && untracked.stdout.trim() === "";
}

/** The open `todo` moves of a project as lines; throws when its scenes do not run. */
async function todoLines(
  capabilities: Capabilities<FsCapability | RunnerCapability>,
  workspace: Workspace,
  project: Project,
): Promise<string[]> {
  return (await texts(capabilities, workspace, project)).flatMap((t) =>
    todos(t).map((m) => `${placeText(m.place)}: todo ${m.note}`),
  );
}

/** `lonim status`: each project's open todos and stages, and the next step. */
export async function status(
  capabilities: Capabilities<FsCapability | LogCapability | RunnerCapability | SpawnCapability>,
  workspace: Workspace,
  projects: readonly Project[],
): Promise<boolean> {
  const stages = ["todo", "narrated", "rendered", "reviewed"];
  const width = Math.max(6, ...projects.map((r) => r.slug.length));
  capabilities.log.out(`${"project".padEnd(width)}  ${stages.map((s) => s.padEnd(8)).join("  ")}  next`);
  const opens = await Promise.all(projects.map((r) => todoLines(capabilities, workspace, r).catch(() => null)));
  for (const [i, project] of projects.entries()) {
    const open = opens[i] ?? null;
    const todo = open === null ? "error" : open.length === 0 ? "ok" : String(open.length);
    const states = [
      (await exists(capabilities, path.join(project.output, "narration.meta.json"))) ? true : null,
      (await exists(capabilities, path.join(project.output, "video.mp4"))) ? true : null,
      await reviewed(capabilities, project),
    ];
    const pending = todo !== "ok" ? "animate" : (stages.slice(1).find((_, k) => states[k] !== true) ?? "done");
    const row = [todo.padEnd(8), ...states.map((s) => mark(s).padEnd(8))];
    capabilities.log.out(`${project.slug.padEnd(width)}  ${row.join("  ")}  ${pending}`);
  }
  return true;
}

/** `lonim build`: narrate, check, lint, render; it stops at the first failure, and before
 * it starts while a move is still `todo`. */
export async function build(
  capabilities: Capabilities<
    | ClockCapability
    | EngineCapability
    | EnvCapability
    | FsCapability
    | LocksCapability
    | LogCapability
    | NativeCapability
    | RunnerCapability
    | SpawnCapability
  >,
  workspace: Workspace,
  project: Project,
): Promise<boolean> {
  const slug = project.slug;
  const stop = (step: string, why: string): Problems =>
    new Problems([error(`E-BUILD-${step.toUpperCase()}`, `build ${slug}: stopped at ${step}: ${why}`)]);
  let open: string[];
  try {
    open = await todoLines(capabilities, workspace, project);
  } catch (e) {
    throw stop("todo", reason(capabilities, e));
  }
  if (open.length) {
    for (const line of open) capabilities.log.out(line);
    throw stop("todo", `${String(open.length)} moves have no animation yet`);
  }
  return withProjectLock(capabilities, slug, async () => {
    const started = seconds(capabilities);
    const elapsed = (): string => clock(seconds(capabilities) - started);
    const attempt = async <T>(step: string, f: () => Promise<T>): Promise<T> => {
      capabilities.log.out(`== ${step} (${elapsed()} elapsed)`);
      try {
        return await f();
      } catch (e) {
        throw stop(step, reason(capabilities, e));
      }
    };
    await attempt("narrate", () => speak(capabilities, workspace, project));
    if (!(await attempt("check", () => check(capabilities, workspace, project, false)))) {
      throw stop("check", "fix the script and storyboard problems above");
    }
    if (!(await attempt("lint", () => lint(capabilities, workspace, project, [], false)))) {
      throw stop("lint", "fix the scene problems above");
    }
    const video = await attempt("render", () => render(capabilities, workspace, project, false, [], false));
    capabilities.log.out(`build ${slug}: ${video} (${elapsed()} elapsed)`);
    return true;
  });
}
