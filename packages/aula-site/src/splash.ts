// What the loading splash says (markup.ts has its HTML, splash.ts draws this into it): the state of
// the four loads of a cold start, as plain data, and the text, the rows and the progress that
// follow from it. A state only moves forward: a message that comes late, or a second load of the
// projects after an edit, never takes a stage back.

import { fill, plural, type UiStrings } from "./ui-catalog/index.ts";

/** `bytes` in MB (1024² bytes), with one decimal, as the engine writes the size of a file in the
 * messages of `aula check` (`megabytes` of crates/aula-media): the page draws the splash before
 * the engine loads. */
export const megabytes = (bytes: number): string => (bytes / (1024 * 1024)).toFixed(1);

/** The stages of the engine row, in order. `engine`: the engine's WebAssembly loads; `project`:
 * the project's code runs. */
const ENGINE_PHASES = ["engine", "project", "done"] as const;
export type EnginePhase = (typeof ENGINE_PHASES)[number];

/** The stages of the voice row, in order. `waiting`: the page's script has not started the load;
 * `download`: the weight file arrives (the page's download starts in the HTML, in parallel with
 * the engine); `downloaded`: it is here, and the narrator worker, which starts after the engine
 * and the projects are loaded, has not taken it yet; `start`: the model and its first clock and
 * speech run. */
const VOICE_PHASES = ["waiting", "download", "downloaded", "start", "done"] as const;
export type VoicePhase = (typeof VOICE_PHASES)[number];

export interface SplashState {
  /** The page's script has run. */
  app: boolean;
  engine: EnginePhase;
  /** The count of videos that the page lists, or null before the list. */
  videos: number | null | undefined;
  voice: VoicePhase;
  /** The bytes of the weight file that arrived, and its length (null when it is unknown). */
  received: number;
  total: number | null | undefined;
}

export const START: SplashState = {
  app: false,
  engine: "engine",
  videos: null,
  voice: "waiting",
  received: 0,
  total: null,
};

type RowName = "app" | "engine" | "videos" | "voice";

export interface Row {
  name: RowName;
  label: string;
  mode: "waiting" | "loading" | "done";
  detail: string;
}

const voiceDetail = (state: SplashState, strings: UiStrings): string => {
  const splash = strings.splash;
  if (state.voice === "waiting") return splash.waiting;
  if (state.voice === "downloaded") return splash.downloaded;
  if (state.voice === "start") return splash.starting;
  if (state.voice === "done") return splash.ready;
  if (state.total == null)
    return state.received === 0
      ? splash.downloading
      : fill(splash.downloadingReceived, { mb: megabytes(state.received) });
  return fill(splash.downloadingOf, {
    received: megabytes(Math.min(state.received, state.total)),
    total: megabytes(state.total),
  });
};

/** The four rows of the splash, in order, in the language of `text` (#1459). */
export function rows(state: SplashState, strings: UiStrings): Row[] {
  const splash = strings.splash;
  const engineDetail: Record<EnginePhase, string> = {
    engine: splash.loadingEngine,
    project: splash.loadingProject,
    done: splash.ready,
  };
  const videos = state.videos;
  return [
    {
      name: "app",
      label: splash.appRow,
      mode: state.app ? "done" : "loading",
      detail: state.app ? splash.ready : splash.loadingRow,
    },
    {
      name: "engine",
      label: splash.engineRow,
      mode: !state.app ? "waiting" : state.engine === "done" ? "done" : "loading",
      detail: state.app ? engineDetail[state.engine] : splash.waiting,
    },
    {
      name: "videos",
      label: splash.videosRow,
      mode: videos != null ? "done" : state.app ? "loading" : "waiting",
      detail:
        videos != null
          ? fill(plural(splash.videosCount, videos, strings.language), { count: videos })
          : state.app
            ? splash.loadingList
            : splash.waiting,
    },
    {
      name: "voice",
      label: splash.voiceRow,
      mode: state.voice === "waiting" ? "waiting" : state.voice === "done" ? "done" : "loading",
      detail: voiceDetail(state, strings),
    },
  ];
}

/** The line above the rows: what the page waits for now, in the language of `text` (#1459). */
export function status(state: SplashState, strings: UiStrings): string {
  const splash = strings.splash;
  if (!state.app) return splash.loadingAula;
  if (state.engine !== "done") return splash.loadingEngine;
  if (state.videos == null) return splash.loadingVideos;
  if (state.voice !== "done") return splash.loadingVoice;
  return splash.drawingFirst;
}

/** The weight of each load in the bar. The downloads are most of the wait: the voice's weight
 * file and the engine. */
const WEIGHTS = { app: 0.05, engine: 0.4, videos: 0.05, voice: 0.5 } as const;

const ENGINE_SHARE: Record<EnginePhase, number> = { engine: 0, project: 0.8, done: 1 };

/** The bar's fill, from 0 to 1. */
export function progress(state: SplashState): number {
  const download = state.total == null || state.total <= 0 ? 0 : Math.min(state.received / state.total, 1);
  const voice = { waiting: 0, download: 0.9 * download, downloaded: 0.9, start: 0.95, done: 1 }[state.voice];
  const sum =
    WEIGHTS.app * (state.app ? 1 : 0) +
    WEIGHTS.engine * ENGINE_SHARE[state.engine] +
    WEIGHTS.videos * (state.videos == null ? 0 : 1) +
    WEIGHTS.voice * voice;
  return Math.min(Math.max(sum, 0), 1);
}

const later = <T extends string>(order: readonly T[], from: T, to: T): T =>
  order.indexOf(to) > order.indexOf(from) ? to : from;

/** The state after the engine reaches `phase` (never earlier than it was). */
export function withEngine(state: SplashState, phase: EnginePhase): SplashState {
  return { ...state, engine: later(ENGINE_PHASES, state.engine, phase) };
}

/** The state after the page lists `count` videos. */
export function withVideos(state: SplashState, count: number): SplashState {
  return { ...state, videos: count };
}

/** The state after the narrator worker reports `phase`, with the bytes of its download. */
export function withVoice(
  state: SplashState,
  phase: VoicePhase,
  received: number,
  total: number | null | undefined,
): SplashState {
  const voice = later(VOICE_PHASES, state.voice, phase);
  if (voice !== phase) return state;
  return { ...state, voice, received: Math.max(received, state.received), total: total ?? state.total };
}
