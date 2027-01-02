// The default export of a module that `aula.json` or `aula draw` names: what it must be for each kind of module, and the one
// error of a wrong one.
import { AulaError, error, type FilePlace, type Host } from "aula-engine";

/** The kinds of module: what the default export must be (`what`), an example of it, and the code of the error. */
export const DEFAULT_EXPORTS = {
  theme: { what: "a theme", example: '{ picture: { background: "#0F1318" } }', code: "bad-module" },
  intro: { what: "an AulaIntro", example: "AulaIntro({ … })", code: "bad-module" },
  chapter: { what: "an AulaChapter", example: "AulaChapter({ … })", code: "bad-module" },
  drawing: { what: "an AulaDrawing", example: "AulaDrawing((theme) => m.Circle())", code: "drawing-invalid" },
} as const;

/** What reads the place of a default export. */
export type ExportHost = Pick<Host, "defaultExport">;

/** The place of the default export of the module `file`. With no default export, it is the first line. */
export function exportPlace(file: string, host: ExportHost): FilePlace {
  const [line, col] = host.defaultExport?.(file) ?? [1, 0];
  return { id: file, line, col };
}

/** The error of the module `file`, of the kind `kind`, whose default export is another value or is not there. */
export function wrongDefaultExport(kind: keyof typeof DEFAULT_EXPORTS, file: string, host: ExportHost): AulaError {
  const { what, example, code } = DEFAULT_EXPORTS[kind];
  return new AulaError(
    error(`the default export of the module is not ${what}`, {
      code,
      hint: `write \`export default ${example}\` in the module`,
    }),
    null,
    exportPlace(file, host),
  );
}
