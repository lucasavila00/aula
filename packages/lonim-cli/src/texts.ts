// The text of a project's chapters (read in the runner) and what is made from
// it: the narration script, the review views, the narration or its estimate.

import path from "node:path";

import type { Capabilities } from "@beff/diy";

import type { ChapterText, ScriptCue } from "@beff/lonim/text";
import type { EngineCapability, FsCapability, RunnerCapability } from "./capabilities.ts";
import type { Narration } from "./narration.ts";
import { parseNarration, readNarration } from "./narration.ts";
import type { Diagnostic } from "./problems.ts";
import { Problems, withSources } from "./problems.ts";
import type { Workspace, Project } from "./project.ts";
import { exists, header, writeOutput } from "./project.ts";

/** The text of chapter `index` (from 1). Throws Problems. */
export async function chapterText(
  capabilities: Capabilities<FsCapability | RunnerCapability>,
  workspace: Workspace,
  project: Project,
  index: number,
): Promise<ChapterText> {
  const result = await capabilities.runner.chapterText(project, index);
  if (!result.ok || !result.text)
    throw new Problems(await withSources(capabilities, workspace.root, result.diagnostics));
  return result.text;
}

/** The text of every chapter (chapter 1 first); throws the problems of all chapters. */
export async function texts(
  capabilities: Capabilities<FsCapability | RunnerCapability>,
  workspace: Workspace,
  project: Project,
): Promise<ChapterText[]> {
  return (await textsAndWarnings(capabilities, workspace, project)).texts;
}

/** The text of every chapter and the warnings of reading them (text rules and kit findings);
 * throws the problems of all chapters. */
export async function textsAndWarnings(
  capabilities: Capabilities<FsCapability | RunnerCapability>,
  workspace: Workspace,
  project: Project,
): Promise<{ texts: ChapterText[]; warnings: Diagnostic[] }> {
  const results = await Promise.all(project.modules.map((_, i) => capabilities.runner.chapterText(project, i + 1)));
  const problems: Diagnostic[] = [];
  const warnings: Diagnostic[] = [];
  const out: ChapterText[] = [];
  for (const r of results) {
    if (r.ok && r.text) {
      out.push(r.text);
      warnings.push(...r.diagnostics);
    } else problems.push(...r.diagnostics);
  }
  if (problems.length) throw new Problems(await withSources(capabilities, workspace.root, problems));
  return { texts: out, warnings };
}

/** Writes the narration script (`script.json`: the title, then each chapter's heading and
 * paragraphs, from `chapters` when given) into the output folder; returns its path and text. */
export async function writeScript(
  capabilities: Capabilities<EngineCapability | FsCapability | RunnerCapability>,
  workspace: Workspace,
  project: Project,
  chapters?: readonly ChapterText[],
): Promise<{ file: string; cues: ScriptCue[] }> {
  const cues = capabilities.engine.narrationScript(
    project.title,
    chapters ?? (await texts(capabilities, workspace, project)),
  );
  return { file: await writeOutput(capabilities, project, "script.json", JSON.stringify({ cues })), cues };
}

/** The script for review, with the chapter line of each heading and paragraph. */
export async function scriptView(
  capabilities: Capabilities<EngineCapability | FsCapability | RunnerCapability>,
  workspace: Workspace,
  project: Project,
): Promise<string> {
  return capabilities.engine.scriptMarkdown(project.title, await texts(capabilities, workspace, project));
}

/** The storyboard for review: the header, then each chapter's notes with their lines. */
export async function storyboardView(
  capabilities: Capabilities<EngineCapability | FsCapability | RunnerCapability>,
  workspace: Workspace,
  project: Project,
): Promise<string> {
  const all = await texts(capabilities, workspace, project);
  return capabilities.engine.storyboardView(header(project), all);
}

/** The Markdown of one chapter as in the script, with the chapter line of its heading and paragraphs. */
export function chapterMarkdown(
  capabilities: Capabilities<EngineCapability>,
  title: string,
  text: ChapterText,
): string {
  // The script is `# <title>`, a blank line, then each chapter's Markdown.
  return capabilities.engine.scriptMarkdown(title, [text]).slice(`# ${title}\n\n`.length);
}

/** The chapter headings (chapter 1 first). */
export async function headings(
  capabilities: Capabilities<FsCapability | RunnerCapability>,
  workspace: Workspace,
  project: Project,
): Promise<string[]> {
  return (await texts(capabilities, workspace, project)).map((t) => t.heading);
}

/** The narration timings estimated from the chapters' text, as the narration would read it. */
export async function estimate(
  capabilities: Capabilities<EngineCapability | FsCapability | RunnerCapability>,
  workspace: Workspace,
  project: Project,
): Promise<Narration> {
  const all = await texts(capabilities, workspace, project);
  return parseNarration(capabilities.engine.estimateNarration(project.title, all));
}

/** Estimated seconds of each chapter. */
export async function estimateSeconds(
  capabilities: Capabilities<EngineCapability | FsCapability | RunnerCapability>,
  workspace: Workspace,
  project: Project,
): Promise<number[]> {
  const n = await estimate(capabilities, workspace, project);
  return n.chapters.map((s) => (s.endFrame - s.startFrame) / n.sampleRate);
}

/** The spoken texts of a narration's cues, as one string. */
const spoken = (n: Narration): string => JSON.stringify(n.cues.map((c) => c.text));

/** True when `narration` speaks the chapters' current text: its cues have the texts of the
 * script that `narrate` would speak now. */
export async function isCurrent(
  capabilities: Capabilities<EngineCapability | FsCapability | RunnerCapability>,
  workspace: Workspace,
  project: Project,
  narration: Narration,
): Promise<boolean> {
  const script = await estimate(capabilities, workspace, project);
  return spoken(narration) === spoken(script);
}

/** The narration's timings, or an estimate from the chapters' text when not narrated yet. */
export async function narrationOrEstimate(
  capabilities: Capabilities<EngineCapability | FsCapability | RunnerCapability>,
  workspace: Workspace,
  project: Project,
): Promise<Narration> {
  const file = path.join(project.output, "narration.meta.json");
  if (await exists(capabilities, file)) return readNarration(capabilities, file);
  return estimate(capabilities, workspace, project);
}

/** The open moves of a chapter text: each `show` with no move function. */
export function openMoves(text: ChapterText): ChapterText["paragraphs"][number]["moves"] {
  return text.paragraphs.flatMap((p) => p.moves).filter((m) => !m.done);
}

/** `file:line` of a place. */
export function placeText(place: { file: string; line: number }): string {
  return `${place.file}:${String(place.line)}`;
}
