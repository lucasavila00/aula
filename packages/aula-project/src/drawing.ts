// The drawing of `aula draw`: the picture of one object, from code on stdin. The code is a module in the current folder
// that is no file, and its default export is a function that gives the object. It is drawn as the
// thumbnail of a video (thumbnail.ts) that has only the theme of the project.

import * as Engine from "@beff/aula";
import type { Capabilities } from "@beff/diy";
import {
  AulaError,
  type Diagnostic,
  type Either,
  error,
  type Host,
  propertyOf,
  type RunStorageCapability,
  type SceneFile,
} from "aula-engine";
import type { RunProject } from "aula-engine/site";

import { loadEntry, type LoadEntry, partOf, themesOf } from "./loaded-project.ts";
import { loadedThumbnail, thumbnailScene } from "./thumbnail.ts";

const HINT = "write `export default () => m.Circle()`: a function that gives one object, and m.VGroup(a, b) for more";

/** What `drawingScene` draws. */
export interface DrawingInput {
  /** The project of the code: a drawing has its theme. */
  readonly project: RunProject;
  /** The code on stdin of `aula draw`: a module that is no file, with its path from the root of the tree. */
  readonly code: { readonly path: string; readonly text: string };
}

/** The place of the default export in `text`, or its start when it has none. */
function defaultExport(text: string): { line: number; col: number } {
  const at = /^[ \t]*export\s+default\b|\bas\s+default\b/m.exec(text)?.index ?? 0;
  const before = text.slice(0, at).split("\n");
  return { line: before.length, col: (before.at(-1)?.length ?? 0) + 1 };
}

/** The scene of the object that the code gives, one frame. `load` imports the entry of the project, which has the code as a
 * part. A Left has the errors. Call it in an open `videoRun`. */
export async function drawingScene(
  capabilities: Capabilities<RunStorageCapability>,
  { project, code }: DrawingInput,
  host: Host,
  load: LoadEntry,
): Promise<Either<Diagnostic[], SceneFile>> {
  const loaded = await loadEntry(capabilities, host, load);
  if (loaded._tag === "Left") return loaded;
  const themes = themesOf(loaded.right, [project.theme], host);
  if (themes._tag === "Left") return themes;

  const place = { file: code.path, ...defaultExport(code.text) };
  const invalid = (message: string): AulaError =>
    new AulaError(error(message, { code: "drawing-invalid", hint: HINT }), null, place);
  const part = partOf(loaded.right, code.path);
  // aula makes the thumbnail, so its call has no line of the author: it is at the default export.
  const call = new Error("aula draw");
  const frame = { function: "", ...place };
  const placed: Host = { ...host, frames: (made) => (made === call ? [frame, frame] : host.frames(made)) };
  const thumbnail = async (): Promise<unknown> => {
    const draw = propertyOf(await part.load(), "default");
    if (draw == null) throw invalid("the code has no default export");
    if (typeof draw !== "function") throw invalid("the default export is not a function");
    const made = Engine.AulaThumbnail(() => {
      const object: unknown = draw();
      if (!(object instanceof Engine.m.Mobject)) throw invalid("the function does not give an object of m");
      return object;
    });
    return { default: { ...made, call } };
  };
  const video = Engine.resolveVideo({
    id: "drawing",
    title: "Drawing",
    place,
    // A drawing runs no rule, and a setting of a rule needs the rule, which a video can have.
    themes: themes.right.map((theme) => ({ ...theme, rules: {} })),
    thumbnail: { file: code.path, load: thumbnail },
    chapters: [],
    language: project.language,
    warningsAreErrors: project.warningsAreErrors,
  });
  const drawn = await loadedThumbnail(capabilities, video, placed);
  return drawn._tag === "Left" ? drawn : thumbnailScene(video, drawn.right, placed);
}
