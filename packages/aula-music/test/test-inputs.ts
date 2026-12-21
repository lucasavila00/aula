// The inputs of a test run (#1461): an English repository with no repository theme.
import {
  type AulaVideo,
  resolveChapters,
  resolveVideo,
  type ResolvedVideo,
  type VideoInputs,
  videoRun,
} from "@beff/aula";
import { nodeEngine } from "@beff/aula/node";

/** The inputs of an English repository with no `aula.json` theme. */
const EN: VideoInputs = {
  repositoryTheme: {},
  language: "en",
  warningsAreErrors: false,
};

/** `video` alone, resolved for `EN` in an aula run, with its chapters. */
export async function resolvedVideo(video: AulaVideo): Promise<ResolvedVideo> {
  await using _run = await videoRun(await nodeEngine());
  return await resolveChapters(resolveVideo(video, EN));
}
