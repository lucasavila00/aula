// The thumbnail of a video. A command loads its module, and draws it with the theme and the
// language of the video.

import * as Engine from "@beff/aula";
import type { Capabilities } from "@beff/diy";
import {
  type Diagnostic,
  diagnosticOf,
  type Either,
  type Host,
  importUserModule,
  propertyOf,
  type RunStorageCapability,
  type SceneFile,
} from "aula-engine";

/** The thumbnail of `video`: the default export of its module. A Left has the error of the module. */
export async function loadedThumbnail(
  capabilities: Capabilities<RunStorageCapability>,
  { thumbnail: part }: Pick<Engine.LazyVideo, "thumbnail">,
  host: Host,
): Promise<Either<Diagnostic[], Engine.AulaThumbnail>> {
  const loaded = await importUserModule(part.load);
  const thumbnail = loaded._tag === "Left" ? null : propertyOf(loaded.right, "default");
  if (Engine.isAulaThumbnail(thumbnail)) return { _tag: "Right", right: thumbnail };
  const error = loaded._tag === "Left" ? loaded.left : Engine.badPart(part, "AulaThumbnail");
  return { _tag: "Left", left: [diagnosticOf(capabilities, error, part.file, host)] };
}

/** The scene of `thumbnail`, the one of `video` (`renderThumbnail`); a Left has the
 * diagnostics. Call it in an open `videoRun`. */
export function thumbnailScene(
  video: Pick<Engine.LazyVideo, "theme" | "language">,
  thumbnail: Engine.AulaThumbnail,
  host: Host,
): Either<Diagnostic[], SceneFile> {
  const run = Engine.renderThumbnail(video, thumbnail, { host });
  if (!run.ok || run.value == null) return { _tag: "Left", left: run.diagnostics };
  return { _tag: "Right", right: run.value.scene };
}
