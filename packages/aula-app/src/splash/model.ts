// What the loading splash says (markup.ts has its HTML, splash.ts draws this into it): the state of
// the four loads of a cold start, as plain data, and the text, the rows and the progress that
// follow from it. A state only moves forward: a message that comes late, or a second load of the
// projects after an edit, never takes a stage back.

/** The stages of the engine row, in order. `esbuild`: the bundler's WebAssembly loads; `engine`:
 * the engine's WebAssembly loads; `project`: the project's code is bundled and run. */
const ENGINE_PHASES = ["esbuild", "engine", "project", "done"] as const;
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
  videos: number | null;
  voice: VoicePhase;
  /** The bytes of the weight file that arrived, and its length (null when it is unknown). */
  received: number;
  total: number | null;
}

export const START: SplashState = {
  app: false,
  engine: "esbuild",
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

/** `bytes` in megabytes, with one decimal under 10 MB: `3.4`, `12`. */
export function megabytes(bytes: number): string {
  const mb = bytes / 1_000_000;
  return mb < 10 ? mb.toFixed(1) : String(Math.round(mb));
}

const voiceDetail = (state: SplashState): string => {
  if (state.voice === "waiting") return "Waiting";
  if (state.voice === "downloaded") return "Downloaded";
  if (state.voice === "start") return "Starting…";
  if (state.voice === "done") return "Ready";
  if (state.total === null)
    return state.received === 0 ? "Downloading…" : `Downloading… ${megabytes(state.received)} MB`;
  return `Downloading… ${megabytes(Math.min(state.received, state.total))} of ${megabytes(state.total)} MB`;
};

const engineDetail: Record<EnginePhase, string> = {
  esbuild: "Loading esbuild…",
  engine: "Loading the engine…",
  project: "Loading the project…",
  done: "Ready",
};

/** The four rows of the splash, in order. */
export function rows(state: SplashState): Row[] {
  const videos = state.videos;
  return [
    { name: "app", label: "App", mode: state.app ? "done" : "loading", detail: state.app ? "Ready" : "Loading…" },
    {
      name: "engine",
      label: "Engine",
      mode: !state.app ? "waiting" : state.engine === "done" ? "done" : "loading",
      detail: state.app ? engineDetail[state.engine] : "Waiting",
    },
    {
      name: "videos",
      label: "Videos",
      mode: videos !== null ? "done" : state.app ? "loading" : "waiting",
      detail:
        videos !== null
          ? videos === 1
            ? "1 video"
            : `${String(videos)} videos`
          : state.app
            ? "Loading the list…"
            : "Waiting",
    },
    {
      name: "voice",
      label: "Voice",
      mode: state.voice === "waiting" ? "waiting" : state.voice === "done" ? "done" : "loading",
      detail: voiceDetail(state),
    },
  ];
}

/** The line above the rows: what the page waits for now. */
export function status(state: SplashState): string {
  if (!state.app) return "Loading aula…";
  if (state.engine !== "done") return "Loading the engine…";
  if (state.videos === null) return "Loading the videos…";
  if (state.voice !== "done") return "Loading the voice…";
  return "Drawing the first video…";
}

/** The weight of each load in the bar. The downloads are most of the wait: the voice's weight
 * file, the engine and esbuild. */
const WEIGHTS = { app: 0.05, engine: 0.4, videos: 0.05, voice: 0.5 } as const;

const ENGINE_SHARE: Record<EnginePhase, number> = { esbuild: 0, engine: 0.3, project: 0.8, done: 1 };

/** The bar's fill, from 0 to 1. */
export function progress(state: SplashState): number {
  const download = state.total === null || state.total <= 0 ? 0 : Math.min(state.received / state.total, 1);
  const voice = { waiting: 0, download: 0.9 * download, downloaded: 0.9, start: 0.95, done: 1 }[state.voice];
  const sum =
    WEIGHTS.app * (state.app ? 1 : 0) +
    WEIGHTS.engine * ENGINE_SHARE[state.engine] +
    WEIGHTS.videos * (state.videos === null ? 0 : 1) +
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
  received = 0,
  total: number | null = null,
): SplashState {
  const voice = later(VOICE_PHASES, state.voice, phase);
  if (voice !== phase) return state;
  return { ...state, voice, received: Math.max(received, state.received), total: total ?? state.total };
}
