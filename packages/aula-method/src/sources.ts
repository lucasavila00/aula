/** The sources check: each path in a paragraph's `sources` is a file of the workspace. It reads
 * each chapter with `readChapter`, so no move runs, and collects the notes of each `paragraph`
 * of the method (also the ones that a kit wraps). */
import { readChapter, type CheckedParagraph, type m, type ProjectDefinition } from "@beff/aula";

import type { ParagraphNotes } from "./index.ts";

/** The notes of each paragraph that the current read meets, or undefined outside a read. */
let seen: { p: CheckedParagraph; notes: ParagraphNotes }[] | undefined;

/** Called by the check of each `paragraph`: keeps its notes during a `missingSources` read. */
export function record(p: CheckedParagraph, notes: ParagraphNotes): void {
  seen?.push({ p, notes });
}

/** True for a source that is a path: it has no space and no `://`, and it has a `/` or a `.`.
 * So `recap`, URLs and free text are not paths. */
function isPath(source: string): boolean {
  return !/\s/.test(source) && !source.includes("://") && /[/.]/.test(source);
}

/** What `missingSources` needs of the workspace. */
export interface SourcesWorkspace {
  /** The absolute path of the workspace root, with no `/` at the end. */
  root: string;
  /** The theme of the workspace (the `theme` export of its theme module). */
  theme: m.Theme;
  /** True when `file`, a path relative to `root`, is a file. */
  exists: (file: string) => boolean;
}

/** One message for each path in `sources` that is not a file of the workspace, as
 * `<chapter file>:<line>: <message>`, for each chapter of each project. An empty list means
 * that each path is a file. A chapter that does not read gives no messages: `aula check`
 * reports it. */
export function missingSources(projects: readonly ProjectDefinition[], workspace: SourcesWorkspace): string[] {
  const { root, theme, exists } = workspace;
  const prefix = `${root}/`;
  const host = { name: (file: string) => (file.startsWith(prefix) ? file.slice(prefix.length) : undefined) };
  const out: string[] = [];
  for (const project of projects) {
    for (let index = 1; index <= project.chapters.length; index++) {
      seen = [];
      try {
        readChapter(project, index, { theme, host });
        for (const { p, notes } of seen) {
          const at = p.place === undefined ? "" : `${p.place.file}:${String(p.place.line)}: `;
          for (const source of notes.sources) {
            if (isPath(source) && !exists(source)) {
              out.push(
                `${at}${JSON.stringify(source)}: this path is not a file of the workspace: correct the path or add the file`,
              );
            }
          }
        }
      } finally {
        seen = undefined;
      }
    }
  }
  return out;
}
