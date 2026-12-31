// The scene of a drawing (`AulaDrawing`): the thumbnail of a video, or the code on stdin of `aula draw`.

import * as Engine from "@beff/aula";
import type { Capabilities } from "@beff/diy";
import {
  type Diagnostic,
  diagnosticOf,
  type Host,
  importUserModule,
  propertyOf,
  type RunStorageCapability,
  type SceneFile,
} from "aula-engine";
import type { Either } from "aula-contract/either";
import type { RunProject } from "aula-engine/project";

import { type LoadModule, partOf, themesOf } from "./loaded-project.ts";

/** The drawing that is the default export of the module `part`. A Left has the error of the module. */
async function loadedDrawing(
  capabilities: Capabilities<RunStorageCapability>,
  part: Engine.VideoPart,
  host: Host,
): Promise<Either<Diagnostic[], Engine.AulaDrawing>> {
  const loaded = await importUserModule(part.load);
  const drawing = loaded._tag === "Left" ? null : propertyOf(loaded.right, "default");
  if (Engine.isAulaDrawing(drawing)) return { _tag: "Right", right: drawing };
  const invalid = (): unknown => {
    const message =
      drawing == null ? "the module has no default export" : "the default export of the module is not an AulaDrawing";
    const [line, col] = host.defaultExport?.(part.file) ?? [1, 0];
    return Engine.invalidDrawing(message, null, { id: part.file, line, col });
  };
  const error = loaded._tag === "Left" ? loaded.left : invalid();
  return { _tag: "Left", left: [diagnosticOf(capabilities, error, part.file, host)] };
}

/** The scene of the drawing in the module `part`, one frame, with the theme and the language of `look`. A Left has the
 * errors. Call it in an open `videoRun`. */
export async function drawingScene(
  capabilities: Capabilities<RunStorageCapability>,
  look: Pick<Engine.LazyVideo, "theme" | "language">,
  part: Engine.VideoPart,
  host: Host,
): Promise<Either<Diagnostic[], SceneFile>> {
  const drawing = await loadedDrawing(capabilities, part, host);
  if (drawing._tag === "Left") return drawing;
  const run = Engine.renderDrawing(look, drawing.right, { host });
  if (!run.ok || run.value == null) return { _tag: "Left", left: run.diagnostics };
  return { _tag: "Right", right: run.value.scene };
}

/** What `aula draw` draws. */
export interface DrawInput {
  /** The project of the code: the drawing has its theme. */
  readonly project: RunProject;
  /** The code on stdin: a module that is no file, by its path from the folder of `aula.json`. */
  readonly file: string;
}

/** The scene of the code on stdin of `aula draw`, as `drawingScene` gives it. `load` imports a module of the project. */
export async function drawnCode(
  capabilities: Capabilities<RunStorageCapability>,
  { project, file }: DrawInput,
  host: Host,
  load: LoadModule,
): Promise<Either<Diagnostic[], SceneFile>> {
  const themes = await themesOf(capabilities, [project.theme], host, load);
  if (themes._tag === "Left") return themes;
  const part = partOf(file, load);
  // The code has the look of a video with only the theme of the project.
  const look = Engine.resolveVideo({
    localId: "drawing",
    title: "Drawing",
    place: { id: file, line: 1, col: 1 },
    // A drawing runs no rule, and a setting of a rule needs the rule, which a video can have.
    themes: themes.right.map((theme) => ({ ...theme, part: { ...theme.part, rules: {} } })),
    thumbnail: part,
    chapters: [],
    language: project.language,
    warningsAreErrors: project.warningsAreErrors,
  });
  return await drawingScene(capabilities, look, part, host);
}
