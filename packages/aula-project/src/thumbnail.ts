// The thumbnail of a video as a lazy part (ADR 16): `AulaVideo({ thumbnail: () => import("./t.ts") })`.
// The bundle is split at each `import()`, so the module of the thumbnail is an entry file of its
// own. Node runs the bundle and calls the thunk: the entry file whose module is the one that the
// thunk gives (`===`) is the file of the thumbnail, and the page loads it alone. The files that it
// loads must not hold the video module or a chapter of the video. aula reads no code of the author
// to know this: the module and the metafile of the bundler say it.

import * as Engine from "@beff/aula";
import {
  definedAt,
  diagnosticOf,
  type Diagnostic,
  type EngineClient,
  type Either,
  error,
  type Host,
  importUserModule,
  type Location,
} from "aula-engine";

import { type BundleOutput, loadedInputs } from "./bundle.ts";
import type { LocalVideo, ModulesLike } from "./workspace.ts";

/** The place of the define call of `definition` (`AulaVideo`), as diagnostics name it. */
export function placeOf(definition: { readonly call: Error }, host: Host): Location {
  const frame = definedAt(definition, host);
  return { file: host.name(frame.file) ?? frame.file, line: frame.line, col: frame.col };
}

/** The module that the `thumbnail` of `video` imports: its thunk, called. A Left has the error of
 * its import, at the `AulaVideo` call. */
export async function thumbnailModule(
  engine: EngineClient,
  video: Pick<Engine.ResolvedVideo, "id" | "thumbnail" | "call">,
  host: Host,
): Promise<Either<Diagnostic[], unknown>> {
  const at = placeOf(video, host);
  const loaded = await importUserModule(() => video.thumbnail());
  if (loaded._tag === "Left") {
    const thrown = diagnosticOf(engine, loaded.left, at.file, host);
    return { _tag: "Left", left: [{ ...thrown, message: `video ${video.id}, thumbnail: ${thrown.message}` }] };
  }
  return { _tag: "Right", right: loaded.right };
}

/** The scene of the thumbnail of `video` that `module` gives (`renderThumbnail`); a Left has the
 * diagnostics. */
export function thumbnailScene(
  video: Pick<Engine.ResolvedVideo, "id" | "theme" | "language"> & { readonly call?: Error | null | undefined },
  module: unknown,
  host: Host,
): Either<Diagnostic[], Uint8Array<ArrayBuffer>> {
  const run = Engine.renderThumbnail(video, module, { host });
  if (!run.ok || run.value == null) return { _tag: "Left", left: run.diagnostics };
  return { _tag: "Right", right: new Uint8Array(run.value.scene) };
}

/** The entry file of the thumbnail of each video of `projects` (by id), or its diagnostics, from
 * the outputs of their bundle, whose files `modules` imports. It calls the thunk of each video,
 * and finds the entry file of an `import()` whose module is the same object: else
 * `thumbnail-not-import`. The files that the entry loads must hold no module of the video
 * (`thumbnail-imports-video`). It draws each thumbnail, so Node catches its errors (ADR 10). */
export async function thumbnailFiles(
  outputs: Readonly<Record<string, BundleOutput>>,
  projects: readonly LocalVideo[],
  modules: ModulesLike,
): Promise<Map<string, Either<Diagnostic[], string>>> {
  /** The module of each entry file of an `import()`, imported one time. */
  const lazy = Object.entries(outputs).flatMap(([path, output]) => (output.entry == null ? [] : [path]));
  let imported: Promise<{ path: string; exports: unknown }[]> | undefined | null;
  const entries = (): Promise<{ path: string; exports: unknown }[]> => {
    imported ??= Promise.all(lazy.map(async (path) => ({ path, exports: (await modules.load(path)).exports })));
    return imported;
  };
  const files = new Map<string, Either<Diagnostic[], string>>();
  for (const project of projects) files.set(project.id, await thumbnailFile(outputs, project, entries));
  return files;
}

/** The entry file of the thumbnail of `project` among `entries`, or its diagnostics. */
async function thumbnailFile(
  outputs: Readonly<Record<string, BundleOutput>>,
  project: LocalVideo,
  entries: () => Promise<{ path: string; exports: unknown }[]>,
): Promise<Either<Diagnostic[], string>> {
  const module = await project.thumbnailModule();
  if (module._tag === "Left") return module;
  const path = (await entries()).find((entry) => entry.exports === module.right)?.path;
  if (path == null) {
    const problem = error(
      `video ${project.id}: its thumbnail does not import a module: the page cannot load it alone`,
      {
        code: "thumbnail-not-import",
        location: project.at,
        hint: 'write `thumbnail: () => import("./thumbnail.ts")`: the page loads that file alone',
      },
    );
    return { _tag: "Left", left: [problem] };
  }
  const loaded = loadedInputs(outputs, path);
  const video = project.modules.filter((file) => loaded.has(file));
  if (video.length > 0) {
    const thumbnail = outputs[path]?.entry ?? path;
    const problem = error(
      `video ${project.id}: its thumbnail module ${thumbnail} imports ${video.join(", ")}: the page would load the video to draw the thumbnail`,
      {
        code: "thumbnail-imports-video",
        location: { file: thumbnail, line: 1, col: 1 },
        hint: "move the shapes that both use to a module of their own (parts.ts), and import it in both",
      },
    );
    return { _tag: "Left", left: [problem] };
  }
  const drawn = project.thumbnail(module.right);
  return drawn._tag === "Left" ? drawn : { _tag: "Right", right: path };
}
