// The player with a fake of the videos (saved/host.ts), a fake audio clock and a fake output of the sound.

import { Capabilities } from "@beff/diy";
import { describe, expect, test } from "vitest";

import { AulaChapter, m, paragraph, say, show } from "@beff/aula";
import { readChapter, renderChapter, videoRun } from "@beff/aula/commands";
import { type FromOutput, SOUND_RATE, soundOutput, type ToOutput } from "@beff/aula-voice/prepared";
import { resolvedVideo, textOf } from "@beff/aula/test";
import {
  type CaptionBlock,
  getSamplerMemoized,
  memoryStorage,
  type RunStorageCapability,
  type SceneFile,
} from "aula-engine";
import type { ClockCapability } from "aula-engine/capability";
import { estimateNarration, pageEngine } from "aula-engine/test";

import type {
  AudioCapability,
  DocumentCapability,
  FilesCapability,
  PageAssetsCapability,
  PageCapability,
  ThreadCapability,
} from "../src/capabilities.ts";
import { type Clip, createPlayer, type View } from "../src/player.ts";
import { type ContextLike, fitOf, paint, type PathLike } from "../src/render/paint.ts";
import { THUMBNAIL, type ToRender } from "../src/render/protocol.ts";
import type { FromVideos, ToVideos } from "../src/saved/protocol.ts";
import { statePost } from "../src/saved/state-post.ts";
import type { HeardPiece, Place, PlayedClip, VideoState } from "../src/saved/state.ts";
import { transferables } from "../src/workers/transfer.ts";
import { emptyDocument, fakeRenderer, FILES, syncChannel, unused } from "./fixtures/page-bag.ts";
import { bytesOf, fakeSound } from "./fixtures/sound.ts";

/** A worker thread that never answers: the videos of the test answer on their port instead. */
const silentWorker = (): Worker =>
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the page uses only these members of a Worker
  ({
    postMessage: () => undefined,
    addEventListener: () => undefined,
    terminate: () => undefined,
  }) as unknown as Worker;

/** The samples in a second of the sound. */
const OUT = SOUND_RATE;
/** The samples of a piece of the fake sound. */
const PIECE = OUT / 4;

/** A chapter of the fake video. */
interface Part {
  /** Its length in seconds. */
  length: number;
  /** The seconds of its sound that are made, from its start. */
  sound: number;
  /** Its scene: another number is another scene. */
  picture: number;
  /** True: only the scene of the voice before a change. */
  stale?: boolean | null | undefined;
  /** The start of its heading and of each paragraph, in seconds from its start. */
  cues?: number[] | null | undefined;
  /** The clips of its `embed` items: start and length in seconds, and the file. */
  clips?: { at: number; seconds: number; path: string }[] | null | undefined;
  /** Its captions, in chapter-local seconds. */
  captions?: LocalBlock[] | null | undefined;
}

/** A caption block in chapter-local seconds, with the start of each word. */
interface LocalBlock {
  start: number;
  end: number;
  lines: string[];
  words: { text: string; start: number }[];
}

/** The time of video second `seconds`. */
const videoTime = (seconds: number) => ({ sample: Math.round(OUT * seconds), seconds });

/** `blocks` in video seconds, for a chapter that starts at `start`. */
const videoBlocks = (blocks: readonly LocalBlock[], start: number): CaptionBlock[] =>
  blocks.map((b) => ({
    start: videoTime(start + b.start),
    end: videoTime(start + b.end),
    lines: b.lines,
    shape: new Int32Array(),
    words: b.words.map((w) => ({ text: w.text, start: videoTime(start + w.start) })),
  }));

/** A chapter of `length` seconds with its scene and all its sound. */
const done = (length: number): Part => ({ length, sound: length, picture: 0 });
/** A chapter of `length` seconds with its scene, and the sound of its first `sound` seconds. */
const heard = (length: number, sound: number): Part => ({ length, sound, picture: 0 });
/** The scene of `part` by the voice before a change, with no sound. */
const stale = (part: Part): Part => ({ ...part, sound: 0, stale: true });

/** The value of `key` in `map`, made on its first use. */
function kept<T>(map: Map<string, T>, key: string, make: () => T): T {
  const old = map.get(key) ?? make();
  map.set(key, old);
  return old;
}

/** What a test says of the state of the videos. */
interface Told {
  working?: boolean | null | undefined;
  speed?: number | null | undefined;
  voice?: string | null | undefined;
  place?: Place | null | undefined;
  /** The level of the sound: another mix is another sound. */
  level?: number | null | undefined;
  /** False: the paint worker does not have the bitmaps of the new scenes yet (`prepare`). */
  bitmaps?: boolean | null | undefined;
}

/** What a test puts in the place of a part of the player: the time that the viewer hears, and the painter. */
interface Parts {
  heard: (time: number) => number;
  show: (seconds: number, ambientSeconds: number) => void;
}

/** Fake videos, a fake audio clock and a view that records what it shows. */
function setup(real?: Parts | null | undefined) {
  /** The videos' end of their port, and the number of the watch. */
  let port: MessagePort | null | undefined = null;
  let watch = 0;
  const states = statePost((message: FromVideos) => {
    port?.postMessage(message, []);
  });
  /** The pieces of the videos: one that did not change is the same object. */
  const pieces = new Map<string, HeardPiece>();
  const seeks: Place[] = [];
  /** The scenes that the paint worker has with no bitmaps, and what the player does when they are prepared. */
  const unprepared: number[] = [];
  let onPrepared: ((scene: number) => void) | null | undefined = null;
  /** The paint worker has the bitmaps of each scene. */
  const prepare = (): void => {
    for (const scene of unprepared.splice(0)) onPrepared?.(scene);
  };
  /** The videos' next state: the length of each chapter, and each chapter whose scene is loaded (null: not loaded). */
  const publish = (lengths: number[], parts: (Part | null | undefined)[], told?: Told | null | undefined): void => {
    const { working, speed, voice, level } = {
      working: told?.working ?? true,
      speed: told?.speed ?? 1,
      voice: told?.voice ?? "aula/george",
      level: told?.level ?? 0.1,
    };
    const starts = lengths.map((_, i) => lengths.slice(0, i).reduce((sum, length) => sum + length, 0));
    const duration = lengths.reduce((sum, length) => sum + length, 0);
    const video = {
      sampleRate: OUT,
      end: videoTime(duration),
      outlines: Int32Array.of(1, 2, 3),
      chapters: lengths.map((length, i) => {
        const [part, start] = [parts[i], starts[i] ?? 0];
        return {
          start: videoTime(start),
          end: videoTime(start + length),
          cues: (part?.cues ?? []).map((at) => ({ start: videoTime(start + at), end: videoTime(start + at + 1) })),
          clips: (part?.clips ?? []).map(({ at, seconds, path }) => ({
            path,
            file: path,
            kind: "video" as const,
            start: videoTime(start + at),
            end: videoTime(start + at + seconds),
          })),
          captions: videoBlocks(part?.captions ?? [], start),
        };
      }),
    };
    const chapters = parts.map((part, i) => {
      if (part == null) return null;
      return {
        scene: i * 100 + part.picture,
        width: 854,
        height: 480,
        background: "#000000",
        stale: part.stale ?? false,
      };
    });
    /** The end of the sound that is made in the chapter at video second `at`, from its start. */
    const made = (at: number): number => {
      const i = starts.findLastIndex((start) => start <= at);
      return (starts[i] ?? 0) + (parts[i]?.sound ?? 0);
    };
    const seconds = (PIECE / OUT) * speed;
    const row = Array.from({ length: Math.ceil(duration / seconds) }, (_, index) => {
      const part = { start: index * seconds, end: Math.min((index + 1) * seconds, duration) };
      if (made(part.start) < Math.min(part.end, duration) - 1e-9 && made(part.end - 1e-6) < part.end - 1e-9) return [];
      const size = Math.round(((part.end - part.start) / speed) * OUT);
      return kept(pieces, JSON.stringify([index, speed, level, voice, size]), () => ({
        index,
        start: index * PIECE,
        length: size,
        bytes: bytesOf(new Float32Array(size).fill(level)),
        part,
      }));
    });
    const state: VideoState = {
      working,
      // The videos are at the place that the player gave them last.
      place: told?.place ?? seeks.at(-1) ?? { chapter: 0, seconds: 0 },
      video,
      timeline: starts.map((start, i) => ({ title: `S${String(i)}`, start })),
      duration,
      voice,
      speed,
      theme: null,
      chapters,
      thumbnail: null,
      pieces: row.flat(),
      paragraphs: lengths.map(() => []),
      markdown: "",
    };
    states.send(watch, state);
    if (told?.bitmaps !== false) prepare();
  };
  const shown: (number | null | undefined)[] = [];
  /** The time and the ambient motion time of each `show`, in 1/60 seconds. */
  const frames: number[] = [];
  const ambientTimes: number[] = [];
  const clips: (Clip | null | undefined)[] = [];
  const loadedClips: (readonly PlayedClip[])[] = [];
  const loads: number[] = [];
  /** The messages of the chapters, as the paint worker gets them. */
  const added: Extract<ToRender, { kind: "add" }>[] = [];
  const removed: number[] = [];
  /** The chapters of each `transcript` call, a line for the title of each, then its blocks as
   * "start-end text @word starts". */
  const transcripts: string[][] = [];
  /** The chapters and the length of each seek bar that the view drew. */
  const bars: { starts: number[]; duration: number }[] = [];
  /** The audio clock: the samples that the output played. */
  let made = 0;
  let time = 0;
  /** The clock's state: the browser can stop it. */
  let clock: "running" | "suspended" = "running";
  const listeners: (() => void)[] = [];
  const hearers: ((message: FromOutput) => void)[] = [];
  /** The starts of the clock that the player asked for. */
  const resumes: number[] = [];
  /** Every message of the page to the output, and the messages that it did not take yet: it takes them before each block. */
  const sent: ToOutput[] = [];
  const pending: ToOutput[] = [];
  const output = fakeSound((message) => {
    for (const hearer of hearers) hearer(message);
  });
  /** The first sample of each millisecond that the output played. */
  const out: number[] = [];
  const take = (): void => {
    for (const message of pending.splice(0)) output.send(message);
  };
  const audio = {
    time: () => time,
    /** The audio thread renders `seconds` of sound, in blocks of a millisecond. Then the page gets the time of the sound. */
    advance: (seconds: number) => {
      if (clock !== "running") return;
      for (let left = Math.round(seconds * OUT); left > 0; left -= OUT / 1000) {
        take();
        const count = Math.min(OUT / 1000, left);
        made += count;
        time = made / OUT;
        out.push(output.render(count)[0] ?? NaN);
      }
      take();
      output.time();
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
  /** The videos' end of each port that the page makes: it answers a watch with the state of a video whose times
   * load, and keeps each seek. */
  const channel = (): MessageChannel => {
    const pair = syncChannel();
    pair.port1.addEventListener("message", (event: MessageEvent<ToVideos>) => {
      const message = event.data;
      if (message.kind === "watch") {
        port = pair.port1;
        watch = message.watch;
        states.start();
        publish([], []);
      } else if (message.kind === "seek") seeks.push(message.place);
    });
    return pair;
  };
  const capabilities = Capabilities.create<
    | AudioCapability
    | ClockCapability
    | DocumentCapability
    | FilesCapability
    | PageAssetsCapability
    | PageCapability
    | RunStorageCapability
    | ThreadCapability
  >({
    runStorage: memoryStorage(),
    clock: { now: unused, wall: unused, after: () => ({ [Symbol.dispose]: () => undefined }) },
    document: emptyDocument(),
    files: {
      files: () => FILES,
    },
    thread: {
      start: silentWorker,
      paint: new URL("https://host.example/site/assets/paint-worker.js"),
      bitmap: new URL("https://host.example/site/assets/bitmap-worker.js"),
      voice: null,
    },
    assets: { wasm: () => new Promise(() => undefined), voice: null, cache: { caches: null, subtle: null } },
    page: {
      channel,
      holdWake: (on) => {
        wake.on = on;
      },
      frame: unused,
      copy: unused,
      reload: unused,
      events: null,
      webApp: null,
      card: null,
      fullVideo: null,
      mode: { ofHost: false, watch: unused },
      onServer: unused,
      onError: unused,
      blobUrl: unused,
      userAgent: "test",
      player: "full",
    },
    audio: {
      failed: new Promise(() => undefined),
      close: () => undefined,
      resume: () => {
        resumes.push(time);
      },
      changed: (listener) => {
        listeners.push(listener);
      },
      check: () => undefined,
      now: () => time,
      heard: (at) => real?.heard(at) ?? Math.max(0, time - audio.latency),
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
    add: (index, { scene }, captions, ofChapter) => {
      loadedClips.push(ofChapter);
      // The message to the paint worker, as the worker gets it: the post moves the buffers.
      const message: Extract<ToRender, { kind: "add" }> = { kind: "add", index, id: scene, captions };
      added.push(structuredClone(message, { transfer: transferables(message) }));
      loads.push(index);
      unprepared.push(scene);
    },
    onPrepared: (listener) => {
      onPrepared = listener;
    },
    thumbnail: () => undefined,
    remove: (index) => {
      removed.push(index);
    },
    embed: (clip) => {
      clips.push(clip);
    },
    show: (index, seconds, ambientSeconds) => {
      shown.push(index);
      // In 1/60 seconds.
      frames.push(seconds * 60);
      ambientTimes.push(ambientSeconds * 60);
      if (index === 0) real?.show(seconds, ambientSeconds);
    },
    clear: () => undefined,
    chapters: (chapters, duration) => {
      bars.push({ starts: chapters.map((chapter) => chapter.start), duration });
    },
    working: () => undefined,
    article: () => undefined,
    watched: () => undefined,
    ended: () => undefined,
    transcript: (chapters) => {
      transcripts.push(
        chapters.flatMap(({ title, start, blocks }) => [
          `# ${title} @${String(start)}`,
          ...blocks.map(
            (b) =>
              `${String(b.start.seconds)}-${String(b.end.seconds)} ${b.lines.join("\n")} @${b.words.map((w) => String(w.start?.seconds)).join(",")}`,
          ),
        ]),
      );
    },
  };
  const player = createPlayer(capabilities, view);
  /** The position of each play command, at speed 1. */
  const plays = (): number[] => sent.flatMap((message) => (message.kind === "play" ? [message.at / OUT] : []));
  /** The audio messages that change the pieces: the first message of a video has none. */
  const audios = (): Extract<ToOutput, { kind: "audio" }>[] =>
    sent.filter(
      (message): message is Extract<ToOutput, { kind: "audio" }> =>
        message.kind === "audio" && (message.pieces.length > 0 || message.drop.length > 0),
    );
  return {
    player,
    publish,
    prepare,
    seeks,
    plays,
    audios,
    out,
    shown,
    frames,
    ambientTimes,
    audio,
    loads,
    added,
    removed,
    clips,
    loadedClips,
    wake,
    bars,
    transcripts,
  };
}

/** A chapter of 4 s with two captions: "<text> one" from 0 to 1.5 s, and "<text> two" from 2 to 4 s. */
const captioned = (text: string): Part => ({
  ...done(4),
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

/** A move of 3 seconds: two boxes, and a red arrow from one to the other. */
const arrowMove = (s: m.Scene): void => {
  const a = m.Square({ sideLength: 1 }).shift([-4, 0]);
  const b = m.Square({ sideLength: 1 }).shift([0, 0]);
  const arrow = m.alwaysRedraw(() => m.Arrow(a.getRight(), b.getLeft(), { color: "#ff0000" }));
  s.add(a, b, arrow);
  s.play(a.animate.shift([3, 0]), b.animate.shift([3, 0]), { runTime: 3, rateFunc: m.linear });
};

/** A chapter with no play. */
const quiet = () => [paragraph({}, {}), say`A shape moves.`, show`nothing``50%`(() => undefined)];

/** The scene of a chapter that starts with `arrowMove`. */
async function arrowScene(): Promise<SceneFile> {
  const project = await resolvedVideo({
    title: "Move",
    theme: { picture: { card: arrowMove } },
    chapters: [
      AulaChapter({ id: "move", heading: say`Move`, metaphor: "a move", ambientMotion: "off", timeline: quiet }),
    ],
  });
  const read = readChapter(project, 1, {});
  if (read.value == null) throw new Error("the chapter did not read");
  const narration = estimateNarration(await pageEngine(), project, [textOf(project, 0), read.value], 1);
  const scene = renderChapter(project, 1, { narration }).value?.scene;
  if (scene == null) throw new Error("the chapter did not draw");
  return scene;
}

/** A canvas that keeps the place of the points of each red shape, from left to right. */
function redCanvas() {
  let red: number[] = [];
  let [a, c, e] = [1, 0, 0];
  class Path implements PathLike {
    points: [number, number][] = [];
    moveTo(x: number, y: number): void {
      this.points.push([x, y]);
    }
    bezierCurveTo(_x1: number, _y1: number, _x2: number, _y2: number, x: number, y: number): void {
      this.points.push([x, y]);
    }
    closePath(): void {}
  }
  const keep = (path: Path, style: unknown): void => {
    if (style === "rgb(255 0 0)") red.push(...path.points.map(([x, y]) => a * x + c * y + e));
  };
  /** The path that the painter draws on the context itself. */
  let own = new Path();
  const context: ContextLike<Path, null> = {
    canvas: null,
    moveTo: (x, y) => {
      own.moveTo(x, y);
    },
    bezierCurveTo: (...points) => {
      own.bezierCurveTo(...points);
    },
    closePath: () => undefined,
    setTransform: (...at) => {
      [a, , c, , e] = at;
    },
    fillStyle: "",
    strokeStyle: "",
    globalAlpha: 1,
    globalCompositeOperation: "source-over",
    imageSmoothingEnabled: true,
    imageSmoothingQuality: "low",
    lineWidth: 1,
    lineCap: "butt",
    lineJoin: "miter",
    miterLimit: 10,
    fillRect: () => undefined,
    clearRect: () => undefined,
    fill: (path: Path | CanvasFillRule) => keep(typeof path === "string" ? own : path, context.fillStyle),
    stroke: (path?: Path | null | undefined) => keep(path ?? own, context.strokeStyle),
    save: () => undefined,
    restore: () => undefined,
    beginPath: () => {
      own = new Path();
    },
    rect: () => undefined,
    clip: () => undefined,
    drawImage: () => undefined,
  };
  return {
    context,
    newPath: () => new Path(),
    /** The place of the tip of the arrow in the last picture. */
    tip: (): number => {
      const right = Math.max(...red);
      red = [];
      return right;
    },
  };
}

/** The output of the page on an element that tells its time in steps of 10 ms, and up to 2 ms wrong. */
function steppedAudio() {
  const at = { page: 0 };
  let started = 0;
  let paused = true;
  let place = 0;
  const events = new Map<string, () => void>();
  const listen = (type: string, listener: () => void): void => {
    events.set(type, listener);
  };
  const buffer = {
    updating: false,
    timestampOffset: 0,
    appendBuffer: () => undefined,
    remove: () => undefined,
    addEventListener: listen,
  };
  const element = {
    get currentTime() {
      const block = Math.floor((at.page - started) / 10);
      return place + (paused ? 0 : block / 100 + 0.002 * Math.sin(block * 2.4));
    },
    set currentTime(to: number) {
      place = to;
    },
    duration: Infinity,
    get paused() {
      return paused;
    },
    play: () => {
      paused = false;
      started = at.page;
      return Promise.resolve();
    },
    pause: () => {
      paused = true;
    },
    addEventListener: listen,
  };
  const browser = {
    performance: { now: () => at.page },
    URL: { createObjectURL: () => "blob:", revokeObjectURL: () => undefined },
    Audio: function () {
      return element;
    },
    MediaSource: function () {
      return {
        readyState: "open",
        addEventListener: listen,
        addSourceBuffer: () => buffer,
      };
    },
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- plain fake of the browser subset that the output uses
  const audio = soundOutput(browser as unknown as Parameters<typeof soundOutput>[0]);
  events.get("sourceopen")?.();
  audio.send({
    kind: "audio",
    generation: 1,
    pieces: [{ index: 0, start: 0, length: 10 * SOUND_RATE, bytes: new Uint8Array() }],
    drop: [],
    limit: 10 * SOUND_RATE,
    last: true,
  });
  events.get("updateend")?.();
  audio.send({ kind: "play", id: 1, at: 0 });
  events.get("seeked")?.();
  return { at, audio };
}

describe("the player", () => {
  test("an arrow that follows two boxes moves at each refresh of a screen of 60, 90, 120, 144 and 180 Hz, by the same distance", async () => {
    await using _run = await videoRun(await pageEngine());
    const scene = await arrowScene();
    const module = await getSamplerMemoized(await pageEngine());
    for (const rate of [60, 90, 120, 144, 180]) {
      using sampler = module.load(scene);
      const canvas = redCanvas();
      const loaded = { info: sampler.info, paths: new Map(), textures: [] };
      const fit = fitOf(sampler.info.width, sampler.info.height, 1920, 1080);
      const tools = {
        newPath: canvas.newPath,
        pick: () => 0,
        canvas: () => ({ context: canvas.context, image: null }),
      };
      const tips: number[] = [];
      const client = fakeRenderer((message) => {
        if (message.kind !== "show") throw new Error("only pictures");
        paint(canvas.context, sampler.frame(message.seconds, message.ambientSeconds, "world"), loaded, fit, tools);
        tips.push(canvas.tip());
        return Promise.resolve(null);
      });
      const { at, audio: sound } = steppedAudio();
      const { player, publish, audio } = setup({
        heard: (time) => {
          sound.check();
          return sound.heard(time);
        },
        show: (seconds, ambientSeconds) =>
          client.show({ kind: "show", index: 0, seconds, ambientSeconds, behind: "world" }),
      });
      player.choose("a", true);
      publish([4], [done(4)]);
      let played = 0;
      for (let k = 1; k <= 2.5 * rate; k++) {
        at.page = (k * 1000) / rate;
        audio.advance((Math.floor(at.page) - played) / 1000);
        played = Math.floor(at.page);
        player.tick(at.page, client.ahead(at.page));
        for (let i = 0; i < 10; i++) await Promise.resolve();
      }
      // The 2 seconds in the middle of the move: a picture at each refresh. The arrow goes 1 unit (1080 / 8 pixels) in
      // a second.
      const steps = tips.slice(-2 * rate).map((tip, i, all) => (tip - (all[i - 1] ?? NaN)) / (1080 / 8 / rate));
      expect(tips.length).toBeGreaterThan(2.4 * rate);
      for (const step of steps.slice(1)) expect(Math.abs(step - 1), `${String(rate)} Hz`).toBeLessThan(0.1);
    }
  });

  test("the picture is of the sound at the time when it is on the screen, at each speed; a pause and a seek of a paused player show their own place, and the picture stops at the end", () => {
    const { player, publish, audio } = setup();
    player.speed(2);
    player.choose("a", true);
    publish([4, 4], [done(4), done(4)], { speed: 2 });
    audio.advance(1);
    // 0.03 s of sound is 0.06 video seconds at 2×.
    expect(player.tick(0, 0.03)?.now).toBeCloseTo(2.06);
    audio.advance(2.99);
    expect(player.tick(0, 0.03)?.now).toBe(8);
    player.seek(3);
    audio.advance(0.5);
    player.pause();
    const paused = player.position();
    audio.advance(0.5);
    expect(player.tick(0, 0.03)?.now).toBe(paused);
    player.seek(5);
    expect(player.tick(0, 0.03)?.now).toBe(5);
  });

  test("the transcript is every chapter with its title, its start and its blocks, and another voice gives other times", async () => {
    await using _run = await videoRun(await pageEngine());
    const { player, publish, transcripts } = setup();
    player.choose("a", false);
    publish([4, 4], [captioned("A"), captioned("B")]);
    const second = ["# S1 @4", "4-5.5 B one @4,5", "6-8 B two @6,7"];
    expect(transcripts.at(-1)).toEqual(["# S0 @0", "0-1.5 A one @0,1", "2-4 A two @2,3", ...second]);
    publish([5, 4], [captioned("A"), captioned("B")], { voice: "acme/hugh" });
    expect(transcripts.at(-1)?.slice(3)).toEqual(["# S1 @5", "5-6.5 B one @5,6", "7-9 B two @7,8"]);
  });

  test("at 2× the ambient motion keeps its 1× pace: its time is the time of the audio, the same after a pause and a seek as at a fresh start", async () => {
    await using _run = await videoRun(await pageEngine());
    const { player, publish, audio, frames, ambientTimes } = setup();
    player.speed(2);
    player.choose("a", true);
    publish([8], [done(8)], { speed: 2 });
    audio.advance(1);
    player.tick(0, 0);
    // 1 s of audio is 2 video seconds: 120/60 s of the chapter, and the ambient motion of 60/60 s.
    expect(frames.at(-1)).toBeCloseTo(120, 6);
    expect(ambientTimes.at(-1)).toBeCloseTo(60, 6);
    // The fake clock has 1000 samples a second: steps of 3/60 s are whole samples.
    for (let i = 0; i < 5; i++) {
      const before = ambientTimes.at(-1) ?? NaN;
      audio.advance(3 / 60);
      player.tick(0, 0);
      expect((ambientTimes.at(-1) ?? NaN) - before).toBeCloseTo(3, 6);
    }
    // A pause stops the position, so it stops the ambient motion.
    player.pause();
    player.tick(0, 0);
    const paused = ambientTimes.at(-1) ?? NaN;
    audio.advance(1);
    player.tick(0, 0);
    expect(ambientTimes.at(-1)).toBe(paused);
    expect(paused).toBeCloseTo((frames.at(-1) ?? NaN) / 2, 6);
    // A seek to video second 3: the ambient motion of a fresh start there.
    player.seek(3);
    player.tick(0, 0);
    const fresh = setup();
    fresh.player.speed(2);
    fresh.player.choose("a", false);
    fresh.publish([8], [done(8)], { speed: 2 });
    fresh.player.seek(3);
    fresh.player.tick(0, 0);
    expect(ambientTimes.at(-1)).toBeCloseTo(90, 6);
    expect(fresh.ambientTimes.at(-1)).toBe(ambientTimes.at(-1));
  });

  test("a change of the speed waits at the position until the state has it, then plays on from the same place", async () => {
    await using _run = await videoRun(await pageEngine());
    const { player, publish, audio, plays } = setup();
    player.choose("a", true);
    publish([4, 4], [done(4), done(4)], { working: false });
    audio.advance(1);
    expect(player.tick(0, 0)?.now).toBeCloseTo(1, 2);
    player.speed(1.5);
    // The sound at 1× stops at once: the player waits at video second 1.
    audio.advance(0.5);
    let moment = player.tick(0, 0);
    expect(moment?.waiting).toBe(true);
    expect(moment?.now).toBeCloseTo(1, 1);
    // A state at the old speed with no work is not a worker that does nothing: the player waits for the new speed.
    publish([4, 4], [done(4), done(4)], { working: false });
    audio.advance(0.1);
    expect(player.tick(0, 0)?.waiting).toBe(true);
    // The state at 1.5×: it plays from the same place, 1.5 video seconds a second.
    publish([4, 4], [done(4), done(4)], { working: false, speed: 1.5 });
    audio.advance(0.1);
    moment = player.tick(0, 0);
    expect(moment?.waiting).toBe(false);
    // At speed 1.5, a sample of the sound is 1.5 samples of the video.
    const start = (plays().at(-1) ?? NaN) * 1.5;
    expect(start).toBeCloseTo(1, 1);
    // The play started with the state, 0.1 s before: 1.1 s of real time is 1.65 video seconds.
    audio.advance(1);
    expect(player.tick(0, 0)?.now).toBeCloseTo(start + 1.65, 1);
  });

  test("the caption of a frame is the block at the position and its word, in its chapter; none between two", async () => {
    await using _run = await videoRun(await pageEngine());
    const { player, publish, audio } = setup();
    player.choose("a", true);
    publish([4, 4], [captioned("A"), captioned("B")]);
    audio.advance(1.1);
    expect(player.tick(0, 0)?.caption).toEqual({ chapter: 0, block: 0, word: 1 });
    audio.advance(0.7);
    expect(player.tick(0, 0)?.caption).toBeNull();
    audio.advance(1);
    expect(player.tick(0, 0)?.caption).toEqual({ chapter: 0, block: 1, word: 0 });
    player.seek(5);
    audio.advance(0.2);
    expect(player.tick(0, 0)?.caption).toEqual({ chapter: 1, block: 0, word: 1 });
  });

  test("a clip of an embed item shows over the picture while the position is in its time, and plays with the clock", async () => {
    await using _run = await videoRun(await pageEngine());
    const { player, publish, clips, loadedClips, audio } = setup();
    player.choose("a", true);
    publish([8], [{ ...done(8), clips: [{ at: 2, seconds: 3, path: "clips/a.mp4" }] }]);
    // The page gets the clip with the chapter, before it shows.
    expect(loadedClips).toEqual([[expect.objectContaining({ path: "clips/a.mp4", kind: "video" })]]);
    audio.advance(1);
    player.tick(0, 0);
    expect(clips.at(-1)).toBeNull();
    audio.advance(2);
    player.tick(0, 0);
    expect(clips.at(-1)).toMatchObject({ chapter: 0, place: 0, playing: true });
    expect(clips.at(-1)?.offset).toBeCloseTo(1);
    // A pause holds the clip at its frame.
    player.pause();
    player.tick(0, 0);
    expect(clips.at(-1)).toMatchObject({ playing: false });
    expect(clips.at(-1)?.offset).toBeCloseTo(1);
    // A seek into the clip shows its frame there, and past the clip shows none.
    player.seek(4);
    player.tick(0, 0);
    expect(clips.at(-1)?.offset).toBeCloseTo(2);
    player.seek(5.5);
    player.tick(0, 0);
    expect(clips.at(-1)).toBeNull();
  });

  test("the screen stays on while the viewer wants playback: not while paused, nor at the end", async () => {
    await using _run = await videoRun(await pageEngine());
    const { player, publish, audio, wake } = setup();
    player.choose("a", false);
    expect(wake.on).toBe(false);
    player.play();
    // It waits for the video: the viewer wants playback.
    expect(wake.on).toBe(true);
    publish([4], [done(4)]);
    audio.advance(1);
    player.tick(0, 0);
    expect(wake.on).toBe(true);
    player.pause();
    expect(wake.on).toBe(false);
    player.play();
    expect(wake.on).toBe(true);
    audio.advance(3.5);
    expect(player.tick(0, 0)).toMatchObject({ playback: "ended" });
    expect(wake.on).toBe(false);
  });

  test("the paint worker gets the place one time for each second of play, and none while paused", async () => {
    await using _run = await videoRun(await pageEngine());
    const { player, publish, seeks, audio } = setup();
    expect(player.position()).toBe(0);
    player.choose("a", true);
    publish([4, 4], [done(4), done(4)]);
    for (let i = 0; i < 25; i++) {
      audio.advance(0.1);
      player.tick(0, 0);
    }
    expect(player.position()).toBeCloseTo(2.5);
    const places = [
      [0, 1],
      [0, 2],
    ];
    expect(seeks.map(({ chapter, seconds }) => [chapter, Math.round(seconds * 10) / 10])).toEqual(places);
    player.pause();
    for (let i = 0; i < 25; i++) {
      audio.advance(0.1);
      player.tick(0, 0);
    }
    expect(seeks).toHaveLength(2);
  });

  test("the seek bar is drawn again when only the length of the video changes: its ticks move", async () => {
    await using _run = await videoRun(await pageEngine());
    const { player, publish, bars } = setup();
    player.choose("a", false);
    publish([4, 4], [done(4), null]);
    // The last chapter is longer by another voice.
    publish([4, 6], [done(4), null]);
    expect(bars.slice(-2)).toEqual([
      { starts: [0, 4], duration: 8 },
      { starts: [0, 4], duration: 10 },
    ]);
  });

  test("two chapters whose scenes come at the same time each give the paint worker the captions of the video", async () => {
    await using _run = await videoRun(await pageEngine());
    const { player, publish, added } = setup();
    player.choose("a", true);
    publish([4, 4], [done(4), done(4)]);
    expect(added.map(({ index, captions }) => [index, [...captions.outlines]])).toEqual([
      [0, [1, 2, 3]],
      [1, [1, 2, 3]],
    ]);
  });

  test("plays chapters back to back, and waits at the end of the ready part", async () => {
    await using _run = await videoRun(await pageEngine());
    const { player, publish, plays, audio } = setup();
    player.choose("a", true);
    expect(player.tick(0, 0)).toMatchObject({ now: 0, playback: "starting" });
    publish([4, 4], [done(4), null]);
    expect(plays()).toEqual([0]);
    audio.advance(1);
    expect(player.tick(0, 0)).toMatchObject({ now: 1, playback: "playing" });
    audio.advance(3.5);
    expect(player.tick(0, 0)).toMatchObject({ now: 4, playback: "playing", waiting: true });
    publish([4, 4], [done(4), done(4)], { working: false });
    expect(plays()).toEqual([0, 4]);
    audio.advance(1);
    expect(player.tick(0, 0)?.playback).toBe("playing");
    expect(player.tick(0, 0)?.now).toBeCloseTo(5);
    audio.advance(3.5);
    expect(player.tick(0, 0)).toMatchObject({ now: 8, playback: "ended" });
  });

  test("a start of the clock out of a click waits, and each click asks the browser again", async () => {
    await using _run = await videoRun(await pageEngine());
    const { player, publish, plays, audio } = setup();
    // The player plays out of a click, and the browser holds the clock.
    audio.set("suspended");
    player.choose("a", true);
    publish([4], [done(4)], { working: false });
    expect(audio.resumes).toHaveLength(1);
    expect(player.tick(0, 0)?.playback).toBe("held");
    // A click on play asks again, while the first start still waits.
    player.toggle();
    expect(audio.resumes).toHaveLength(2);
    expect(player.tick(0, 0)?.playback).toBe("held");
    audio.set("running");
    expect(plays()).toHaveLength(1);
    expect(player.tick(0, 0)?.playback).toBe("playing");
  });

  test("unlock starts the clock when it does not run, and only then", async () => {
    await using _run = await videoRun(await pageEngine());
    const { player, audio } = setup();
    player.unlock();
    expect(audio.resumes).toEqual([]);
    audio.set("suspended");
    player.unlock();
    expect(audio.resumes).toHaveLength(1);
  });

  test("a video chosen with no play stays paused at 0:00, shows its thumbnail with no sound made, and plays on a click", async () => {
    await using _run = await videoRun(await pageEngine());
    const { player, publish, plays, shown, audio } = setup();
    // Before a click, the browser holds the clock.
    audio.set("suspended");
    player.choose("a", false);
    expect(audio.resumes).toEqual([]);
    expect(player.tick(0, 0)).toMatchObject({ now: 0, playback: "paused" });
    publish([4, 4], [heard(4, 0), null]);
    expect(player.tick(0, 0)).toMatchObject({ now: 0, playback: "paused", center: "start" });
    expect(shown.at(-1)).toBe(THUMBNAIL);
    publish([4, 4], [done(4), null]);
    expect(plays()).toEqual([]);
    player.play();
    expect(audio.resumes).toHaveLength(1);
    expect(player.tick(0, 0)?.playback).toBe("held");
    audio.set("running");
    expect(plays()).toEqual([0]);
    expect(player.tick(0, 0)?.playback).toBe("playing");
  });

  test("a video with a start stays at its paragraph when another voice moves the timeline, until the viewer seeks", async () => {
    await using _run = await videoRun(await pageEngine());
    const { player, publish, seeks } = setup();
    const said = (second: number): Part => ({ ...done(6), cues: [0, second] });
    player.choose("a", false, { chapterNumber: 1, number: 1 });
    publish([4, 6], [null, said(3)]);
    expect(player.tick(0, 0)).toMatchObject({ now: 7, playback: "paused" });
    expect(seeks.at(-1)).toEqual({ chapter: 1, seconds: 3 });
    publish([3.5, 6], [done(3.5), said(3)], { voice: "acme/hugh" });
    expect(player.tick(0, 0)).toMatchObject({ now: 6.5, playback: "paused" });
    publish([3.5, 6], [done(3.5), said(2)], { voice: "aula/george" });
    expect(player.tick(0, 0)).toMatchObject({ now: 5.5, playback: "paused" });
    // The place of a seek is in its chapter: it moves only with the chapter.
    player.seek(6);
    publish([4, 6], [done(4), said(3)], { voice: "acme/hugh" });
    expect(player.tick(0, 0)).toMatchObject({ now: 6.5, playback: "paused" });
  });

  test("a video with a start plays from its paragraph, and then the timeline does not move it back", async () => {
    await using _run = await videoRun(await pageEngine());
    const { player, publish, plays } = setup();
    const said: Part = { ...done(6), cues: [0, 2] };
    player.choose("a", true, { chapterNumber: 1, number: 1 });
    publish([4, 6], [done(4), said]);
    expect(plays()).toEqual([6]);
    publish([4.5, 6], [done(4.5), said]);
    expect(player.tick(0, 0)).toMatchObject({ now: 6.5, playback: "playing" });
    expect(plays()).toEqual([6]);
  });

  test("a chosen video is starting until its first sound, then playing; a later wait stays playing", async () => {
    await using _run = await videoRun(await pageEngine());
    const { player, publish, plays } = setup();
    player.choose("a", true);
    expect(player.tick(0, 0)?.playback).toBe("starting");
    publish([4, 4, 4], [null, null, null]);
    expect(player.tick(0, 0)?.playback).toBe("starting");
    publish([4, 4, 4], [done(4), null, null]);
    expect(plays()).toHaveLength(1);
    expect(player.tick(0, 0)?.playback).toBe("playing");
    // A seek into a chapter that is not loaded: it waits, with no state of its own.
    player.seek(9);
    expect(player.tick(0, 0)).toMatchObject({ now: 9, playback: "playing" });
    // Another video starts again.
    player.choose("b", true);
    expect(player.tick(0, 0)?.playback).toBe("starting");
  });

  test("it waits while a wanted chapter is not ready, and not while it plays, pauses or holds no clock", async () => {
    await using _run = await videoRun(await pageEngine());
    const { player, publish, audio } = setup();
    player.choose("a", false);
    publish([4, 4, 4], [done(4), done(4), null]);
    // Paused: no wait.
    expect(player.tick(0, 0)).toMatchObject({ waiting: false, chapter: 0 });
    // A click on a chapter that is ready: it plays at once, with no wait.
    player.chapter(4);
    expect(player.tick(0, 0)).toMatchObject({ waiting: false, chapter: 1, playback: "playing" });
    // A click on a chapter that is not loaded: it waits for it.
    player.chapter(8);
    expect(player.tick(0, 0)).toMatchObject({ waiting: true, chapter: 2 });
    publish([4, 4, 4], [done(4), done(4), done(4)]);
    expect(player.tick(0, 0)).toMatchObject({ waiting: false, chapter: 2, playback: "playing" });
    // A pause during a wait: no wait. (The sound stalls at once where nothing is ready.)
    player.seek(0);
    publish([4, 4, 4], [null, null, done(4)]);
    audio.advance(0.1);
    expect(player.tick(0, 0)?.waiting).toBe(true);
    player.pause();
    expect(player.tick(0, 0)?.waiting).toBe(false);
    // The browser holds the clock: the page waits for a click, not for the video.
    audio.set("suspended");
    player.play();
    expect(player.tick(0, 0)?.waiting).toBe(false);
    audio.set("running");
    publish([4, 4, 4], [null, null, done(4)]);
    expect(player.tick(0, 0)?.waiting).toBe(true);
  });

  test("the indicator of a click on a new chapter: it shows after the delay, a pause hides it, a play shows it again, and the sound ends it", async () => {
    await using _run = await videoRun(await pageEngine());
    const { player, publish, audio } = setup();
    player.choose("a", true);
    publish([4, 4, 4], [done(4), done(4), null]);
    audio.advance(1);
    expect(player.tick(0, 0)).toMatchObject({ playback: "playing", loading: false });
    // A pause and a play of a ready part: no wait, and the position holds while paused.
    player.pause();
    const at = player.tick(0, 0)?.now ?? 0;
    audio.advance(1);
    expect(player.tick(0, 0)).toMatchObject({ playback: "paused", now: at, waiting: false, loading: false });
    player.play();
    audio.advance(0.3);
    expect(player.tick(0, 0)).toMatchObject({ playback: "playing", waiting: false, loading: false });
    // A click on chapter 2, which is not loaded.
    player.chapter(8);
    expect(player.tick(0, 0)).toMatchObject({ waiting: true, loading: false, chapter: 2 });
    audio.advance(0.2);
    expect(player.tick(0, 0)).toMatchObject({
      playback: "playing",
      loading: true,
      wait: { kind: "picture", chapter: 2 },
    });
    player.pause();
    expect(player.tick(0, 0)).toMatchObject({ playback: "paused", waiting: false, loading: false, wait: null });
    player.play();
    expect(player.tick(0, 0)).toMatchObject({ playback: "playing", waiting: true, loading: false });
    audio.advance(0.2);
    expect(player.tick(0, 0)).toMatchObject({ loading: true, chapter: 2 });
    publish([4, 4, 4], [done(4), done(4), done(4)]);
    audio.advance(0.1);
    expect(player.tick(0, 0)).toMatchObject({ playback: "playing", waiting: false, loading: false, wait: null });
    // The end of the video.
    audio.advance(4);
    expect(player.tick(0, 0)).toMatchObject({ playback: "ended", waiting: false, loading: false, wait: null });
  });

  test("the start rule: it plays when 2 s of sound are ready after the position, or the rest of the video", async () => {
    await using _run = await videoRun(await pageEngine());
    const { player, publish, plays } = setup();
    player.choose("a", true);
    publish([4, 2], [heard(4, 1), done(2)]);
    expect(plays()).toEqual([]);
    expect(player.tick(0, 0)).toMatchObject({ now: 0, playback: "starting" });
    publish([4, 2], [heard(4, 2), done(2)]);
    expect(plays()).toEqual([0]);
    // The last 1 s of the video plays at once.
    player.seek(5);
    expect(plays().at(-1)).toBe(5);
    expect(player.tick(0, 0)).toMatchObject({ now: 5, playback: "playing" });
  });

  test("the 2 s go across the edge of a chapter", async () => {
    await using _run = await videoRun(await pageEngine());
    const { player, publish, seeks, plays, audios } = setup();
    player.choose("a", true);
    publish([4, 10, 4], [null, null, null]);
    player.seek(13);
    expect(seeks).toEqual([{ chapter: 1, seconds: 9 }]);
    // Only 1 s is ready after the seek point.
    publish([4, 10, 4], [null, done(10), null]);
    expect(player.tick(0, 0)).toMatchObject({ now: 13, playback: "starting" });
    expect(plays()).toEqual([]);
    publish([4, 10, 4], [null, done(10), heard(4, 1)]);
    expect(plays()).toEqual([13]);
    expect(audios().map((sent) => sent.generation)).toEqual([1, 1]);
  });

  test("a wait names the first step that blocks the sound: the times of the video, a picture, the sound", async () => {
    await using _run = await videoRun(await pageEngine());
    const { player, publish, audio } = setup();
    player.choose("a", true);
    audio.advance(0.2);
    expect(player.tick(0, 0)).toMatchObject({ loading: true, wait: { kind: "video" } });
    publish([4, 4], [done(4), null]);
    player.seek(5);
    audio.advance(0.2);
    expect(player.tick(0, 0)).toMatchObject({ loading: true, chapter: 1, wait: { kind: "picture", chapter: 1 } });
    publish([4, 4], [done(4), heard(4, 1.5)]);
    expect(player.tick(0, 0)).toMatchObject({ loading: true, wait: { kind: "sound", chapter: 1 } });
  });

  test("a chapter plays only when it is prepared: a loaded one with no bitmaps is not in the ready parts, and the wait is for its picture", async () => {
    await using _run = await videoRun(await pageEngine());
    const { player, publish, prepare, audio } = setup();
    player.choose("a", true);
    publish([4, 4], [done(4), null]);
    publish([4, 4], [done(4), done(4)], { bitmaps: false });
    player.seek(5);
    audio.advance(0.2);
    expect(player.tick(0, 0)).toMatchObject({
      loading: true,
      ready: [{ start: 0, end: 4 }],
      wait: { kind: "picture", chapter: 1 },
    });
    prepare();
    audio.advance(0.2);
    expect(player.tick(0, 0)).toMatchObject({ playback: "playing", waiting: false, ready: [{ start: 0, end: 8 }] });
  });

  test("a pick of a voice is one wait at the position: the old voice stops at once, and it plays when 2 s of the new voice are ready", async () => {
    await using _run = await videoRun(await pageEngine());
    const { player, publish, audio, shown } = setup();
    const voice = "acme/hugh";
    const picture = { waiting: true, loading: true, wait: { kind: "picture", chapter: 0 } };
    player.choose("a", true);
    publish([4, 4], [done(4), done(4)]);
    audio.advance(1);
    player.tick(0, 0);
    const at = player.tick(0, 0)?.now ?? 0;
    expect(at).toBeGreaterThan(0.5);
    // The pick: the videos still have the old voice, also in a new state.
    player.expect(voice);
    audio.advance(0.5);
    expect(player.tick(0, 0)).toMatchObject(picture);
    publish([4, 4], [done(4), done(4)], { working: false });
    audio.advance(0.5);
    expect(player.tick(0, 0)).toMatchObject(picture);
    // The times of the new voice: the scenes of the old voice stay in the picture.
    publish([4, 4], [stale(done(4)), stale(done(4))], { voice });
    audio.advance(0.5);
    expect(player.tick(0, 0)).toMatchObject(picture);
    expect(shown.at(-1)).toBe(0);
    // The scene of the new voice, and then its sound. The position did not move during the wait.
    publish([4, 4], [{ ...heard(4, 0), picture: 1 }, stale(done(4))], { voice });
    expect(player.tick(0, 0)).toMatchObject({ loading: true, wait: { kind: "sound", chapter: 0 } });
    expect(player.tick(0, 0)?.now).toBeCloseTo(at, 1);
    // 3 seconds of chapter 0 are left: it plays, and it does not wait for chapter 1.
    publish([4, 4], [{ ...done(4), picture: 1 }, stale(done(4))], { voice });
    audio.advance(0.5);
    player.tick(0, 0);
    expect(player.tick(0, 0)).toMatchObject({ playback: "playing", waiting: false, wait: null });
    expect(player.tick(0, 0)?.now).toBeGreaterThan(at + 0.2);
    publish(
      [4, 4],
      [
        { ...done(4), picture: 1 },
        { ...done(4), picture: 1 },
      ],
      { voice },
    );
    // It plays into chapter 1 with no wait.
    audio.advance(3.5);
    player.tick(0, 0);
    expect(player.tick(0, 0)).toMatchObject({ playback: "playing", waiting: false, chapter: 1 });
  });

  test("a worker that stops with less than 2 s ready after its place, while the player waits there, is an error: no wait with no end (#1091)", async () => {
    await using _run = await videoRun(await pageEngine());
    const { player, publish, audio } = setup();
    player.choose("a", true);
    publish([4, 4], [done(4), null]);
    player.seek(5);
    audio.advance(0.5);
    expect(player.tick(0, 0)).toMatchObject({ waiting: true });
    // A state that left the worker before the seek: its own place is ready.
    publish([4, 4], [done(4), null], { working: false, place: { chapter: 0, seconds: 0 } });
    expect(player.tick(0, 0)).toMatchObject({ waiting: true });
    expect(() => {
      publish([4, 4], [done(4), null], { working: false });
    }).toThrow("the paint worker stopped with 0 s ready after its place (0:05 of 0:08)");
  });

  test("a late voice: playback holds when less than 2 s are ready, and it goes on when the next sentence is spoken", async () => {
    await using _run = await videoRun(await pageEngine());
    const { player, publish, plays, audio } = setup();
    player.choose("a", true);
    publish([4], [heard(4, 2)]);
    expect(plays()).toEqual([0]);
    // At 0.3 s, 1.7 s are ready after the position: it holds there, and the indicator names the sound after the delay.
    audio.advance(0.3);
    expect(player.tick(0, 0)).toMatchObject({ playback: "playing", waiting: true, loading: false });
    audio.advance(0.2);
    expect(player.tick(0, 0)).toMatchObject({ waiting: true, loading: true, wait: { kind: "sound", chapter: 0 } });
    publish([4], [heard(4, 3)]);
    expect(player.tick(0, 0)).toMatchObject({ playback: "playing", waiting: false });
    expect(plays()).toEqual([0, 0.3]);
  });

  test("a page thread that is late: the sound stops at the end of the ready part, and starts again there", async () => {
    await using _run = await videoRun(await pageEngine());
    const { player, publish, plays, out, audio } = setup();
    player.choose("a", true);
    publish([4], [heard(4, 2)]);
    audio.advance(3);
    expect(player.tick(0, 0)).toMatchObject({ now: 2, playback: "playing", waiting: true });
    expect(out[1999]).toBeCloseTo(0.1, 6);
    expect(out.slice(2000, 3000)).toEqual(Array.from({ length: 1000 }, () => 0));
    publish([4], [done(4)]);
    expect(plays()).toEqual([0, 2]);
    audio.advance(0.5);
    expect(player.tick(0, 0)?.now).toBeCloseTo(2.5);
  });

  test("a sentence spoken while the video plays: the page sends only its pieces, in the same generation, and the sound does not move", async () => {
    await using _run = await videoRun(await pageEngine());
    const { player, publish, plays, audios, loads, audio } = setup();
    player.choose("a", true);
    // The scene comes first: it is prepared before the sound.
    publish([4], [heard(4, 0)]);
    publish([4], [heard(4, 3)]);
    audio.advance(0.5);
    player.tick(0, 0);
    publish([4], [done(4)]);
    expect(
      audios().map((sent) => [sent.generation, sent.pieces.map((piece) => piece.index), sent.limit / OUT]),
    ).toEqual([
      [1, Array.from({ length: 12 }, (_, i) => i), 3],
      [1, [12, 13, 14, 15], 4],
    ]);
    // A state that changes nothing sends nothing.
    publish([4], [done(4)], { working: false });
    expect(audios()).toHaveLength(2);
    expect(loads).toEqual([0]);
    expect(plays()).toEqual([0]);
    audio.advance(3.6);
    expect(player.tick(0, 0)).toMatchObject({ now: 4, playback: "ended" });
  });

  test("another mix: the sound waits for its new pieces, then plays from the same place", async () => {
    await using _run = await videoRun(await pageEngine());
    const { player, publish, out, audio } = setup();
    player.choose("a", true);
    publish([4], [done(4)]);
    audio.advance(1);
    publish([4], [heard(4, 0)], { level: 0.05 });
    audio.advance(0.2);
    expect(player.tick(0, 0)).toMatchObject({ waiting: true, wait: { kind: "sound", chapter: 0 } });
    const at = player.tick(0, 0)?.now ?? NaN;
    expect(at).toBeCloseTo(1, 1);
    publish([4], [done(4)], { level: 0.05 });
    audio.advance(0.5);
    expect(player.tick(0, 0)?.now).toBeCloseTo(at + 0.5);
    expect(out.at(-1)).toBeCloseTo(0.05, 6);
  });

  test("the picture and the time follow the sound at the speaker, and skip to it after a late frame", async () => {
    await using _run = await videoRun(await pageEngine());
    const { player, publish, frames, audio } = setup();
    audio.latency = 0.2;
    player.choose("a", true);
    publish([4], [done(4)]);
    // The sound starts at audio time 0; the speaker plays it 0.2 s later.
    audio.advance(0.1);
    expect(player.tick(0, 0)?.now).toBeCloseTo(0);
    audio.advance(0.5);
    expect(player.tick(0, 0)?.now).toBeCloseTo(0.4);
    // A frame 1.5 s late: the picture shows the frame of the sound, and skips the frames between.
    audio.advance(1.5);
    expect(player.tick(0, 0)?.now).toBeCloseTo(1.9);
    expect(frames.at(-1)).toBeCloseTo(1.9 * 60);
    // The position that the paint worker gets is the sound that the output plays: 0.2 s ahead.
    expect(player.position()).toBeCloseTo(2.1);
  });

  test("the paint worker gets each new chapter at once, and a chapter that it drops leaves the view", async () => {
    await using _run = await videoRun(await pageEngine());
    const { player, publish, seeks, loads, removed, plays, audio } = setup();
    player.choose("a", true);
    publish([4, 4, 4], [done(4), done(4), null]);
    expect(loads).toEqual([0, 1]);
    audio.advance(0.5);
    player.tick(0, 0);
    expect(seeks).toEqual([]);
    // Cross into chapter 1.
    audio.advance(3.55);
    player.tick(0, 0);
    expect(seeks).toHaveLength(1);
    expect(seeks[0]?.chapter).toBe(1);
    expect(seeks[0]?.seconds).toBeCloseTo(0.05);
    // A tick less than 1 s later does not send it again.
    audio.advance(0.5);
    player.tick(0, 0);
    expect(seeks).toHaveLength(1);
    publish([4, 4, 4], [null, done(4), done(4)], { working: false });
    expect(removed).toEqual([0]);
    expect(loads).toEqual([0, 1, 2]);
    expect(plays()).toEqual([0]);
    audio.advance(2);
    expect(player.tick(0, 0)?.playback).toBe("playing");
    expect(player.tick(0, 0)?.now).toBeCloseTo(6.55);
    audio.advance(1.5);
    expect(player.tick(0, 0)?.now).toBeCloseTo(8.05);
    expect(seeks.map((place) => place.chapter)).toEqual([1, 1, 2]);
    // A play after the end goes back to the start.
    audio.advance(4.5);
    expect(player.tick(0, 0)?.playback).toBe("ended");
    player.play();
    expect(seeks.at(-1)).toEqual({ chapter: 0, seconds: 0 });
  });
});
