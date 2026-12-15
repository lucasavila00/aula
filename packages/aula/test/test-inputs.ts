// The inputs of a test run (#1461): an English root with no root theme, the voice that each video
// recommends, and no `--notice`.
import { type AulaVideo, recommendedVoice, resolveVideo, type ResolvedVideo, type VideoInputs } from "../src/index.ts";

/** The inputs of an English root with no `aula.json` theme. */
export const EN: VideoInputs = {
  rootTheme: {},
  language: "en",
  warningsAreErrors: false,
  voice: recommendedVoice,
  notice: undefined,
};

/** `video` alone, resolved for `EN`. */
export const resolvedVideo = (video: AulaVideo): ResolvedVideo => resolveVideo(video, EN);
