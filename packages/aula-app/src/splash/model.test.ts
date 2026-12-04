import { expect, test } from "vitest";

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

const started: SplashState = { ...START, app: true };

test("before the script runs, only the app loads", () => {
  expect(rows(START).map(({ name, mode, detail }) => [name, mode, detail])).toEqual([
    ["app", "loading", "Loading…"],
    ["engine", "waiting", "Waiting"],
    ["videos", "waiting", "Waiting"],
    ["voice", "waiting", "Waiting"],
  ]);
  expect(status(START)).toBe("Loading aula…");
  expect(progress(START)).toBe(0);
});

const detail = (state: SplashState): string | undefined => rows(state)[1]?.detail;

test("the engine row goes through esbuild, the engine and the project", () => {
  expect(detail(started)).toBe("Loading esbuild…");
  expect(detail(withEngine(started, "engine"))).toBe("Loading the engine…");
  expect(detail(withEngine(started, "project"))).toBe("Loading the project…");
  const done = withEngine(started, "done");
  expect(rows(done)[1]).toMatchObject({ mode: "done", detail: "Ready" });
});

test("a stage never goes back", () => {
  const far = withEngine(started, "project");
  expect(withEngine(far, "esbuild").engine).toBe("project");
  const voice = withVoice(started, "start");
  expect(withVoice(voice, "download", 5, 10)).toBe(voice);
  expect(withVoice(withVoice(started, "download", 8, 10), "download", 3, 10).received).toBe(8);
});

test("the videos row counts the videos", () => {
  expect(rows(withVideos(started, 3))[2]).toMatchObject({ mode: "done", detail: "3 videos" });
  expect(rows(withVideos(started, 1))[2]?.detail).toBe("1 video");
  expect(rows(started)[2]).toMatchObject({ mode: "loading", detail: "Loading the list…" });
});

test("the voice row shows the download in megabytes", () => {
  expect(rows(withVoice(started, "download"))[3]).toMatchObject({ mode: "loading", detail: "Downloading…" });
  expect(rows(withVoice(started, "download", 5_300_000, 33_228_000))[3]?.detail).toBe("Downloading… 5.3 of 33 MB");
  expect(rows(withVoice(started, "download", 12_000_000))[3]?.detail).toBe("Downloading… 12 MB");
  expect(rows(withVoice(started, "downloaded", 33_228_000, 33_228_000))[3]).toMatchObject({
    mode: "loading",
    detail: "Downloaded",
  });
  expect(rows(withVoice(started, "start"))[3]?.detail).toBe("Starting…");
  expect(rows(withVoice(started, "done"))[3]).toMatchObject({ mode: "done", detail: "Ready" });
  expect(megabytes(1_049_000)).toBe("1.0");
  expect(megabytes(9_960_000)).toBe("10.0");
});

test("a download that is longer than its length does not show more than the length", () => {
  expect(rows(withVoice(started, "download", 40_000_000, 33_000_000))[3]?.detail).toBe("Downloading… 33 of 33 MB");
  expect(progress(withVoice(started, "download", 40_000_000, 33_000_000))).toBeLessThanOrEqual(1);
});

test("the status line follows the load, and the bar fills as it goes", () => {
  const states: SplashState[] = [
    START,
    started,
    withEngine(started, "done"),
    withVideos(withEngine(started, "done"), 3),
    withVoice(withVideos(withEngine(started, "done"), 3), "download", 10, 20),
    withVoice(withVideos(withEngine(started, "done"), 3), "done"),
  ];
  expect(states.map(status)).toEqual([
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
