// The states of the loading splash, in the order of a cold start, each built from the splash's
// own model (aula-app/src/splash/model.ts) as the page builds it: the page's script starts, the
// voice downloads while the engine loads, the engine runs the project, the page lists the videos,
// and the voice starts. The numbers are the longest that the rows show: the voice's real weight
// file, in tenths of a MB of three digits.
import { AULA_VOICE_WEIGHTS } from "@beff/aula-narration";

import { START, type SplashState, withEngine, withVideos, withVoice } from "../../../aula-app/src/splash/model.ts";

const TOTAL = AULA_VOICE_WEIGHTS.bytes;
const MB = 1024 * 1024;

const started: SplashState = { ...START, app: true };
const engineDownloading = withVoice(started, "download", 12.4 * MB, TOTAL);
const engineProject = withEngine(engineDownloading, "project");
const engineReady = withEngine(engineProject, "done");
const videosCounted = withVideos(engineReady, 12);
const voiceDownloading = withVoice(videosCounted, "download", TOTAL - 0.1 * MB, TOTAL);
const voiceDownloaded = withVoice(voiceDownloading, "downloaded", TOTAL, TOTAL);
const voiceStarting = withVoice(voiceDownloaded, "start", 0, null);
const voiceReady = withVoice(voiceStarting, "done", 0, null);

/** The names of the states of the splash, in order. `done` is the last state, ended: the splash
 * fades out. `failed` is a script of the page that did not load, before the page's script
 * started: the splash's inline script marks it (`splashScript` of markup.ts). */
export const STATE_NAMES = [
  "start",
  "engine downloading",
  "engine runs the project",
  "engine ready",
  "videos counted",
  "voice downloading",
  "voice downloaded",
  "voice starting",
  "voice ready",
  "done",
  "failed",
] as const;

export type SplashStateName = (typeof STATE_NAMES)[number];

/** The model's state of each state of the splash. */
export const SPLASH_STATES: Readonly<Record<SplashStateName, SplashState>> = {
  start: START,
  "engine downloading": engineDownloading,
  "engine runs the project": engineProject,
  "engine ready": engineReady,
  "videos counted": videosCounted,
  "voice downloading": voiceDownloading,
  "voice downloaded": voiceDownloaded,
  "voice starting": voiceStarting,
  "voice ready": voiceReady,
  done: voiceReady,
  failed: START,
};
