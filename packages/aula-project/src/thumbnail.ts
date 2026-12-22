// The thumbnail of a video as a lazy part (ADR 16): `AulaVideo({ thumbnail: () => import("./t.ts") })`.
// A command and the page call the thunk, and draw the module that it gives with the theme and the
// language of the video.

import * as Engine from "@beff/aula";
import type { Capabilities } from "@beff/diy";
import {
  definedAt,
  diagnosticOf,
  type Diagnostic,
  type Either,
  type Host,
  importUserModule,
  type Location,
  type RunStorageCapability,
} from "aula-engine";

/** The place of the define call of `definition` (`AulaVideo`), as diagnostics name it. */
export function placeOf(definition: { readonly call: Error }, host: Host): Location {
  const frame = definedAt(definition, host);
  return { file: host.name(frame.file) ?? frame.file, line: frame.line, col: frame.col };
}

/** The module that the `thumbnail` of `video` imports: its thunk, called. A Left has the error of
 * its import, at the `AulaVideo` call. */
export async function thumbnailModule(
  capabilities: Capabilities<RunStorageCapability>,
  video: Pick<Engine.LazyVideo, "id" | "thumbnail" | "call">,
  host: Host,
): Promise<Either<Diagnostic[], unknown>> {
  const at = placeOf(video, host);
  const loaded = await importUserModule(() => video.thumbnail());
  if (loaded._tag === "Left") {
    const thrown = diagnosticOf(capabilities, loaded.left, at.file, host);
    return { _tag: "Left", left: [{ ...thrown, message: `video ${video.id}, thumbnail: ${thrown.message}` }] };
  }
  return { _tag: "Right", right: loaded.right };
}

/** The scene of the thumbnail of `video` that `module` gives (`renderThumbnail`); a Left has the
 * diagnostics. Call it in an open `videoRun`. */
export function thumbnailScene(
  video: Pick<Engine.LazyVideo, "id" | "theme" | "language" | "call">,
  module: unknown,
  host: Host,
): Either<Diagnostic[], Uint8Array<ArrayBuffer>> {
  const run = Engine.renderThumbnail(video, module, { host });
  if (!run.ok || run.value == null) return { _tag: "Left", left: run.diagnostics };
  return { _tag: "Right", right: new Uint8Array(run.value.scene) };
}
