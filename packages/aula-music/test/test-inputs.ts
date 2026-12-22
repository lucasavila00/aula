// The inputs of a test run (#1461): an English repository with no repository theme.
import {
  type AulaVideo,
  resolveChapters,
  resolveVideo,
  type ResolvedVideo,
  type VideoInputs,
  videoRun,
} from "@beff/aula";
import { pageEngine } from "aula-engine/test";

/** The inputs of an English repository with no `aula.json` theme. */
const EN: VideoInputs = {
  repositoryTheme: {},
  language: "en",
  warningsAreErrors: false,
};

/** `video` alone, resolved for `EN` in an aula run, with its chapters. */
export async function resolvedVideo(video: AulaVideo): Promise<ResolvedVideo> {
  await using _run = await videoRun(await pageEngine());
  return await resolveChapters(resolveVideo(video, EN));
}
