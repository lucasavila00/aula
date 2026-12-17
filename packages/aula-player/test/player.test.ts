import { Capabilities } from "@beff/diy";
import { describe, expect, test } from "vitest";

import { type BuildState, type BuiltChapter, PAGE_DATA_ID, type Place, uiStrings } from "aula-site";
import { type CaptionBlock, type Diagnostic, memoryStorage, type RunStorageCapability } from "aula-engine";
import type { ClockCapability, HttpCapability, LogCapability } from "aula-engine/capability";
import { NOT_LISTED_CODE } from "aula-project";
import type { ChapterMessage, FromBuild, ToBuild } from "../src/build/protocol.ts";
import type {
  AudioCapability,
  DocumentCapability,
  FilesCapability,
  PageAssetsCapability,
  PageCapability,
  PageNarratorCapability,
  SettingsCapability,
  ThreadCapability,
} from "../src/capabilities.ts";
import { type Clip, createPlayer, type Moment, type View } from "../src/player.ts";
import { FADE, type FromProcessor, type ToProcessor, Transport } from "../src/worklet.ts";
import { videoRun } from "@beff/aula";
import { nodeEngine } from "@beff/aula/node";

/** A part of the page that the player does not use. */
const unused = (): never => {
  throw new Error("the player used a part of the page that it does not use");
};

/** A message channel whose ports give each message to the other port at once. */
function syncChannel(): MessageChannel {
  const listeners: ((event: MessageEvent) => void)[][] = [[], []];
  const port = (mine: 0 | 1) => ({
    postMessage: (data: unknown): void => {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the listeners read only `data`
      for (const listener of listeners[1 - mine] ?? []) listener({ data } as MessageEvent);
    },
    addEventListener: (_type: "message", listener: (event: MessageEvent) => void): void => {
      listeners[mine]?.push(listener);
    },
    start: () => undefined,
    close: () => undefined,
  });
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the page uses only these members of the ports
  return { port1: port(0), port2: port(1) } as unknown as MessageChannel;
}

/** A worker thread that never answers: the build of the test answers on its port instead. */
const silentWorker = (): Worker =>
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the pool uses only these members of a Worker
  ({
    postMessage: () => undefined,
    addEventListener: () => undefined,
    terminate: () => undefined,
  }) as unknown as Worker;

/** A document with only the page's data of an English site. */
const pageDocument = {
  baseURI: "https://host.example/site/",
  getElementById: (id: string) =>
    id === PAGE_DATA_ID
      ? { textContent: JSON.stringify({ bundle: "bundle.json", weights: "aula-voice.avw", language: "en" }) }
      : null,
};

/** The output rate of the fake audio: 1000 samples a second. */
const OUT = 1000;
/** The rate of the fake build's mix: the output rate, as the build mixes each chapter at the rate
 * of the context (#1110), so the processor plays the samples as they are. */
const MIX = OUT;

/** One cue of a drawn chapter, at 10 samples a second: its start and its length in seconds,
 * whether it is spoken, and the version of its sound (an edit makes a new one). */
interface CueSpec {
  at: number;
  length: number;
  spoken: boolean;
  /** The sentences of its text: 1 by default. */
  sentences?: number | null | undefined;
  version?: number | null | undefined;
}
/** A drawn chapter: its length in seconds, its cues, and the version of its picture. Its audio is
 * one buffer (the engine's mix): a new one for each new set of spoken cues and versions. */
interface Part {
  length: number;
  cues: CueSpec[];
  picture?: number | null | undefined;
  /** Seconds of audio after the end of the chapter (the crossfade of the music). */
  tail?: number | null | undefined;
  /** False while the stems of the music load: the chapter has no audio. */
  audio?: boolean | null | undefined;
  /** The clips of its `embed` items: start and length in seconds, and the file. */
  clips?: { at: number; seconds: number; path: string }[] | null | undefined;
  /** The level of its music, under the cues and in its tail. */
  music?: number | null | undefined;
  /** A drawing of the voice before a change: its picture, with no audio. */
  stale?: boolean | null | undefined;
  /** Its captions, in chapter-local seconds. */
  captions?: LocalBlock[] | null | undefined;
}

/** A caption block in chapter-local seconds, with the start of each word (none: an estimate). */
interface LocalBlock {
  start: number;
  end: number;
  lines: string[];
  words: { text: string; start?: number | null | undefined }[];
}

/** The time of video second `seconds` at the rate of the mix. */
const videoTime = (seconds: number) => ({ sample: Math.round(MIX * seconds), seconds });

/** `blocks` as the video timeline has them: in video seconds, for a chapter that starts at
 * `start`. */
const videoBlocks = (blocks: readonly LocalBlock[], start: number): CaptionBlock[] =>
  blocks.map((b) => ({
    start: videoTime(start + b.start),
    end: videoTime(start + b.end),
    from: Math.round(b.start * 60),
    to: Math.round(b.end * 60),
    lines: b.lines,
    words: b.words.map((w) => ({ text: w.text, ...(w.start == null ? {} : { start: videoTime(start + w.start) }) })),
  }));
/** A chapter of `seconds` with one spoken cue over all of it, with version `version` of its sound
 * and picture. */
const done = (seconds: number, version: number): Part => ({
  length: seconds,
  cues: [{ at: 0, length: seconds, spoken: true, version }],
  picture: version,
});

/** `part` drawn on the clocks of the voice before a change: its picture, with no sound. */
const stale = (part: Part): Part => ({ ...part, cues: part.cues.map((c) => ({ ...c, spoken: false })), stale: true });

/** A chapter of 4 s: a cue of 0.5 s, then a cue of 3.5 s; each spoken or not. */
const twoCues = (first: boolean, second: boolean): Part => ({
  length: 4,
  cues: [
    { at: 0, length: 0.5, spoken: first },
    { at: 0.5, length: 3.5, spoken: second },
  ],
});

/** A chapter of 4 s with four cues of 1 s: the first `spoken` of them are spoken. */
const quarters = (spoken: number): Part => ({
  length: 4,
  cues: [0, 1, 2, 3].map((at) => ({ at, length: 1, spoken: at < spoken })),
});

/** A chapter of 4 s: a spoken cue of 2 s, then a cue of 2 s, spoken or not. */
const halves = (second: boolean): Part => ({
  length: 4,
  cues: [
    { at: 0, length: 2, spoken: true },
    { at: 2, length: 2, spoken: second },
  ],
});

/** A chapter of 6 s: a spoken cue of 2 s, then a spoken cue of 2 s at second `second`. */
const moved = (second: number): Part => ({
  length: 6,
  cues: [
    { at: 0, length: 2, spoken: true },
    { at: second, length: 2, spoken: true },
  ],
});

/** An error diagnostic of the workspace's code. */
const failure = (message: string): Diagnostic => ({ severity: "error", message, stack: [], related: [] });

/** A fake build, a fake audio clock and a view that records what it shows. */
function setup() {
  /** The build worker's end of the build port, its watch, and the chapters that it sent. */
  let buildPort: MessagePort | null | undefined = null;
  let watch = 0;
  let sentChapters: BuildState["chapters"] = [];
  /** The build's chapter objects: a chapter that did not change is the same object, and so are
   * its samples and its scene. */
  const built = new Map<string, BuiltChapter>();
  const sounds = new Map<string, Float32Array<ArrayBuffer>>();
  const scenes = new Map<string, Uint8Array<ArrayBuffer>>();
  /** Chapter `index` drawn as `part`, with its sound at `speed`: the fake stretch of the build
   * takes every `speed`-th sample of the sound at 1× (each cue has one level). */
  const chapterOf = (index: number, part: Part | null | undefined, speed: number): BuiltChapter | undefined | null => {
    if (part == null) return undefined;
    const key = JSON.stringify([index, part, speed]);
    const old = built.get(key);
    if (old) return old;
    const picture = `${String(index)}:${String(part.picture ?? 0)}`;
    // A stand-in for the bytes of a scene: the player only compares and passes them.
    const scene = scenes.get(picture) ?? new Uint8Array(1);
    scenes.set(picture, scene);
    const cues = part.cues.map((cue) => ({ spoken: cue.spoken, sentences: cue.sentences ?? 1 }));
    const heard = JSON.stringify([index, part.length, part.tail ?? 0, part.cues, part.music ?? 0]);
    // At the output rate (`MIX`), as in a browser: silence, and a level for each spoken cue from its version (an
    // edit makes another sound).
    let sound = sounds.get(heard);
    if (!sound) {
      sound = new Float32Array(Math.round(MIX * (part.length + (part.tail ?? 0)))).fill(part.music ?? 0);
      for (const [i, cue] of part.cues.entries()) {
        if (cue.spoken)
          sound.fill(
            (part.music ?? 0) + 0.1 * (i + 1) + 0.01 * (cue.version ?? 0),
            Math.round(MIX * cue.at),
            Math.round(MIX * (cue.at + cue.length)),
          );
      }
      sounds.set(heard, sound);
    }
    const plain = sound;
    const stretched =
      speed === 1
        ? sound
        : Float32Array.from({ length: Math.ceil(sound.length / speed) }, (_, i) => plain[Math.floor(i * speed)] ?? 0);
    const chapter: BuiltChapter = {
      scene,
      width: 854,
      height: 480,
      soundRate: MIX,
      cues,
      sound: part.audio === false || part.stale ? undefined : stretched,
      background: "#000000",
      stale: part.stale ?? false,
    };
    built.set(key, chapter);
    return chapter;
  };
  const seeks: Place[] = [];
  /** Each time the player told the build that it plays (true) or not (false). */
  const playing: boolean[] = [];
  /** The build's state: each chapter's length, and the chapter when it is drawn (null: not yet). */
  const timeline = (
    lengths: number[],
    parts: (Part | null | undefined)[],
    building: boolean,
    stems: BuildState["stems"],
    speed: number,
  ): BuildState => {
    let at = 0;
    const chapters = lengths.map((length, index) => {
      const start = at;
      at += length;
      return { title: `S${String(index)}`, start };
    });
    // The video timeline of the engine, at the rate of the mix: the cues, the clips and the
    // captions of each drawn chapter after its start.
    const video = {
      sampleRate: MIX,
      end: videoTime(at),
      chapters: chapters.map(({ start }, index) => {
        const part = parts[index];
        return {
          start: videoTime(start),
          end: videoTime(start + (lengths[index] ?? 0)),
          cues: (part?.cues ?? []).map((cue) => ({
            start: videoTime(start + cue.at),
            end: videoTime(start + cue.at + cue.length),
          })),
          clips: (part?.clips ?? []).map(({ at: clip, seconds, path }) => ({
            path,
            kind: "video" as const,
            start: videoTime(start + clip),
            end: videoTime(start + clip + seconds),
          })),
          captions: videoBlocks(part?.captions ?? [], start),
        };
      }),
    };
    return {
      building,
      // The build is at the place that the player gave it last.
      place: seeks.at(-1) ?? { chapter: 0, seconds: 0 },
      video,
      timeline: chapters,
      duration: at,
      soundStarts: chapters.map(({ start }) => Math.round((MIX * start) / speed)),
      errors: [],
      voice: "aula/aula",
      speed,
      theme: null,
      stems,
      warnings: [],
      chapters: lengths.map((_, index) => chapterOf(index, parts[index], speed)),
      speeches: lengths.map(() => null),
      paragraphs: lengths.map(() => []),
    };
  };
  const shown: (number | null | undefined)[] = [];
  /** The frame and the camera frame of each `show`. */
  const frames: number[] = [];
  const cameras: number[] = [];
  const clips: (Clip | null | undefined)[] = [];
  const loads: number[] = [];
  const removed: number[] = [];
  /** The chapters of each `transcript` call, a line for the title of each, then its blocks as
   * "start-end text @word starts". */
  const transcripts: string[][] = [];
  const errors: string[] = [];
  /** The title of the last fail call (above the diagnostics). */
  const fails: string[] = [];
  /** The chapters and the length of each seek bar that the view drew. */
  const bars: { starts: number[]; duration: number }[] = [];
  /** The audio clock: the samples that the worklet made. */
  let made = 0;
  let time = 0;
  /** The clock's state: the browser can stop it. */
  let clock: "running" | "suspended" = "running";
  const listeners: (() => void)[] = [];
  const hearers: ((message: FromProcessor) => void)[] = [];
  /** The starts of the clock that the player asked for. */
  const resumes: number[] = [];
  /** Every message of the page to the worklet, and the messages that the worklet did not take yet:
   * it takes them before each block, as an audio thread does. */
  const sent: ToProcessor[] = [];
  const pending: ToProcessor[] = [];
  /** The worklet: the real processor, on the fake clock. */
  const worklet = new Transport(OUT, {
    postMessage: (message) => {
      for (const hearer of hearers) hearer(message);
    },
  });
  /** Each sample that the worklet made. */
  const out: number[] = [];
  const take = (): void => {
    for (const message of pending.splice(0)) worklet.message(message);
  };
  const audio = {
    time: () => time,
    /** The audio thread renders `seconds` of sound, in blocks of 128 samples. */
    advance: (seconds: number) => {
      if (clock !== "running") return;
      for (let left = Math.round(seconds * OUT); left > 0; left -= 128) {
        take();
        const block = new Float32Array(Math.min(128, left));
        time = (made + block.length) / OUT;
        worklet.render(block, made);
        made += block.length;
        out.push(...block);
      }
      take();
    },
    /** The browser stops or starts the clock. */
    set: (state: "running" | "suspended") => {
      clock = state;
      for (const listener of listeners) listener();
    },
    resumes,
    /** Seconds from the clock to the speaker. */
    latency: 0,
  };
  /** The screen wake lock: true while the player holds it. */
  const wake = { on: false };
  /** Posts `state` to the page as the build worker does: only the chapters that changed, and in
   * them only a new scene and a new audio. */
  const post = (state: BuildState): void => {
    const { chapters, warnings: _warnings, errors: diagnostics, ...rest } = state;
    const changed: [number, ChapterMessage | undefined | null][] = [];
    chapters.forEach((chapter, index) => {
      const old = sentChapters[index];
      if (chapter === old) return;
      if (!chapter) {
        changed.push([index, undefined]);
        return;
      }
      const { scene, sound, ...more } = chapter;
      changed.push([
        index,
        {
          ...more,
          scene: !old || scene !== old.scene ? scene : null,
          sound: sound && old && sound === old.sound ? "kept" : sound,
        },
      ]);
    });
    sentChapters = chapters;
    const message: FromBuild = {
      kind: "state",
      watch,
      state: { ...rest, errors: diagnostics.map((diagnostic) => ({ ...diagnostic, text: diagnostic.message })) },
      count: chapters.length,
      chapters: changed,
    };
    buildPort?.postMessage(message, []);
  };
  /** The build worker's end of each port that the page makes: it answers a watch with a state that
   * builds, and keeps each seek and each play. */
  const channel = (): MessageChannel => {
    const pair = syncChannel();
    pair.port1.addEventListener("message", (event: MessageEvent<ToBuild>) => {
      const message = event.data;
      if (message.kind === "watch") {
        buildPort = pair.port1;
        watch = message.watch;
        sentChapters = [];
        post({ ...timeline([], [], true, null, 1), building: true });
      } else if (message.kind === "seek") seeks.push(message.place);
      else if (message.kind === "playing") playing.push(message.playing);
    });
    return pair;
  };
  const capabilities = Capabilities.create<
    | AudioCapability
    | ClockCapability
    | DocumentCapability
    | FilesCapability
    | HttpCapability
    | LogCapability
    | PageAssetsCapability
    | PageCapability
    | PageNarratorCapability
    | RunStorageCapability
    | SettingsCapability
    | ThreadCapability
  >({
    runStorage: memoryStorage(),
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the page reads only its data and its splash, which it has not
    document: pageDocument as unknown as Document,
    files: { files: () => null },
    settings: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined },
    thread: { start: silentWorker, folder: "https://host.example/site/assets/test/", cores: 2, memory: null },
    narrator: { speak: unused },
    http: unused,
    log: { out: () => undefined, write: () => undefined, err: () => undefined },
    clock: { now: unused, wall: unused, timeout: unused, pause: unused, after: unused },
    assets: { packaged: unused, wasm: unused, hosted: unused, cache: { caches: null, subtle: null } },
    page: {
      channel,
      holdWake: (on) => {
        wake.on = on;
      },
      frame: unused,
      copy: unused,
      reload: unused,
      onError: unused,
      blobUrl: unused,
      dropUrl: unused,
      userAgent: "test",
      isolated: true,
    },
    audio: {
      resume: () => {
        resumes.push(time);
        return Promise.resolve();
      },
      changed: (listener) => {
        listeners.push(listener);
      },
      check: () => undefined,
      rate: () => MIX,
      made: (listener) => {
        listener(MIX);
      },
      now: () => time,
      heard: () => Math.max(0, time - audio.latency),
      running: () => clock === "running",
      send: (message) => {
        sent.push(message);
        pending.push(message);
      },
      listen: (listener) => {
        hearers.push(listener);
      },
      volume: () => undefined,
    },
  });
  const view: View = {
    add: (index) => {
      loads.push(index);
    },
    remove: (index) => {
      removed.push(index);
    },
    embed: (clip) => {
      clips.push(clip);
    },
    show: (index, seconds, camera) => {
      shown.push(index);
      // The frames of a scene at 60 a second, as the render worker finds them.
      frames.push(seconds * 60);
      cameras.push(camera * 60);
    },
    clear: () => undefined,
    chapters: (chapters, duration) => {
      bars.push({ starts: chapters.map((chapter) => chapter.start), duration });
    },
    fail: (message, diagnostics) => {
      if (diagnostics == null) throw new Error(message);
      fails.push(message);
      errors.push(...diagnostics.map((d) => d.message));
    },
    recover: () => {
      fails.length = 0;
      errors.length = 0;
    },
    build: () => undefined,
    paragraphs: () => undefined,
    watched: () => undefined,
    transcript: (chapters) => {
      transcripts.push(
        chapters.flatMap(({ title, start, blocks, timed }) => [
          `# ${title} @${String(start)}`,
          ...blocks.map((b) =>
            timed
              ? `${String(b.start.seconds)}-${String(b.end.seconds)} ${b.lines.join("\n")} @${b.words.map((w) => String(w.start?.seconds)).join(",")}`
              : `untimed ${b.lines.join("\n")}`,
          ),
        ]),
      );
    },
  };
  const player = createPlayer(capabilities, view, uiStrings("en"));
  /** The build's next state. */
  const publish = (state: BuildState): void => {
    post(state);
  };
  /** The position of each play command. */
  const plays = (): number[] => sent.flatMap((m) => (m.kind === "play" ? [m.at] : []));
  /** The audio messages with audio: the first message of a video has none. */
  const audios = (): Extract<ToProcessor, { kind: "audio" }>[] =>
    sent.filter(
      (m): m is Extract<ToProcessor, { kind: "audio" }> =>
        m.kind === "audio" && (m.chapters.length > 0 || m.drop.length > 0),
    );
  /** The sample of the output at audio time `at`. */
  const at = (seconds: number): number => out[Math.round(seconds * OUT)] ?? NaN;
  return {
    player,
    publish,
    timeline,
    seeks,
    playing,
    plays,
    audios,
    out,
    at,
    shown,
    frames,
    cameras,
    audio,
    loads,
    removed,
    errors,
    fails,
    clips,
    wake,
    bars,
    transcripts,
  };
}

/** The largest step between two samples of `values`. */
const largest = (values: readonly number[]): number =>
  values.reduce((most, value, i) => (i === 0 ? 0 : Math.max(most, Math.abs(value - (values[i - 1] ?? 0)))), 0);

/** The output samples of one fade. */
const F = Math.round(FADE * OUT);

/** Each of `values` is close to the same value of `expected`. */
const near = (values: readonly number[], expected: readonly number[]): void => {
  expect(values).toHaveLength(expected.length);
  for (const [i, value] of values.entries()) expect(value).toBeCloseTo(expected[i] ?? NaN, 6);
};

/** A chapter of 4 s with two captions: "<text> one" from 0 to 1.5 s, and "<text> two" from 2 to 4 s. */
const captioned = (text: string): Part => ({
  ...done(4, 0),
  captions: [
    {
      start: 0,
      end: 1.5,
      lines: [`${text} one`],
      words: [
        { text, start: 0 },
        { text: "one", start: 1 },
      ],
    },
    {
      start: 2,
      end: 4,
      lines: [`${text} two`],
      words: [
        { text, start: 2 },
        { text: "two", start: 3 },
      ],
    },
  ],
});

/** The blocks of the engine's estimate of `captioned(text)`: its words have no start. */
const estimated = (text: string): LocalBlock[] =>
  (captioned(text).captions ?? []).map((b) => ({ ...b, words: b.words.map((w) => ({ text: w.text })) }));

describe("the player", () => {
  test("the transcript is every chapter with its title, its start and the text of its blocks; a drawn chapter has its blocks and their words in video seconds, else no times", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, transcripts } = setup();
    // A chapter that is not drawn has the blocks of the engine's estimate.
    const state = (parts: (Part | null | undefined)[]): BuildState => {
      const built = timeline([4, 4], parts, true, null, 1);
      const chapters = built.video.chapters.map((chapter, i) =>
        parts[i]
          ? chapter
          : { ...chapter, captions: videoBlocks(estimated(["A", "B"][i] ?? ""), chapter.start.seconds) },
      );
      return { ...built, video: { ...built.video, chapters } };
    };
    player.choose("a", false);
    // Before any drawing, each chapter has its text and no times.
    publish(state([null, null]));
    expect(transcripts.at(-1)).toEqual([
      "# S0 @0",
      "untimed A one",
      "untimed A two",
      "# S1 @4",
      "untimed B one",
      "untimed B two",
    ]);
    publish(state([captioned("A"), null]));
    expect(transcripts.at(-1)).toEqual([
      "# S0 @0",
      "0-1.5 A one @0,1",
      "2-4 A two @2,3",
      "# S1 @4",
      "untimed B one",
      "untimed B two",
    ]);
    publish(state([captioned("A"), captioned("B")]));
    expect(transcripts.at(-1)).toEqual([
      "# S0 @0",
      "0-1.5 A one @0,1",
      "2-4 A two @2,3",
      "# S1 @4",
      "4-5.5 B one @4,5",
      "6-8 B two @6,7",
    ]);
    // The build drops the drawing of chapter 0: its text stays, with no times.
    publish(state([null, captioned("B")]));
    expect(transcripts.at(-1)).toEqual([
      "# S0 @0",
      "untimed A one",
      "untimed A two",
      "# S1 @4",
      "4-5.5 B one @4,5",
      "6-8 B two @6,7",
    ]);
  });

  test("at 2× a chapter plays in half its real time, and the picture, the caption and the sound stay on one clock", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, audio, at, shown, frames } = setup();
    player.speed(2);
    player.choose("a", true);
    // Two chapters of 4 s: the cue of the first has level 0.1, and the cue of the second 0.15.
    publish(
      timeline(
        [4, 4],
        [captioned("A"), { ...captioned("B"), cues: [{ at: 0, length: 4, spoken: true, version: 5 }] }],
        false,
        null,
        2,
      ),
    );
    audio.advance(0.5);
    let moment = player.tick();
    // 0.5 s of real time is 1 video second: the picture of chapter 1 at its second 1, the caption
    // there, and the sound of its cue.
    expect(moment?.now).toBeCloseTo(1, 2);
    expect(moment?.caption).toMatchObject({ chapter: 0, block: 0 });
    expect(shown.at(-1)).toBe(0);
    expect(frames.at(-1)).toBeCloseTo(60, 0);
    expect(at(0.49)).toBeCloseTo(0.1, 6);
    // 2.5 s of real time is video second 5: chapter 2, its second 1, and its sound.
    audio.advance(2);
    moment = player.tick();
    expect(moment?.now).toBeCloseTo(5, 2);
    expect(moment?.caption).toMatchObject({ chapter: 1, block: 0 });
    expect(shown.at(-1)).toBe(1);
    expect(frames.at(-1)).toBeCloseTo(60, 0);
    expect(at(2.49)).toBeCloseTo(0.15, 6);
    // The video of 8 s ends after 4 s of real time.
    audio.advance(1.6);
    expect(player.tick()?.playback).toBe("ended");
  });

  test("at 2× the camera keeps its 1× pace: 1 camera frame for each 1/60 s of audio, the same after a pause and a seek as at a fresh start", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, audio, frames, cameras } = setup();
    player.speed(2);
    player.choose("a", true);
    publish(timeline([8], [done(8, 0)], false, null, 2));
    audio.advance(1);
    player.tick();
    // 1 s of audio is 2 video seconds: frame 120 of the chapter, and the camera of frame 60.
    expect(frames.at(-1)).toBeCloseTo(120, 6);
    expect(cameras.at(-1)).toBeCloseTo(60, 6);
    // The fake clock has 1000 samples a second: steps of 3/60 s are whole samples.
    for (let i = 0; i < 5; i++) {
      const before = cameras.at(-1) ?? NaN;
      audio.advance(3 / 60);
      player.tick();
      expect((cameras.at(-1) ?? NaN) - before).toBeCloseTo(3, 6);
    }
    // A pause stops the position, so it stops the camera.
    player.pause();
    player.tick();
    const paused = cameras.at(-1) ?? NaN;
    audio.advance(1);
    player.tick();
    expect(cameras.at(-1)).toBe(paused);
    expect(paused).toBeCloseTo((frames.at(-1) ?? NaN) / 2, 6);
    // A seek to video second 3: the camera of a fresh start there.
    player.seek(3);
    player.tick();
    const fresh = setup();
    fresh.player.speed(2);
    fresh.player.choose("a", false);
    fresh.publish(fresh.timeline([8], [done(8, 0)], false, null, 2));
    fresh.player.seek(3);
    fresh.player.tick();
    expect(cameras.at(-1)).toBeCloseTo(90, 6);
    expect(fresh.cameras.at(-1)).toBe(cameras.at(-1));
  });

  test("a change of the speed waits at the position until the build's state has it, then plays on from the same place", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, audio, plays } = setup();
    player.choose("a", true);
    publish(timeline([4, 4], [done(4, 0), done(4, 5)], false, null, 1));
    audio.advance(1);
    expect(player.tick()?.now).toBeCloseTo(1, 2);
    player.speed(1.5);
    // The sound at 1× stops at once: the player waits at video second 1.
    audio.advance(0.5);
    let moment = player.tick();
    expect(moment?.waiting).toBe(true);
    expect(moment?.now).toBeCloseTo(1, 1);
    // A state of the build at the old speed that stopped is not a build that does nothing: the
    // player waits for the new speed.
    publish(timeline([4, 4], [done(4, 0), done(4, 5)], false, null, 1));
    audio.advance(0.1);
    expect(player.tick()?.waiting).toBe(true);
    // The build's state at 1.5×: it plays from the same place, 1.5 video seconds a second.
    publish(timeline([4, 4], [done(4, 0), done(4, 5)], false, null, 1.5));
    audio.advance(0.1);
    moment = player.tick();
    expect(moment?.waiting).toBe(false);
    const start = plays().at(-1) ?? NaN;
    expect(start).toBeCloseTo(1, 1);
    // The play started with the state, 0.1 s before: 1.1 s of real time is 1.65 video seconds.
    audio.advance(1);
    expect(player.tick()?.now).toBeCloseTo(start + 1.65, 1);
  });

  test("the caption of a frame is the block at the position and its word, in its chapter; none between two", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, audio } = setup();
    player.choose("a", true);
    publish(timeline([4, 4], [captioned("A"), captioned("B")], false, null, 1));
    audio.advance(1.1);
    expect(player.tick()?.caption).toEqual({ chapter: 0, block: 0, word: 1 });
    audio.advance(0.7);
    expect(player.tick()?.caption).toBeNull();
    audio.advance(1);
    expect(player.tick()?.caption).toEqual({ chapter: 0, block: 1, word: 0 });
    player.seek(5);
    audio.advance(0.2);
    expect(player.tick()?.caption).toEqual({ chapter: 1, block: 0, word: 1 });
  });

  test("a clip of an embed item shows over the picture while the position is in its time, and plays with the clock", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, clips, audio } = setup();
    const part: Part = {
      length: 8,
      cues: [{ at: 0, length: 8, spoken: true }],
      clips: [{ at: 2, seconds: 3, path: "clips/a.mp4" }],
    };
    player.choose("a", true);
    publish(timeline([8], [part], false, null, 1));
    audio.advance(1);
    player.tick();
    expect(clips.at(-1)).toBeNull();
    audio.advance(2);
    player.tick();
    expect(clips.at(-1)).toMatchObject({ path: "clips/a.mp4", kind: "video", playing: true });
    expect(clips.at(-1)?.offset).toBeCloseTo(1);
    // A pause holds the clip at its frame.
    player.pause();
    player.tick();
    expect(clips.at(-1)).toMatchObject({ playing: false });
    expect(clips.at(-1)?.offset).toBeCloseTo(1);
    // A seek into the clip shows its frame there, and past the clip shows none.
    player.seek(4);
    player.tick();
    expect(clips.at(-1)?.offset).toBeCloseTo(2);
    player.seek(5.5);
    player.tick();
    expect(clips.at(-1)).toBeNull();
  });

  test("the screen stays on while the viewer wants playback: not while paused, nor at the end", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, audio, wake } = setup();
    player.choose("a", false);
    expect(wake.on).toBe(false);
    player.play();
    // It waits for the build: the viewer wants playback.
    expect(wake.on).toBe(true);
    publish(timeline([4], [done(4, 0)], false, null, 1));
    audio.advance(1);
    player.tick();
    expect(wake.on).toBe(true);
    player.pause();
    expect(wake.on).toBe(false);
    player.play();
    expect(wake.on).toBe(true);
    audio.advance(3.5);
    expect(player.tick()).toMatchObject({ playback: "ended" });
    expect(wake.on).toBe(false);
  });

  test("the position follows the sound with no seek: the app gives it to the build with an edit", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, seeks, audio } = setup();
    expect(player.position()).toBe(0);
    player.choose("a", true);
    publish(timeline([4, 4], [done(4, 0), done(4, 0)], true, null, 1));
    audio.advance(5);
    expect(player.position()).toBeCloseTo(5);
    player.pause();
    audio.advance(3);
    expect(player.position()).toBeCloseTo(5);
    expect(seeks).toEqual([]);
  });

  test("the build gets the place one time for each second of play, and none while paused", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, seeks, audio } = setup();
    player.choose("a", true);
    publish(timeline([4, 4], [done(4, 0), done(4, 0)], true, null, 1));
    for (let i = 0; i < 25; i++) {
      audio.advance(0.1);
      player.tick();
    }
    expect(seeks.map(({ chapter, seconds }) => [chapter, Math.round(seconds * 10) / 10])).toEqual([
      [0, 1],
      [0, 2],
    ]);
    player.pause();
    for (let i = 0; i < 25; i++) {
      audio.advance(0.1);
      player.tick();
    }
    expect(seeks).toHaveLength(2);
  });

  test("the build learns when the player starts and stops to play: a pause, a wait for the build, a play (#1172)", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, playing, audio } = setup();
    player.choose("a", true);
    // Nothing is ready: the player waits, and does not play.
    publish(timeline([4, 4], [null, null], true, null, 1));
    expect(playing).toEqual([]);
    publish(timeline([4, 4], [done(4, 0), null], true, null, 1));
    expect(playing).toEqual([true]);
    audio.advance(1);
    player.tick();
    expect(playing).toEqual([true]);
    player.pause();
    expect(playing).toEqual([true, false]);
    player.play();
    expect(playing).toEqual([true, false, true]);
    // The sound gets to the chapter that is not drawn: the player waits for the build.
    for (let i = 0; i < 40 && playing.length < 4; i++) {
      audio.advance(0.1);
      player.tick();
    }
    expect(playing).toEqual([true, false, true, false]);
  });

  test("the seek bar is drawn again when only the length of the video changes: its ticks move", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, bars } = setup();
    player.choose("a", false);
    publish(timeline([4, 4], [done(4, 0), null], true, null, 1));
    // The last chapter is drawn: the starts stay, and the video is longer.
    publish(timeline([4, 6], [done(4, 0), null], true, null, 1));
    expect(bars.slice(-2)).toEqual([
      { starts: [0, 4], duration: 8 },
      { starts: [0, 4], duration: 10 },
    ]);
  });

  test("30 s of hold for the speech of a chapter: 'Use aula-voice' shows at each later hold for speech", () => {
    const { player, publish, timeline, audio } = setup();
    player.visible(true);
    player.choose("a", true);
    publish({
      ...timeline([30, 30], [done(30, 0), null], true, null, 1),
      voice: "phonon/hugh",
      speeches: [null, { done: 2, total: 6 }],
    });
    /** The clock runs `seconds`, with a frame at each 0.05 s. */
    const run = (seconds: number): void => {
      for (let i = 0; i < Math.round(seconds / 0.05); i++) {
        audio.advance(0.05);
        player.tick();
      }
    };
    for (let i = 0; i < 1000 && player.tick()?.waiting !== true; i++) run(0.05);
    expect(player.tick()).toMatchObject({ waiting: true, wait: { kind: "speak", chapter: 1 }, slow: null });
    run(29.5);
    expect(player.tick()?.slow).toBeNull();
    run(1);
    expect(player.tick()).toMatchObject({ loading: true, wait: { kind: "speak" }, slow: "phonon/hugh" });
    // A pause ends the wait: no button.
    player.pause();
    expect(player.tick()?.slow).toBeNull();
  });

  test("plays built chapters back to back and stops where the build has not reached", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, plays, audio } = setup();
    player.choose("a", true);
    expect(player.tick()).toMatchObject({ now: 0, playback: "starting" });
    publish(timeline([4, 4], [done(4, 0), null], true, null, 1));
    expect(plays()).toEqual([0]);
    audio.advance(1);
    expect(player.tick()).toMatchObject({ now: 1, playback: "playing" });
    // Past the built chapters: the sound stalls at the next chapter's start, with no special state.
    audio.advance(3.5);
    expect(player.tick()).toMatchObject({ now: 4, playback: "playing", waiting: true });
    publish(timeline([4, 4], [done(4, 0), done(4, 0)], false, null, 1));
    expect(plays()).toEqual([0, 4]);
    audio.advance(1);
    expect(player.tick()?.playback).toBe("playing");
    expect(player.tick()?.now).toBeCloseTo(5);
    audio.advance(3.5);
    expect(player.tick()).toMatchObject({ now: 8, playback: "ended" });
  });

  test("while playing, when the browser stops the clock and starts it again, playback continues", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, plays, audio } = setup();
    player.choose("a", true);
    publish(timeline([20], [done(20, 0)], false, null, 1));
    expect(plays()).toHaveLength(1);
    audio.advance(2);
    expect(player.tick()?.playback).toBe("playing");
    expect(player.tick()?.now).toBeCloseTo(2);
    // The tab goes to the background while it plays: the browser stops the clock.
    audio.set("suspended");
    // The player freezes at the position and asks the browser to start again.
    expect(audio.resumes.length).toBeGreaterThan(0);
    expect(player.tick()?.now).toBeCloseTo(2);
    expect(player.tick()?.playback).toBe("playing");
    // The tab comes back: the clock runs again, and playback continues with no click.
    audio.set("running");
    expect(plays()).toEqual([0, expect.closeTo(2)]);
    audio.advance(1);
    expect(player.tick()?.playback).toBe("playing");
    expect(player.tick()?.now).toBeCloseTo(3);
  });

  test("after the browser stops the clock, a click starts it, and the player plays when it runs", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, plays, audio } = setup();
    player.choose("a", true);
    publish(timeline([20], [done(20, 0)], false, null, 1));
    expect(plays()).toHaveLength(1);
    audio.advance(2);
    player.toggle();
    expect(player.tick()).toMatchObject({ playback: "paused" });
    expect(player.tick()?.now).toBeCloseTo(2);
    // The page goes to the background: the browser stops the clock.
    audio.set("suspended");
    player.toggle();
    // No sound on a clock that does not run: the player starts it and waits for it.
    expect(audio.resumes).toHaveLength(1);
    expect(plays()).toHaveLength(1);
    expect(player.tick()?.playback).toBe("playing");
    // A click while it waits for the clock does not pause.
    player.toggle();
    expect(player.tick()?.playback).toBe("playing");
    audio.set("running");
    expect(plays()).toEqual([0, expect.closeTo(2)]);
    audio.advance(1);
    expect(player.tick()?.playback).toBe("playing");
    expect(player.tick()?.now).toBeCloseTo(3);
  });

  test("a start of the clock out of a click waits, and each click asks the browser again", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, plays, audio } = setup();
    // The player plays out of a click, and the browser holds the clock.
    audio.set("suspended");
    player.choose("a", true);
    publish(timeline([4], [done(4, 0)], false, null, 1));
    expect(audio.resumes).toHaveLength(1);
    expect(player.tick()?.playback).toBe("starting");
    // A click on play asks again, while the first start still waits.
    player.toggle();
    expect(audio.resumes).toHaveLength(2);
    expect(player.tick()?.playback).toBe("starting");
    audio.set("running");
    expect(plays()).toHaveLength(1);
    expect(player.tick()?.playback).toBe("playing");
  });

  test("unlock starts the clock when it does not run, and only then", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, audio } = setup();
    player.unlock();
    expect(audio.resumes).toEqual([]);
    audio.set("suspended");
    player.unlock();
    expect(audio.resumes).toHaveLength(1);
  });

  test("a video chosen with no play stays paused at 0:00, shows its first frame, and plays on a click", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, plays, shown, audio } = setup();
    // Before a click, the browser holds the clock.
    audio.set("suspended");
    player.choose("a", false);
    expect(audio.resumes).toEqual([]);
    expect(player.tick()).toMatchObject({ now: 0, playback: "paused" });
    publish(timeline([4, 4], [done(4, 0), null], true, null, 1));
    expect(plays()).toEqual([]);
    expect(player.tick()).toMatchObject({ now: 0, playback: "paused" });
    expect(shown.at(-1)).toBe(0);
    player.play();
    expect(audio.resumes).toHaveLength(1);
    expect(player.tick()?.playback).toBe("starting");
    audio.set("running");
    expect(plays()).toEqual([0]);
    expect(player.tick()?.playback).toBe("playing");
  });

  test("a chosen video is starting until its first sound, then playing; a later wait stays playing", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, plays } = setup();
    player.choose("a", true);
    expect(player.tick()?.playback).toBe("starting");
    publish(timeline([4, 4, 4], [null, null, null], true, null, 1));
    expect(player.tick()?.playback).toBe("starting");
    publish(timeline([4, 4, 4], [done(4, 0), null, null], true, null, 1));
    expect(plays()).toHaveLength(1);
    expect(player.tick()?.playback).toBe("playing");
    // A seek into a chapter that is not loaded: it waits, with no state of its own.
    player.seek(9);
    expect(player.tick()).toMatchObject({ now: 9, playback: "playing" });
    // Another video starts again.
    player.choose("b", true);
    expect(player.tick()?.playback).toBe("starting");
  });

  test("it waits while a wanted chapter is not ready, and not while it plays, pauses or holds no clock", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, audio } = setup();
    player.choose("a", false);
    publish(timeline([4, 4, 4], [done(4, 0), done(4, 0), null], true, null, 1));
    // Paused: no wait.
    expect(player.tick()).toMatchObject({ waiting: false, chapter: 0 });
    // A click on a chapter that is ready: it plays at once, with no wait.
    player.chapter(4);
    expect(player.tick()).toMatchObject({ waiting: false, chapter: 1, playback: "playing" });
    // A click on a chapter that is not drawn: it waits until the build gives it.
    player.chapter(8);
    expect(player.tick()).toMatchObject({ waiting: true, chapter: 2 });
    publish(timeline([4, 4, 4], [done(4, 0), done(4, 0), done(4, 0)], true, null, 1));
    expect(player.tick()).toMatchObject({ waiting: false, chapter: 2, playback: "playing" });
    // A pause during a wait: no wait. (The sound stalls at once where nothing is ready.)
    player.seek(0);
    publish(timeline([4, 4, 4], [null, null, done(4, 0)], true, null, 1));
    audio.advance(0.1);
    expect(player.tick()?.waiting).toBe(true);
    player.pause();
    expect(player.tick()?.waiting).toBe(false);
    // The browser holds the clock: the page waits for a click, not for the build.
    audio.set("suspended");
    player.play();
    expect(player.tick()?.waiting).toBe(false);
    audio.set("running");
    publish(timeline([4, 4, 4], [null, null, done(4, 0)], true, null, 1));
    expect(player.tick()?.waiting).toBe(true);
  });

  test("the indicator of a click on a new chapter: it shows after the delay, a pause hides it, a play shows it again, and the sound ends it; a pause and a play of a ready part and the end show none", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, audio } = setup();
    player.choose("a", true);
    publish(timeline([4, 4, 4], [done(4, 0), done(4, 0), null], true, null, 1));
    audio.advance(1);
    expect(player.tick()).toMatchObject({ playback: "playing", loading: false });
    // A pause and a play of a ready part: no wait, and the position holds while paused.
    player.pause();
    const at = player.tick()?.now ?? 0;
    audio.advance(1);
    expect(player.tick()).toMatchObject({ playback: "paused", now: at, waiting: false, loading: false });
    player.play();
    audio.advance(0.3);
    expect(player.tick()).toMatchObject({ playback: "playing", waiting: false, loading: false });
    // A click on chapter 2, which is not drawn.
    player.chapter(8);
    expect(player.tick()).toMatchObject({ waiting: true, loading: false, chapter: 2 });
    audio.advance(0.2);
    expect(player.tick()).toMatchObject({
      playback: "playing",
      loading: true,
      chapter: 2,
      wait: { kind: "draw", chapter: 2 },
    });
    player.pause();
    expect(player.tick()).toMatchObject({ playback: "paused", waiting: false, loading: false, wait: null });
    player.play();
    expect(player.tick()).toMatchObject({ playback: "playing", waiting: true, loading: false });
    audio.advance(0.2);
    expect(player.tick()).toMatchObject({ loading: true, chapter: 2 });
    publish(timeline([4, 4, 4], [done(4, 0), done(4, 0), done(4, 0)], true, null, 1));
    audio.advance(0.1);
    expect(player.tick()).toMatchObject({ playback: "playing", waiting: false, loading: false, wait: null });
    // The end of the video.
    audio.advance(4);
    expect(player.tick()).toMatchObject({ playback: "ended", waiting: false, loading: false, wait: null });
  });

  test("a late cue is a wait", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, audio } = setup();
    player.choose("a", true);
    publish(timeline([4], [halves(false)], true, null, 1));
    audio.advance(3);
    expect(player.tick()).toMatchObject({ now: 2, waiting: true });
    publish(timeline([4], [halves(true)], true, null, 1));
    expect(player.tick()?.waiting).toBe(false);
  });

  test("the last 2 s of a video play at once", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, plays } = setup();
    player.choose("a", true);
    publish(timeline([4, 2], [done(4, 0), done(2, 0)], true, null, 1));
    player.seek(4);
    expect(plays().at(-1)).toBe(4);
    expect(player.tick()).toMatchObject({ now: 4, playback: "playing" });
  });

  test("a seek starts again when 1 s is ready after the seek point", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, seeks, plays, audios } = setup();
    player.choose("a", true);
    publish(timeline([4, 10, 4], [null, null, null], true, null, 1));
    player.seek(13.5);
    expect(seeks).toEqual([{ chapter: 1, seconds: 9.5 }]);
    // Only 0.5 s is ready after the seek point.
    publish(timeline([4, 10, 4], [null, done(10, 0), null], true, null, 1));
    expect(player.tick()).toMatchObject({ now: 13.5, playback: "starting" });
    expect(plays()).toEqual([]);
    publish(timeline([4, 10, 4], [null, done(10, 0), done(4, 0)], true, null, 1));
    // It plays from the seek point, with the audio of chapters 1 and 2.
    expect(plays()).toEqual([13.5]);
    expect(audios().flatMap((m) => m.chapters.map((c) => c.index))).toEqual([1, 2]);
  });

  test("a seek past the end of a chapter that is shorter than its estimate moves into the next", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, plays, shown } = setup();
    player.choose("a", true);
    publish(timeline([4, 10, 4], [null, null, null], true, null, 1));
    player.seek(10);
    // Chapter 1 is 5 s: second 10 is 1 s into chapter 2.
    publish(timeline([4, 5, 4], [null, done(5, 0), null], true, null, 1));
    expect(player.tick()).toMatchObject({ now: 10, playback: "starting" });
    publish(timeline([4, 5, 4], [null, done(5, 0), done(4, 0)], true, null, 1));
    expect(plays()).toEqual([10]);
    player.tick();
    expect(shown.at(-1)).toBe(2);
  });

  test("a seek and the place of an edit are on the player's timeline, which the build's newer timeline does not change", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, seeks } = setup();
    player.choose("a", true);
    publish(timeline([4, 10, 4], [null, null, null], true, null, 1));
    expect(player.place()).toEqual({ chapter: 0, seconds: 0 });
    // The build drew chapter 1 and it is 5 s: second 10 is in chapter 2 of its timeline, and in
    // chapter 1 of the page's until the page takes the new timeline.
    player.seek(10);
    expect(seeks).toEqual([{ chapter: 1, seconds: 6 }]);
    expect(player.place()).toEqual({ chapter: 1, seconds: 6 });
    // The new timeline keeps the position in seconds: now it is in the next chapter.
    publish(timeline([4, 5, 4], [null, done(5, 0), null], true, null, 1));
    expect(player.position()).toBe(10);
    expect(player.place()).toEqual({ chapter: 2, seconds: 1 });
  });

  test("the place is the start before a video is chosen", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player } = setup();
    expect(player.place()).toEqual({ chapter: 0, seconds: 0 });
  });

  test("a seek moves the sound, tells the build, and shows that chapter once built", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, seeks, plays, shown } = setup();
    player.choose("a", true);
    publish(timeline([2, 2, 2], [null, null, null], true, null, 1));
    player.seek(4.5);
    expect(seeks).toEqual([{ chapter: 2, seconds: 0.5 }]);
    expect(player.tick()).toMatchObject({ now: 4.5, playback: "starting" });
    expect(shown.at(-1)).toBeNull();
    publish(timeline([2, 2, 2], [null, null, done(2, 0)], true, null, 1));
    expect(plays()).toEqual([4.5]);
    player.tick();
    expect(shown.at(-1)).toBe(2);
  });

  test("a new sound of a chapter that plays: a new generation of the worklet's timeline, at the position", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, plays, audios, audio, loads } = setup();
    player.choose("a", true);
    publish(timeline([2, 2], [done(2, 0), done(2, 0)], true, null, 1));
    expect(loads).toEqual([0, 1]);
    audio.advance(2.5);
    expect(player.tick()?.now).toBeCloseTo(2.5);
    // Chapter 1's module changed: the build replaces it with a new drawing and a new sound.
    publish(timeline([2, 2], [done(2, 0), done(2, 1)], true, null, 1));
    expect(loads).toEqual([0, 1, 1]);
    // The worklet cross-fades to the new timeline where it plays: the sound does not start again.
    expect(audios().map((m) => m.generation)).toEqual([1, 2]);
    expect(plays()).toEqual([0]);
    audio.advance(0.5);
    expect(player.tick()).toMatchObject({ playback: "playing" });
    expect(player.tick()?.now).toBeCloseTo(3);
  });

  test("a state that does not change a chapter sends nothing", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, loads, audios } = setup();
    player.choose("a", true);
    publish(timeline([2, 2], [done(2, 0), done(1, 0)], true, null, 1));
    expect(audios()).toHaveLength(1);
    publish(timeline([2, 2], [done(2, 0), done(1, 0)], false, null, 1));
    expect(loads).toEqual([0, 1]);
    expect(audios()).toHaveLength(1);
  });

  test("the error of a failed import hides once the files import again", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, errors } = setup();
    player.choose("a", true);
    publish({ ...timeline([2], [done(2, 0)], true, null, 1), errors: [failure("the import failed")] });
    expect(errors).toEqual(["the import failed"]);
    publish(timeline([2], [done(2, 0)], true, null, 1));
    expect(errors).toEqual([]);
  });

  test("a not-listed error shows a clear message and does not look like a build crash", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, errors, fails } = setup();
    player.choose("gone", false);
    publish({
      ...timeline([], [], false, null, 1),
      errors: [{ ...failure("This video is not in the list (gone)."), code: NOT_LISTED_CODE }],
    });
    expect(fails).toEqual(["This video is not in the list."]);
    expect(errors).toEqual(["This video is not in the list (gone)."]);
  });
});

describe("the player with cues", () => {
  test("the picture of a drawn chapter shows with no sound, also when paused", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, plays, shown, loads } = setup();
    player.choose("a", true);
    player.pause();
    publish(timeline([4], [{ length: 4, cues: [{ at: 0, length: 4, spoken: false }] }], true, null, 1));
    expect(loads).toEqual([0]);
    expect(player.tick()).toMatchObject({ now: 0, playback: "paused" });
    expect(shown.at(-1)).toBe(0);
    expect(plays()).toEqual([]);
  });

  test("the start rule: it waits while the cue at the position has no sound, and starts when 1 s is ready", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, plays } = setup();
    player.choose("a", true);
    publish(timeline([4], [twoCues(false, false)], true, null, 1));
    expect(plays()).toEqual([]);
    // Only 0.5 s is ready.
    publish(timeline([4], [twoCues(true, false)], true, null, 1));
    expect(plays()).toEqual([]);
    // No sound of this video yet: it is starting.
    expect(player.tick()).toMatchObject({ now: 0, playback: "starting" });
    publish(timeline([4], [twoCues(true, true)], true, null, 1));
    expect(plays()).toEqual([0]);
  });

  test("no video plays before the stems of its music load, and the indicator says that the music loads", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, plays, audio } = setup();
    player.choose("a", true);
    // The chapter is drawn and spoken, and the stems load: no audio yet.
    publish(timeline([4], [{ ...done(4, 0), audio: false }], true, { done: 2, total: 5 }, 1));
    expect(plays()).toEqual([]);
    const music = { kind: "music", done: 2, total: 5 };
    expect(player.tick()).toMatchObject({ playback: "starting", waiting: true, loading: false, wait: music });
    audio.advance(0.2);
    expect(player.tick()).toMatchObject({ playback: "starting", loading: true, wait: music });
    // The stems are loaded: the build mixes the chapter, and it plays.
    publish(timeline([4], [done(4, 0)], true, null, 1));
    expect(plays()).toEqual([0]);
    expect(player.tick()).toMatchObject({ playback: "playing", loading: false, wait: null });
  });

  test("a wait names the first step that blocks the sound: the build, the voice, the drawing, the speech", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, audio } = setup();
    player.choose("a", true);
    audio.advance(0.2);
    // No timeline yet: the build loads the project.
    expect(player.tick()).toMatchObject({ loading: true, wait: { kind: "build" } });
    // Chapter 1 is not drawn.
    publish(timeline([4, 4], [done(4, 0), null], true, null, 1));
    player.seek(5);
    audio.advance(0.2);
    expect(player.tick()).toMatchObject({ loading: true, chapter: 1, wait: { kind: "draw", chapter: 1 } });
    // A voice loads: the drawing waits for it.
    player.voice({ voice: "phonon/maeve", step: "download", received: 30, total: 120 });
    expect(player.tick()).toMatchObject({
      wait: { kind: "voice", voice: "phonon/maeve", received: 30, total: 120 },
    });
    // Its files are here: a worker starts it.
    player.voice({ voice: "phonon/maeve", step: "start" });
    expect(player.tick()).toMatchObject({ wait: { kind: "start", voice: "phonon/maeve" } });
    player.voice(null);
    // Chapter 1 is drawn: the start at 5 s needs its two cues to 6 s, of 2 and 3 sentences. The
    // first one is spoken.
    publish(
      timeline(
        [4, 4],
        [
          done(4, 0),
          {
            length: 4,
            cues: [
              { at: 0, length: 1.5, spoken: true, sentences: 2 },
              { at: 1.5, length: 2.5, spoken: false, sentences: 3 },
            ],
          },
        ],
        true,
        null,
        1,
      ),
    );
    expect(player.tick()).toMatchObject({ loading: true, wait: { kind: "speech", done: 2, total: 5 } });
  });

  test("after a change of voice, the picture of the old voice stays while the player waits for the new drawing", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, audio, shown } = setup();
    player.choose("a", true);
    publish(timeline([4, 4], [done(4, 0), done(4, 0)], true, null, 1));
    audio.advance(1);
    player.tick();
    expect(player.tick()).toMatchObject({ playback: "playing", waiting: false });
    // The build keeps the drawings of the old voice for their picture, with no sound.
    publish(timeline([4, 4], [stale(done(4, 0)), stale(done(4, 0))], true, null, 1));
    audio.advance(0.5);
    player.tick();
    const moment = player.tick();
    expect(moment).toMatchObject({ waiting: true, loading: true, chapter: 0, wait: { kind: "draw", chapter: 0 } });
    expect(shown.at(-1)).toBe(0);
    // The new voice draws chapter 0: it plays again.
    publish(timeline([4, 4], [done(4, 1), stale(done(4, 0))], true, null, 1));
    audio.advance(0.1);
    player.tick();
    expect(player.tick()).toMatchObject({ waiting: false, wait: null });
  });

  test("a pick of a voice is one wait at the position: the old voice stops at once, and it plays when 2 s of the new voice are ready", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, audio } = setup();
    player.choose("a", true);
    publish(timeline([4, 4], [done(4, 0), done(4, 0)], true, null, 1));
    audio.advance(1);
    player.tick();
    const at = player.tick()?.now ?? 0;
    expect(at).toBeGreaterThan(0.5);
    // The pick: the files of the voice download. The build still has the old voice.
    player.expect("phonon/hugh");
    player.voice({ voice: "phonon/hugh", step: "download", received: 10, total: 100 });
    audio.advance(0.5);
    expect(player.tick()).toMatchObject({ waiting: true, loading: true, wait: { kind: "voice" } });
    // A new state of the build with the old voice: its chapters are not ready.
    publish(timeline([4, 4], [done(4, 0), done(4, 0)], true, null, 1));
    player.voice({ voice: "phonon/hugh", step: "start" });
    audio.advance(0.5);
    expect(player.tick()).toMatchObject({ waiting: true, loading: true, wait: { kind: "start" } });
    // The build has the new voice: the drawings of the old voice keep their picture.
    publish({ ...timeline([4, 4], [stale(done(4, 0)), stale(done(4, 0))], true, null, 1), voice: "phonon/hugh" });
    player.voice(null);
    audio.advance(0.5);
    expect(player.tick()).toMatchObject({ waiting: true, loading: true, wait: { kind: "draw", chapter: 0 } });
    // The position did not move during the wait.
    expect(player.tick()?.now).toBeCloseTo(at, 1);
    // Chapter 0 is drawn, and 3 seconds of it are left: 2 s are ready, so it plays. It does not
    // wait for chapter 1.
    publish({ ...timeline([4, 4], [done(4, 1), stale(done(4, 0))], true, null, 1), voice: "phonon/hugh" });
    audio.advance(0.5);
    player.tick();
    expect(player.tick()).toMatchObject({ playback: "playing", waiting: false, wait: null });
    expect(player.tick()?.now).toBeGreaterThan(at + 0.2);
    publish({ ...timeline([4, 4], [done(4, 1), done(4, 1)], true, null, 1), voice: "phonon/hugh" });
    // It plays into chapter 1 with no wait.
    audio.advance(3.5);
    player.tick();
    expect(player.tick()).toMatchObject({ playback: "playing", waiting: false, chapter: 1 });
  });

  test("a pick of a voice while it plays is one wait with no gap: its steps in order (download, start, speech, drawing), at the position and playing; then no other wait", async () => {
    await using opened = await videoRun(await nodeEngine());
    const { player, publish, timeline, audio } = setup();
    player.choose("a", true);
    publish(timeline([4, 4, 4], [done(4, 0), done(4, 0), done(4, 0)], false, null, 1));
    audio.advance(1);
    player.tick();
    const at = player.tick()?.now ?? 0;
    /** Each frame from the pick on. */
    const frames: Moment[] = [];
    /** Lets the clock run for `seconds`, with a frame at each 50 ms. */
    const run = (seconds: number): void => {
      for (let left = seconds; left > 1e-9; left -= 0.05) {
        audio.advance(0.05);
        const moment = player.tick();
        if (moment) frames.push(moment);
      }
    };
    const hugh = (parts: (Part | null | undefined)[], speeches: BuildState["speeches"]): BuildState => ({
      ...timeline([4, 4, 4], parts, true, null, 1),
      voice: "phonon/hugh",
      speeches,
    });
    player.expect("phonon/hugh");
    player.voice({ voice: "phonon/hugh", step: "download", received: 0, total: 100 });
    run(0.3);
    player.voice({ voice: "phonon/hugh", step: "download", received: 60, total: 100 });
    run(0.3);
    player.voice({ voice: "phonon/hugh", step: "start" });
    run(0.3);
    // The build has the new voice: the cues of chapter 0 get their speech, then it is drawn.
    player.voice(null);
    publish(hugh([stale(done(4, 0)), stale(done(4, 0)), stale(done(4, 0))], [{ done: 0, total: 2 }, null, null]));
    run(0.3);
    publish(hugh([stale(done(4, 0)), stale(done(4, 0)), stale(done(4, 0))], [{ done: 1, total: 2 }, null, null]));
    run(0.3);
    publish(hugh([stale(done(4, 0)), stale(done(4, 0)), stale(done(4, 0))], [{ done: 2, total: 2 }, null, null]));
    run(0.3);
    publish(hugh([done(4, 1), stale(done(4, 0)), stale(done(4, 0))], [null, { done: 0, total: 1 }, null]));
    run(0.3);
    publish(hugh([done(4, 1), done(4, 1), done(4, 1)], [null, null, null]));
    run(3);
    const wait = frames.slice(
      0,
      frames.findIndex((frame) => !frame.waiting),
    );
    // The indicator shows from the delay to the sound, with no gap, and the viewer wants playback.
    expect(wait.length).toBeGreaterThan(20);
    expect(wait.filter((frame) => !frame.loading).length).toBeLessThanOrEqual(3);
    expect(wait.slice(3).every((frame) => frame.loading)).toBe(true);
    expect(wait.every((frame) => frame.playback === "playing")).toBe(true);
    // The position does not move during the wait.
    for (const frame of wait) expect(frame.now).toBeCloseTo(at, 1);
    // Each step of the wait, in order.
    const steps = wait
      .map((frame) => {
        const step = frame.wait;
        if (!step) return "none";
        if (step.kind === "voice") return `voice ${String(step.received)}/${String(step.total)}`;
        if (step.kind === "speak") return `speak ${String(step.chapter)} ${String(step.done)}/${String(step.total)}`;
        if (step.kind === "draw") return `draw ${String(step.chapter)}`;
        return step.kind;
      })
      .filter((step, i, all) => all[i - 1] !== step);
    expect(steps).toEqual(["voice 0/100", "voice 60/100", "start", "speak 0 0/2", "speak 0 1/2", "draw 0"]);
    // Then it plays on from the position, with no other wait.
    const after = frames.slice(wait.length);
    expect(after.length).toBeGreaterThan(20);
    expect(after.every((frame) => !frame.waiting && frame.playback === "playing")).toBe(true);
    expect(after.at(-1)?.now).toBeGreaterThan(at + 2);
  });

  test("a pick of a voice in a long chapter plays when 2 s are ready: it does not wait for the next chapter, which the build does not make yet (#1091)", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, audio } = setup();
    // A title card of 3 s, a chapter of 84 s and one of 70 s.
    const lengths = [3, 84, 70];
    player.choose("a", true);
    publish(timeline(lengths, [done(3, 0), done(84, 0), null], true, null, 1));
    player.seek(28);
    audio.advance(0.5);
    player.tick();
    expect(player.tick()).toMatchObject({ playback: "playing", waiting: false });
    player.expect("phonon/hugh");
    publish({
      ...timeline(lengths, [stale(done(3, 0)), stale(done(84, 0)), null], true, null, 1),
      voice: "phonon/hugh",
    });
    // The new voice made chapter 1: about 60 s are ready after the position, so the build stops
    // and does not make chapter 2 yet.
    publish({ ...timeline(lengths, [stale(done(3, 0)), done(84, 1), null], false, null, 1), voice: "phonon/hugh" });
    audio.advance(0.5);
    player.tick();
    expect(player.tick()).toMatchObject({ playback: "playing", waiting: false, wait: null });
  });

  test("a build that stops with less than 2 s ready after its place, while the player waits there, is an error: no wait with no end (#1091)", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, audio } = setup();
    player.choose("a", true);
    publish(timeline([4, 4], [done(4, 0), null], true, null, 1));
    player.seek(5);
    audio.advance(0.5);
    expect(player.tick()).toMatchObject({ waiting: true });
    expect(() => {
      publish(timeline([4, 4], [done(4, 0), null], false, null, 1));
    }).toThrow("the build stopped with 0.00 s ready after its place (5.00 s of 8.00 s)");
  });

  test("a stopped build whose place is ready is no error: a state that left the build before a seek", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, audio } = setup();
    player.choose("a", true);
    publish(timeline([4, 4], [done(4, 0), null], true, null, 1));
    player.seek(5);
    audio.advance(0.5);
    expect(player.tick()).toMatchObject({ waiting: true });
    publish({ ...timeline([4, 4], [done(4, 0), null], false, null, 1), place: { chapter: 0, seconds: 0 } });
    expect(player.tick()).toMatchObject({ waiting: true });
  });

  test("a pick whose files still load goes on in the next video: its chapters with the old voice do not play", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, audio, plays } = setup();
    player.choose("a", false);
    publish(timeline([4], [done(4, 0)], true, null, 1));
    player.expect("phonon/hugh");
    player.voice({ voice: "phonon/hugh", step: "download", received: 10, total: 100 });
    // Another video, while the files of the voice download: the build speaks it with the old voice.
    player.choose("b", true);
    publish(timeline([4], [done(4, 0)], true, null, 1));
    audio.advance(0.5);
    expect(player.tick()).toMatchObject({ playback: "starting", waiting: true, wait: { kind: "voice" } });
    expect(plays()).toEqual([]);
    // The build has the new voice: it plays.
    player.voice(null);
    publish({ ...timeline([4], [done(4, 0)], true, null, 1), voice: "phonon/hugh" });
    player.tick();
    expect(player.tick()).toMatchObject({ playback: "playing", waiting: false });
    expect(plays()).toEqual([0]);
  });

  test("a chapter that waits for the speech of its cues (a Phonon clock) names the speech, then the drawing", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, audio } = setup();
    player.choose("a", true);
    publish({ ...timeline([4, 4], [done(4, 0), null], true, null, 1), speeches: [null, { done: 3, total: 8 }] });
    player.seek(5);
    audio.advance(0.2);
    expect(player.tick()).toMatchObject({ loading: true, wait: { kind: "speak", chapter: 1, done: 3, total: 8 } });
    // Every cue has its speech: the engine draws the chapter.
    publish({ ...timeline([4, 4], [done(4, 0), null], true, null, 1), speeches: [null, { done: 8, total: 8 }] });
    expect(player.tick()).toMatchObject({ loading: true, wait: { kind: "draw", chapter: 1 } });
  });

  test("a pick in a silence (a title card) waits for the speech of the new voice after it, then plays once", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, audio } = setup();
    const title: Part = { length: 2, cues: [] };
    player.choose("a", true);
    publish(timeline([2, 4], [title, done(4, 0)], true, null, 1));
    audio.advance(1);
    player.tick();
    player.expect("phonon/hugh");
    // The new voice draws the title card and chapter 1, and its first cue is not spoken: the
    // silence of the title card is ready, but the speech after it is not.
    publish({ ...timeline([2, 4], [stale(title), stale(done(4, 0))], true, null, 1), voice: "phonon/hugh" });
    publish({
      ...timeline(
        [2, 4],
        [title, { length: 4, cues: [{ at: 0, length: 4, spoken: false, sentences: 2 }] }],
        true,
        null,
        1,
      ),
      voice: "phonon/hugh",
    });
    audio.advance(0.5);
    expect(player.tick()).toMatchObject({ waiting: true, loading: true, wait: { kind: "speech", done: 0, total: 2 } });
    // The first cue is spoken: it plays, and it does not wait again.
    publish({ ...timeline([2, 4], [title, done(4, 1)], true, null, 1), voice: "phonon/hugh" });
    audio.advance(0.1);
    player.tick();
    expect(player.tick()).toMatchObject({ playback: "playing", waiting: false });
    audio.advance(2);
    player.tick();
    expect(player.tick()).toMatchObject({ playback: "playing", waiting: false });
  });

  test("a pick that stops (Cancel, a failed download) plays the old voice on, from the position", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, audio } = setup();
    player.choose("a", true);
    publish(timeline([4], [done(4, 0)], true, null, 1));
    audio.advance(1);
    player.tick();
    player.expect("phonon/hugh");
    audio.advance(0.3);
    expect(player.tick()).toMatchObject({ waiting: true });
    player.expect(null);
    audio.advance(0.3);
    player.tick();
    expect(player.tick()).toMatchObject({ playback: "playing", waiting: false });
  });

  test("a failed build during a wait: the indicator shows its error", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, audio } = setup();
    player.choose("a", true);
    publish(timeline([4], [null], true, null, 1));
    audio.advance(0.2);
    expect(player.tick()).toMatchObject({ loading: true, error: null });
    publish({ ...timeline([4], [null], false, null, 1), errors: [failure("the import failed")] });
    expect(player.tick()).toMatchObject({ waiting: false, wait: null, error: "The video could not be built." });
  });

  test("stems that do not load: the build fails, and the player does not wait for them", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, audio } = setup();
    player.choose("a", true);
    publish({
      ...timeline([4], [{ ...done(4, 0), audio: false }], false, { done: 1, total: 5 }, 1),
      errors: [failure("The music could not load: HTTP 404")],
    });
    audio.advance(0.2);
    expect(player.tick()).toMatchObject({ playback: "starting", waiting: false, loading: false, wait: null });
  });

  test("the audio of a chapter plays on under the next chapter, also when the build drops the chapter", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, audios, at, audio } = setup();
    player.choose("a", true);
    // Chapter 0 has 1 s of music after its end: it crossfades into chapter 1.
    publish(timeline([4, 4], [{ ...done(4, 0), tail: 1, music: 0.05 }, done(4, 0)], true, null, 1));
    audio.advance(4.3);
    player.tick();
    // The build keeps chapters 1 and 2: it drops chapter 0, whose last second still plays.
    publish(timeline([4, 4], [null, done(4, 0)], true, null, 1));
    expect(audios().at(-1)).toMatchObject({ generation: 1, drop: [0] });
    audio.advance(1.2);
    // Under the start of chapter 1: its cue and the tail of chapter 0; then its cue alone.
    expect(at(4.6)).toBeCloseTo(0.15, 6);
    expect(at(5.4)).toBeCloseTo(0.1, 6);
    expect(player.tick()?.playback).toBe("playing");
  });

  test("a seek into the first second of a chapter also plays the last second of the chapter before", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, plays, at, audio } = setup();
    player.choose("a", false);
    publish(timeline([4, 4], [{ ...done(4, 0), tail: 1, music: 0.05 }, done(4, 0)], true, null, 1));
    player.seek(4.5);
    player.play();
    expect(plays()).toEqual([4.5]);
    audio.advance(0.3);
    expect(at(0.2)).toBeCloseTo(0.15, 6);
  });

  test("silence between cues is ready when its chapter is drawn", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, plays, audio } = setup();
    player.choose("a", true);
    publish(
      timeline(
        [10],
        [
          {
            length: 10,
            cues: [
              { at: 0, length: 1, spoken: true },
              { at: 6, length: 4, spoken: false },
            ],
          },
        ],
        true,
        null,
        1,
      ),
    );
    player.seek(2);
    // From second 2, the silence to second 6 is ready: it plays.
    expect(plays()).toEqual([0, 2]);
    audio.advance(1);
    expect(player.tick()?.now).toBeCloseTo(3);
  });

  test("a late cue: the sound stalls at its start, and playback starts again when its sound comes", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, plays, out, audio } = setup();
    player.choose("a", true);
    publish(timeline([4], [halves(false)], true, null, 1));
    expect(plays()).toEqual([0]);
    audio.advance(3);
    expect(player.tick()).toMatchObject({ now: 2, playback: "playing" });
    // The sound fell to 0 at the start of the late cue, in `FADE`.
    expect(out[1890]).toBeCloseTo(0.1, 6);
    expect(out[1999]).toBeLessThanOrEqual(Math.fround(0.1 / F));
    expect(largest(out.slice(0, 2000))).toBeLessThanOrEqual(0.1 / F + 1e-6);
    expect(out.slice(2000, 3000)).toEqual(Array.from({ length: 1000 }, () => 0));
    audio.advance(1);
    expect(player.tick()).toMatchObject({ now: 2, playback: "playing" });
    publish(timeline([4], [halves(true)], true, null, 1));
    expect(plays()).toEqual([0, 2]);
    audio.advance(0.5);
    expect(player.tick()?.now).toBeCloseTo(2.5);
  });

  test("a cue spoken while its chapter plays: the page sends its samples from its place, and the sound does not move", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, plays, audios, out, audio } = setup();
    player.choose("a", true);
    publish(timeline([4], [halves(false)], true, null, 1));
    audio.advance(0.5);
    publish(timeline([4], [halves(true)], true, null, 1));
    // The audios are the same up to the new cue: the page sends the samples from its place on, in
    // the same generation, and the sound plays on.
    expect(audios().map((m) => [m.generation, m.chapters.map((c) => c.from)])).toEqual([
      [1, [0]],
      [1, [2 * MIX]],
    ]);
    expect(plays()).toEqual([0]);
    expect(player.tick()?.now).toBeCloseTo(0.5);
    audio.advance(3.6);
    expect(player.tick()).toMatchObject({ now: 4, playback: "ended" });
    // No step but the rise, the fall at the end, and the one step of the fake mix from the first
    // cue (0.1) to the second (0.2).
    const steps = out.flatMap((value, i) => {
      const step = value - (out[i - 1] ?? 0);
      return i > 0 && Math.abs(step) > 0.2 / F + 1e-6 ? [step] : [];
    });
    expect(steps).toHaveLength(1);
    expect(steps[0]).toBeCloseTo(0.1, 6);
  });

  test("cues spoken one after the other while the chapter plays: each from its place, in the same generation", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, plays, audios, audio } = setup();
    player.choose("a", true);
    publish(timeline([4], [quarters(3)], true, null, 1));
    audio.advance(0.3);
    player.tick();
    publish(timeline([4], [quarters(4)], true, null, 1));
    audio.advance(0.3);
    player.tick();
    expect(audios().map((m) => [m.generation, m.chapters.map((c) => c.from), m.limit])).toEqual([
      [1, [0], 3],
      [1, [3 * MIX], 4],
    ]);
    expect(plays()).toEqual([0]);
    audio.advance(3.6);
    expect(player.tick()).toMatchObject({ playback: "ended" });
  });

  test("a narrator that is late: playback holds at the position when fewer than 2 s are ready (#1022)", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, plays, audio } = setup();
    player.choose("a", true);
    publish(timeline([4], [quarters(2)], true, null, 1));
    expect(plays()).toEqual([0]);
    // At 0.3 s, 1.7 s are ready after the position: it holds there, and the indicator names the
    // speech after the delay.
    audio.advance(0.3);
    expect(player.tick()).toMatchObject({ playback: "playing", waiting: true, loading: false });
    audio.advance(0.2);
    expect(player.tick()).toMatchObject({ waiting: true, loading: true, wait: { kind: "speech" } });
    // The next cue: 2.7 s are ready, and it plays again from the place of the hold.
    publish(timeline([4], [quarters(3)], true, null, 1));
    expect(player.tick()).toMatchObject({ playback: "playing", waiting: false });
    expect(plays()).toEqual([0, 0.3]);
  });

  test("the 2 s rule goes across a chapter edge: 1 s at the end of a chapter and the first cues of the next chapter play (#1092)", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, plays, audio } = setup();
    player.choose("a", true);
    publish(timeline([4, 4], [done(4, 0), null], true, null, 1));
    player.seek(3);
    // Only 1 s is ready after the position: it waits.
    expect(player.tick()).toMatchObject({ waiting: true });
    // The next chapter is drawn, and its first 2 cues of 1 s are spoken: 3 s are ready.
    publish(timeline([4, 4], [done(4, 0), quarters(2)], true, null, 1));
    expect(plays().at(-1)).toBe(3);
    audio.advance(0.5);
    expect(player.tick()).toMatchObject({ playback: "playing", waiting: false });
  });

  test("the 2 s rule does not wait for the rest of a chapter: its first cues play while its last cue is not spoken (#1092)", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, plays, audio } = setup();
    player.choose("a", true);
    publish(timeline([4], [quarters(1)], true, null, 1));
    expect(plays()).toEqual([]);
    publish(timeline([4], [quarters(3)], true, null, 1));
    expect(plays()).toEqual([0]);
    audio.advance(0.5);
    expect(player.tick()).toMatchObject({ playback: "playing", waiting: false });
  });

  test("the picture and the time follow the sound at the speaker, and skip to it after a late frame", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, frames, audio } = setup();
    audio.latency = 0.2;
    player.choose("a", true);
    publish(timeline([4], [done(4, 0)], true, null, 1));
    // The sound starts at audio time 0; the speaker plays it 0.2 s later.
    audio.advance(0.1);
    expect(player.tick()?.now).toBeCloseTo(0);
    audio.advance(0.5);
    expect(player.tick()?.now).toBeCloseTo(0.4);
    // A frame 1.5 s late: the picture shows the frame of the sound, and skips the frames between.
    audio.advance(1.5);
    expect(player.tick()?.now).toBeCloseTo(1.9);
    expect(frames.at(-1)).toBeCloseTo(1.9 * 60);
    // The position that the build gets is the sound that the worklet makes: 0.2 s ahead.
    expect(player.position()).toBeCloseTo(2.1);
  });

  test("a new audio of a chapter that has not started: the page sends its new samples in the same generation", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, audios } = setup();
    player.choose("a", true);
    publish(timeline([4, 4], [done(4, 0), halves(false)], true, null, 1));
    publish(timeline([4, 4], [done(4, 0), halves(true)], true, null, 1));
    expect(audios().map((m) => [m.generation, m.chapters.map((c) => [c.index, c.from])])).toEqual([
      [
        1,
        [
          [0, 0],
          [1, 0],
        ],
      ],
      [1, [[1, 2 * MIX]]],
    ]);
  });

  test("a chapter before the position gets its drawing: the position moves with its chapter, and the sound plays on", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, plays, audios, out, audio } = setup();
    player.choose("a", true);
    publish(timeline([4, 4], [null, null], true, null, 1));
    player.seek(5);
    publish(timeline([4, 4], [null, done(4, 0)], true, null, 1));
    expect(plays()).toEqual([5]);
    audio.advance(0.5);
    expect(player.position()).toBeCloseTo(5.5);
    // Chapter 0 is 3 s, not 4: chapter 1 starts at 3.
    publish(timeline([3, 4], [{ length: 3, cues: [{ at: 0, length: 3, spoken: false }] }, done(4, 0)], true, null, 1));
    expect(player.position()).toBeCloseTo(4.5);
    expect(audios().at(-1)).toMatchObject({ generation: 2, shift: -1 });
    expect(plays()).toEqual([5]);
    audio.advance(0.5);
    expect(player.position()).toBeCloseTo(5);
    // The same samples at the same place of the chapter: no step but the rise.
    expect(largest(out)).toBeLessThanOrEqual(0.1 / F + 1e-6);
  });

  test("an edit of a picture alone: the new picture loads, and the sound does not change", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, plays, audios, loads, audio } = setup();
    player.choose("a", true);
    publish(timeline([4], [done(4, 0)], true, null, 1));
    audio.advance(1);
    publish(timeline([4], [{ ...done(4, 0), picture: 1 }], true, null, 1));
    expect(loads).toEqual([0, 0]);
    expect(plays()).toHaveLength(1);
    expect(audios()).toHaveLength(1);
  });

  test("an edit that moves a sound that plays: a new generation, with the cross-fade at the position", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, plays, audios, out, audio } = setup();
    player.choose("a", true);
    publish(timeline([6], [moved(3)], true, null, 1));
    audio.advance(1);
    // The second cue starts 1 s later: a wait before it.
    publish(timeline([7], [{ ...moved(4), length: 7 }], true, null, 1));
    expect(audios().map((m) => m.generation)).toEqual([1, 2]);
    expect(plays()).toEqual([0]);
    audio.advance(1);
    expect(player.tick()?.now).toBeCloseTo(2);
    expect(largest(out)).toBeLessThanOrEqual(0.1 / F + 1e-6);
  });

  test("a cue that loses its sound: the sound falls, and it waits for the new sound", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, plays, out, audio } = setup();
    player.choose("a", true);
    publish(timeline([4], [done(4, 0)], true, null, 1));
    audio.advance(1);
    publish(
      timeline(
        [4],
        [{ length: 4, cues: [{ at: 0, length: 4, spoken: false, version: 1 }], picture: 1 }],
        true,
        null,
        1,
      ),
    );
    audio.advance(1);
    expect(player.tick()).toMatchObject({ playback: "playing", waiting: true });
    expect(player.tick()?.now).toBeCloseTo(1, 1);
    expect(out.slice(1100)).toEqual(Array.from({ length: out.length - 1100 }, () => 0));
    expect(largest(out)).toBeLessThanOrEqual(0.1 / F + 1e-6);
    publish(timeline([4], [done(4, 1)], true, null, 1));
    expect(plays()).toEqual([0, expect.closeTo(1, 1)]);
  });
});

describe("the sound has no clicks", () => {
  test("the sound rises from 0 at its start, and a pause makes it fall to 0", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, out, audio } = setup();
    player.choose("a", true);
    publish(timeline([4, 4], [done(4, 0), done(4, 0)], false, null, 1));
    audio.advance(1);
    player.toggle();
    expect(player.tick()?.playback).toBe("paused");
    audio.advance(0.5);
    const rise = Array.from({ length: F }, (_, i) => (0.1 * (i + 1)) / F);
    near(out.slice(0, F), rise);
    // The fall starts at the next block of the audio thread, and the sound stays 0 after it.
    const fall = out.findIndex((value, i) => i >= 1000 && value < Math.fround(0.1));
    near(out.slice(fall, fall + F), [...rise.toReversed().slice(1), 0]);
    expect(out.slice(fall + F)).toEqual(Array.from({ length: out.length - fall - F }, () => 0));
  });

  test("a new sound of the cue that plays cross-fades with it, at the position", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, at, out, audio } = setup();
    player.choose("a", true);
    publish(timeline([4], [done(4, 0)], false, null, 1));
    audio.advance(2);
    // New words in the chapter: the old sound falls while the new one rises, at the position.
    publish(timeline([4], [done(4, 1)], false, null, 1));
    audio.advance(1);
    expect(at(1.9)).toBeCloseTo(0.1, 6);
    expect(at(2.2)).toBeCloseTo(0.11, 6);
    expect(largest(out)).toBeLessThanOrEqual(0.1 / F + 1e-6);
  });
});

describe("the chapter window", () => {
  test("when playback enters the next chapter, the player notifies the build at once and drops old drawings via view.remove", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, seeks, loads, removed, plays, audio } = setup();
    player.choose("a", true);
    publish(timeline([4, 4, 4], [done(4, 0), done(4, 0), null], true, null, 1));
    expect(loads).toEqual([0, 1]);
    audio.advance(0.5);
    player.tick();
    expect(seeks).toEqual([]);
    // Cross into chapter 1: notifies the build at once.
    audio.advance(3.55);
    player.tick();
    expect(seeks).toHaveLength(1);
    expect(seeks[0]?.chapter).toBe(1);
    expect(seeks[0]?.seconds).toBeCloseTo(0.05);
    // A tick less than 1 s later does not notify again.
    audio.advance(0.5);
    player.tick();
    expect(seeks).toHaveLength(1);
    // Build drops chapter 0 and adds chapter 2: view.remove(0) runs, and the sound plays on.
    publish(timeline([4, 4, 4], [null, done(4, 0), done(4, 0)], false, null, 1));
    expect(removed).toEqual([0]);
    expect(loads).toEqual([0, 1, 2]);
    expect(plays()).toEqual([0]);
    // Playback keeps advancing through chapter 1 and into chapter 2 without snapping back to 0.
    audio.advance(2);
    const mid = player.tick();
    expect(mid?.playback).toBe("playing");
    expect(mid?.now).toBeCloseTo(6.55);
    audio.advance(1.5);
    const ch2 = player.tick();
    expect(ch2?.playback).toBe("playing");
    expect(ch2?.now).toBeCloseTo(8.05);
    expect(seeks.map((place) => place.chapter)).toEqual([1, 1, 2]);
  });

  test("dropping the previous chapter at the exact chapter boundary does not start a new generation", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, seeks, audios, removed, audio } = setup();
    player.choose("a", true);
    publish(timeline([2, 2, 2], [done(2, 0), done(2, 0), null], true, null, 1));
    audio.advance(2);
    player.tick();
    expect(seeks).toEqual([{ chapter: 1, seconds: 0 }]);
    publish(timeline([2, 2, 2], [null, done(2, 0), done(2, 0)], false, null, 1));
    expect(removed).toEqual([0]);
    expect(audios().at(-1)).toMatchObject({ generation: 1, drop: [0] });
  });

  test("playing again after the video ended notifies the build to move back to chapter 0", async () => {
    await using run = await videoRun(await nodeEngine());
    const { player, publish, timeline, seeks, audio } = setup();
    player.choose("a", true);
    publish(timeline([4, 4], [done(4, 0), done(4, 0)], false, null, 1));
    audio.advance(4.5);
    player.tick();
    expect(seeks).toHaveLength(1);
    expect(seeks[0]?.chapter).toBe(1);
    audio.advance(4.5);
    expect(player.tick()?.playback).toBe("ended");
    const before = seeks.length;
    player.play();
    expect(seeks).toHaveLength(before + 1);
    expect(seeks.at(-1)).toEqual({ chapter: 0, seconds: 0 });
  });
});
