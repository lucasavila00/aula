// The rules of the notes of a paragraph of the method (``paragraph`mechanism`({ sources })``):
// each paragraph names the one mechanism that the viewer must understand, and its sources.
// They read only the paragraphs whose notes have a `mechanism`: the paragraphs of the method.

import type { NoOptions, ParagraphFacts, Rule } from "@beff/aula";

/** The notes of a paragraph of the method, or undefined for another paragraph. */
function methodNotes(p: ParagraphFacts): { mechanism: string; sources: readonly string[] } | undefined | null {
  const { mechanism, sources } = p.notes;
  if (typeof mechanism !== "string") return undefined;
  return { mechanism, sources: typeof sources === "string" ? [sources] : (sources ?? []) };
}

/** True for a source that is a path: it has no space and no `://`, and it has a `/` or a `.`.
 * So URLs and free text are not paths. */
function isPath(source: string): boolean {
  return !/\s/.test(source) && !source.includes("://") && /[/.]/.test(source);
}

/** `method-no-mechanism`: a paragraph of the method with an empty mechanism. */
export const methodNoMechanism: Rule<NoOptions> = {
  summary: "A paragraph of the method has an empty mechanism.",
  options: {},
  create: () => ({
    paragraph(p, _, report) {
      if (methodNotes(p)?.mechanism.trim() === "")
        report({ message: "the paragraph has no mechanism: name the one mechanism that the viewer must understand" });
    },
  }),
};

/** `method-missing-source`: a source of a paragraph of the method that is a path, and not a file. */
export const methodMissingSource: Rule<NoOptions> = {
  summary: "A source of a paragraph of the method is a path that is not a file.",
  options: {},
  create: () => ({
    paragraph(p, chapter, report) {
      for (const source of methodNotes(p)?.sources ?? []) {
        if (isPath(source) && !chapter.exists(source))
          report({ message: `${JSON.stringify(source)}: this path is not a file: correct the path or add the file` });
      }
    },
  }),
};
