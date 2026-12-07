import { describe, expect, test } from "vitest";

import type { BuildState } from "@beff/aula-project";

import { type BuildWorker, buildClient } from "./client.ts";
import { lottieParts } from "./lottie-parts.ts";
import type { ChapterMessage, FromBuild } from "./protocol.ts";

/** True for the page's listener of the messages: a function that takes a message. */
const onMessage = (listener: unknown): listener is (event: { data: FromBuild }) => void =>
  typeof listener === "function";

/** A fake worker: the test sends its messages to the page. */
function setup() {
  const listeners: ((event: { data: FromBuild }) => void)[] = [];
  const worker: BuildWorker = {
    postMessage: () => undefined,
    addEventListener: (type: string, listener: (event: never) => void) => {
      // The test sends no error.
      if (type === "message" && onMessage(listener)) listeners.push(listener);
    },
    terminate: () => undefined,
  };
  const client = buildClient(
    worker,
    () => null,
    () => Promise.resolve(),
    () => undefined,
    () => undefined,
  );
  const states: BuildState[] = [];
  client.build.watch("demo", { changed: (state) => states.push(state) });
  /** Sends a state of watch 1 with `chapters`, and waits for the page to take it. */
  const send = async (chapters: [number, ChapterMessage | undefined][]): Promise<BuildState | undefined> => {
    const state = { building: true, timeline: [], duration: 0, errors: [], assets: true };
    const data: FromBuild = { kind: "state", watch: 1, state, count: 1, chapters };
    for (const listener of listeners) listener({ data });
    for (let i = 0; i < 20; i++) await Promise.resolve();
    return states.at(-1);
  };
  return { send };
}

/** A chapter as the worker posts it. */
const message = (lottie: string[] | null, sound: ChapterMessage["sound"]): ChapterMessage => ({
  lottie,
  sound,
  rate: 10,
  length: 2,
  cues: [{ at: 0, length: 2, spoken: sound !== undefined }],
  embeds: [],
  captions: [],
});

describe("the page's side of the build", () => {
  test("a chapter keeps its animation and its audio until the worker sends new ones", async () => {
    const { send } = setup();
    const parts = lottieParts({ fr: 60, layers: [] });
    const first = await send([[0, message(parts, undefined)]]);
    const animation = first?.chapters[0]?.animation;
    expect(animation).toMatchObject({ fr: 60 });
    expect(first?.chapters[0]?.sound).toBeUndefined();
    // The audio of the chapter comes: the same animation.
    const audio = new Float32Array([0.5, 0.5]);
    const second = await send([[0, message(null, audio)]]);
    expect(second?.chapters[0]?.animation).toBe(animation);
    expect(second?.chapters[0]?.sound).toBe(audio);
    // A new picture with the same audio: the page keeps the samples that it has.
    const third = await send([[0, message(lottieParts({ fr: 30, layers: [] }), "kept")]]);
    expect(third?.chapters[0]?.animation).toMatchObject({ fr: 30 });
    expect(third?.chapters[0]?.sound).toBe(audio);
  });
});
