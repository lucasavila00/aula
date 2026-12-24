import type { SceneFile } from "aula-engine";
import { describe, expect, test } from "vitest";

import type { BuildState } from "aula-project";

import { type BuildPort, buildClient } from "../../src/build/client.ts";
import type { ChapterMessage, FromBuild } from "../../src/build/protocol.ts";

/** True for the page's listener of the messages: a function that takes a message. */
const onMessage = (listener: unknown): listener is (event: { data: FromBuild }) => void =>
  typeof listener === "function";

/** A fake worker: the test sends its messages to the page. */
function setup() {
  const listeners: ((event: { data: FromBuild }) => void)[] = [];
  const worker: BuildPort = {
    postMessage: () => undefined,
    addEventListener: (_type: string, listener: (event: never) => void) => {
      if (onMessage(listener)) listeners.push(listener);
    },
    start: () => undefined,
    close: () => undefined,
  };
  const client = buildClient(
    worker,
    () => null,
    () => undefined,
  );
  const states: BuildState[] = [];
  client.build.watch("demo", { changed: (state) => states.push(state) });
  /** Sends a state of watch 1 with `chapters`, and waits for the page to take it. */
  const send = async (
    chapters: [number, ChapterMessage | undefined | null][],
  ): Promise<BuildState | undefined | null> => {
    const state = {
      building: true,
      place: { chapter: 0, seconds: 0 },
      video: { sampleRate: 10, end: { sample: 0, seconds: 0 }, chapters: [], outlines: new Int32Array() },
      timeline: [],
      duration: 0,
      soundStarts: [],
      errors: [],
      stems: null,
      voice: "aula/george" as const,
      speed: 1,
      theme: null,
      speeches: [],
      texts: [],
      paragraphs: [],
      markdown: "",
    };
    const data: FromBuild = { kind: "state", watch: 1, state, count: 1, pieces: null, chapters };
    for (const listener of listeners) listener({ data });
    for (let i = 0; i < 20; i++) await Promise.resolve();
    return states.at(-1);
  };
  return { send };
}

/** A scene of one byte. */
const sceneOf = (byte: number): SceneFile => ({ bytes: new Uint8Array([byte]), pictures: [] });

/** A chapter as the worker posts it. */
const message = (scene: SceneFile | null | undefined, sound: ChapterMessage["sound"]): ChapterMessage => ({
  scene,
  width: 854,
  height: 480,
  sound,
  soundRate: 10,
  cues: [{ spoken: sound != null, sentences: 1 }],
  background: "#000000",
  stale: false,
});

describe("the page's side of the build", () => {
  test("a chapter keeps its scene and its audio until the worker sends new ones", async () => {
    const { send } = setup();
    const first = await send([[0, message(sceneOf(1), undefined)]]);
    const scene = first?.chapters[0]?.scene;
    expect(scene).toEqual(sceneOf(1));
    expect(first?.chapters[0]?.sound).toBeUndefined();
    // The audio of the chapter comes: the same scene.
    const audio = new Float32Array([0.5, 0.5]);
    const second = await send([[0, message(null, audio)]]);
    expect(second?.chapters[0]?.scene).toBe(scene);
    expect(second?.chapters[0]?.sound).toBe(audio);
    // A new picture with the same audio: the page keeps the samples that it has.
    const third = await send([[0, message(sceneOf(2), "kept")]]);
    expect(third?.chapters[0]?.scene).toEqual(sceneOf(2));
    expect(third?.chapters[0]?.sound).toBe(audio);
  });
});
