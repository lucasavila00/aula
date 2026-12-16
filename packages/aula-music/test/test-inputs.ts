// The inputs of a test run (#1461): an English root with no root theme, the voice that each video
// recommends, and no `--notice`.
import {
  type AulaVideo,
  resolveChapters,
  recommendedVoice,
  resolveVideo,
  type ResolvedVideo,
  type VideoInputs,
} from "@beff/aula";

/** The inputs of an English root with no `aula.json` theme. */
const EN: VideoInputs = {
  rootTheme: {},
  language: "en",
  warningsAreErrors: false,
  voice: recommendedVoice,
  notice: undefined,
};

/** `video` alone, resolved for `EN`, with its chapters. */
export const resolvedVideo = (video: AulaVideo): Promise<ResolvedVideo> => resolveChapters(resolveVideo(video, EN));
