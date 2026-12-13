import { MAX_CLIP_BYTES, megabytes as coreMegabytes, probeMedia } from "@beff/aula-core/run";
import { expect, test } from "vitest";

import { uiStrings } from "@beff/aula-video";

import {
  megabytes,
  progress,
  rows,
  START,
  status,
  withEngine,
  withVideos,
  withVoice,
  type SplashState,
} from "./model.ts";

const PORTUGUESE = uiStrings("pt-BR");

const started: SplashState = { ...START, app: true };

test("before the script runs, only the app loads", () => {
  expect(rows(START, uiStrings("en")).map(({ name, mode, detail }) => [name, mode, detail])).toEqual([
    ["app", "loading", "Loading…"],
    ["engine", "waiting", "Waiting"],
    ["videos", "waiting", "Waiting"],
    ["voice", "waiting", "Waiting"],
  ]);
  expect(status(START, uiStrings("en"))).toBe("Loading aula…");
  expect(progress(START)).toBe(0);
});

const detail = (state: SplashState): string | undefined | null => rows(state, uiStrings("en"))[1]?.detail;

test("the engine row goes through the engine and the project", () => {
  expect(detail(started)).toBe("Loading the engine…");
  expect(detail(withEngine(started, "project"))).toBe("Loading the project…");
  const done = withEngine(started, "done");
  expect(rows(done, uiStrings("en"))[1]).toMatchObject({ mode: "done", detail: "Ready" });
});

test("a stage never goes back", () => {
  const far = withEngine(started, "project");
  expect(withEngine(far, "engine").engine).toBe("project");
  const voice = withVoice(started, "start", 0, null);
  expect(withVoice(voice, "download", 5, 10)).toBe(voice);
  expect(withVoice(withVoice(started, "download", 8, 10), "download", 3, 10).received).toBe(8);
});

test("the videos row counts the videos", () => {
  expect(rows(withVideos(started, 3), uiStrings("en"))[2]).toMatchObject({ mode: "done", detail: "3 videos" });
  expect(rows(withVideos(started, 1), uiStrings("en"))[2]?.detail).toBe("1 video");
  expect(rows(started, uiStrings("en"))[2]).toMatchObject({ mode: "loading", detail: "Loading the list…" });
});

test("the voice row shows the download in megabytes", () => {
  expect(rows(withVoice(started, "download", 0, null), uiStrings("en"))[3]).toMatchObject({ mode: "loading", detail: "Downloading…" });
  expect(rows(withVoice(started, "download", 5_300_000, 33_228_000), uiStrings("en"))[3]?.detail).toBe("Downloading… 5.1 of 31.7 MB");
  expect(rows(withVoice(started, "download", 12_000_000, null), uiStrings("en"))[3]?.detail).toBe("Downloading… 11.4 MB");
  expect(rows(withVoice(started, "downloaded", 33_228_000, 33_228_000), uiStrings("en"))[3]).toMatchObject({
    mode: "loading",
    detail: "Downloaded",
  });
  expect(rows(withVoice(started, "start", 0, null), uiStrings("en"))[3]?.detail).toBe("Starting…");
  expect(rows(withVoice(started, "done", 0, null), uiStrings("en"))[3]).toMatchObject({ mode: "done", detail: "Ready" });
  // 1024² bytes is 1 MB (#1270): 1_049_000 bytes is 1.0 MB, as the CLI counts it.
  expect(megabytes(1024 * 1024)).toBe("1.0");
  expect(megabytes(1_049_000)).toBe("1.0");
  expect(megabytes(9_960_000)).toBe("9.5");
});

test("the splash and the CLI show the same MB for a file of one size (#1270)", () => {
  // One function (@beff/aula-core/run), so the splash and the messages of `aula check` agree.
  expect(megabytes(33_228_000)).toBe(coreMegabytes(33_228_000));
  const size = MAX_CLIP_BYTES + 5 * 1024 * 1024;
  const problem = probeMedia({ size, read: () => new Uint8Array() });
  expect(problem).toBe(`is ${megabytes(size)} MB, and the limit is ${megabytes(MAX_CLIP_BYTES)} MB`);
  expect(problem).toContain("the limit is 50.0 MB");
});

test("a download that is longer than its length does not show more than the length", () => {
  expect(rows(withVoice(started, "download", 40_000_000, 33_000_000), uiStrings("en"))[3]?.detail).toBe("Downloading… 31.5 of 31.5 MB");
  expect(progress(withVoice(started, "download", 40_000_000, 33_000_000))).toBeLessThanOrEqual(1);
});

test("the status line follows the load, and the bar fills as it goes", () => {
  const states: SplashState[] = [
    START,
    started,
    withEngine(started, "done"),
    withVideos(withEngine(started, "done"), 3),
    withVoice(withVideos(withEngine(started, "done"), 3), "download", 10, 20),
    withVoice(withVideos(withEngine(started, "done"), 3), "done", 0, null),
  ];
  expect(states.map((state) => status(state, uiStrings("en")))).toEqual([
    "Loading aula…",
    "Loading the engine…",
    "Loading the videos…",
    "Loading the voice…",
    "Loading the voice…",
    "Drawing the first video…",
  ]);
  const fills = states.map(progress);
  expect(fills).toEqual([...fills].toSorted((a, b) => a - b));
  expect(fills.at(-1)).toBeCloseTo(1, 5);
  expect(fills.every((fill) => fill >= 0 && fill <= 1)).toBe(true);
});

test("in Portuguese (#1459), the rows and the status line say the same loads in Portuguese", () => {
  expect(rows(START, PORTUGUESE).map((row) => [row.name, row.mode, row.detail])).toEqual([
    ["app", "loading", "Carregando…"],
    ["engine", "waiting", "Aguardando"],
    ["videos", "waiting", "Aguardando"],
    ["voice", "waiting", "Aguardando"],
  ]);
  expect(rows(START, PORTUGUESE).map((row) => row.label)).toEqual(["Aplicativo", "Mecanismo", "Vídeos", "Voz"]);
  expect(status(START, PORTUGUESE)).toBe("Carregando o aula…");
  expect(status(started, PORTUGUESE)).toBe("Carregando o mecanismo…");
  expect(rows(withVoice(started, "download", 5_300_000, 33_228_000), PORTUGUESE)[3]?.detail).toBe(
    "Baixando… 5.1 de 31.7 MB",
  );
  expect(rows(withVideos(started, 3), PORTUGUESE)[2]?.detail).toBe("3 vídeos");
  expect(rows(withVideos(started, 1), PORTUGUESE)[2]?.detail).toBe("1 vídeo");
});
