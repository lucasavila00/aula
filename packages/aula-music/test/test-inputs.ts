// The inputs of a test run (#1461): an English root with no root theme.
import {
  type AulaVideo,
  resolveChapters,
  resolveVideo,
  type ResolvedVideo,
  type VideoInputs,
  videoRun,
} from "@beff/aula";
import { nodeEngine } from "@beff/aula/node";

/** The inputs of an English root with no `aula.json` theme. */
const EN: VideoInputs = {
  rootTheme: {},
  language: "en",
  warningsAreErrors: false,
};

/** `video` alone, resolved for `EN` in an aula run, with its chapters. */
export async function resolvedVideo(video: AulaVideo): Promise<ResolvedVideo> {
  await using run = await videoRun(await nodeEngine());
  return await resolveChapters(resolveVideo(video, EN));
}
