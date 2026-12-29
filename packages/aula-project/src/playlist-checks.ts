// The playlist hook of the rules of a check: one call with the videos of the checked folder (the
// rules of aula-method warn there when two videos get the same music bed).

import { type LazyVideo, playlistFindings, rulesOf, type VideoFacts } from "@beff/aula";
import type { Diagnostic, Host } from "aula-engine";

/** The host names the files. */
type Names = Pick<Host, "name">;

/** What the playlist hook reads of a video: no chapter. */
interface PlaylistVideo {
  video: Pick<LazyVideo, "localId" | "theme" | "music" | "place" | "language">;
  /** The name of the bed that its seed picks in the track of its theme. The name starts with the track, so two videos get
   * the same bed only in one track. A video that did not load has none. */
  bed?: string | null | undefined;
}

/** The facts of `video` for the playlist hook: its `localId`, the place of its title in `aula.json`, and its
 * music (the seed and the bed). */
function factsOf({ video, bed }: PlaylistVideo, host: Names): VideoFacts {
  const { file, line, col } = video.place;
  return {
    localId: video.localId,
    place: { file: host.name(file) ?? file, line, col },
    music: video.music === false || bed == null ? undefined : { seed: video.music.seed, bed },
  };
}

/** The findings of the `playlist` hooks of the rules of `videos` (the videos of one check): each
 * rule of the theme of any of them, one time (the first video with a rule of that id gives it),
 * with all the videos. */
export function playlistChecks(videos: readonly PlaylistVideo[], host: Names): Diagnostic[] {
  const first = videos[0];
  if (first == null) return [];
  return playlistFindings(
    rulesOf(videos.map(({ video }) => video)),
    videos.map((video) => factsOf(video, host)),
    first.video.language,
  );
}
