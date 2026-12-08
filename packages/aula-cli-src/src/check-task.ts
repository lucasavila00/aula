// The check task of the worker pool: `aula check` of one project of a playlist. The worker keeps
// the engine and its narrator for its next projects. The task captures the lines that the check
// prints, and the main process prints them in the order of the playlist.

import { Capabilities } from "@beff/diy";
import type { Voice } from "@beff/aula-core";

import type { FsCapability, LogCapability, NarratorCapability } from "./capabilities.ts";
import { check as checkLoaded } from "./commands.ts";
import { diagnosticsOf, printDiagnostics } from "./problems.ts";
import { host, loadProject } from "./project.ts";

/** What a check task uses of `TaskCapabilities`: the files and the narrator of its worker. */
type CheckCapabilities = Capabilities<FsCapability | NarratorCapability>;

/** One project to check. */
export interface CheckJob {
  cwd: string;
  projectFolder: string;
  json: boolean;
  includeDrafts: boolean;
  /** The voice of the run (`--voice`), when it gives one. */
  voice?: Voice;
}

/** The result of the check of one project: true when it passed, and its lines. */
export interface Checked {
  ok: boolean;
  lines: string[];
}

/** Checks the project of `job`. An error (a project that does not load) is a failed check, with
 * its diagnostics as the lines. */
export async function check(capabilities: CheckCapabilities, job: CheckJob): Promise<Checked> {
  const lines: string[] = [];
  const captured = Capabilities.extend(
    capabilities,
    Capabilities.create<LogCapability>({
      log: {
        out: (line) => void lines.push(line),
        write: (text) => void lines.push(text),
        err: () => undefined,
      },
    }),
  );
  try {
    const project = await loadProject(captured, job.cwd, job.projectFolder, []);
    if (project.draft && !job.includeDrafts) throw new Error("the check task got a draft without includeDrafts");
    return { ok: await checkLoaded(captured, job.cwd, project, [], job.json, job.voice), lines };
  } catch (error: unknown) {
    const text: string[] = [];
    await printDiagnostics(captured, job.cwd, diagnosticsOf(error, host(captured, job.cwd)), (part) =>
      text.push(part.trimEnd()),
    );
    const fallback = error instanceof Error ? error.message : String(error);
    return { ok: false, lines: (text.length > 0 ? text.join("\n") : fallback).split("\n") };
  }
}
