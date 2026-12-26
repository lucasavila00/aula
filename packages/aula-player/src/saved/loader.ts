// The files and the sound of a video around the position of the player (ADR 63): the scene, the pictures and the sound of
// each chapter. The sound of a chapter is a file, or the voice of the page speaks it: the build saved the exact length of
// each sentence.
//
// The module of the sampler decides (crates/aula-stage/src/loader.rs and saved.rs): which requests to start and to stop
// at a position, which sentence to speak next, what to keep, and the samples of the player from the loaded and the spoken
// parts, at its rate and its speed. This file only does the requests. The bytes of an answer go to the module as they
// come, so the sound starts before the end of the first answer. A scene and a picture are whole files.
//
// The voice speaks the sentences to 60 seconds after the position, one at a time, and the module gives the next one only
// then: a seek waits for one sentence at most.
//
// The sound comes in pieces of about a quarter of a second. The loader makes some, tells it, and waits for a timer,
// so the worker takes the messages of the page and paints between.

import type { Capabilities } from "@beff/diy";
import { fault, type SamplerModule, type SceneFile } from "aula-engine";
import type { ClockCapability, HttpCapability } from "aula-engine/capability";
import type { MusicMix } from "aula-music";

import type { Voice } from "../voice/protocol.ts";
import { readFile, type TimesFile, unpacked } from "./files.ts";
import type { HeardPiece } from "./state.ts";

/** The pieces that the loader makes before it tells it: 2.4 seconds at speed 1. The player starts when 2 seconds are ready. */
const PIECES = 10;

/** The loaded and the spoken part of a video. */
export interface VideoLoader extends Disposable {
  /** The player is at video second `second`. */
  place(at: number): void;
  /** The player plays at `rate` samples a second. No piece is made before. */
  rate(rate: number): void;
  /** The player plays at `speed`: the pieces are made again from the loaded parts. */
  speed(speed: number): void;
  /** The player plays the music with the mix `mix`: the pieces are made again. No piece of a video with music is made
   * before. */
  mix(mix: MusicMix): void;
  /** The scene of chapter `chapter` with its pictures, when all is there. It is the same object while it is kept. */
  scene(chapter: number): SceneFile | null | undefined;
  /** The pieces that are made, in order. A piece that did not change is the same object. */
  pieces(): HeardPiece[];
  /** True while a request, a sentence, a scene or a piece is in work. */
  working(): boolean;
}

/** The loader of the video with the times `file` and the length `duration` in seconds, whose files are in `folder`,
 * for a player at video second `second`. `voice` speaks its sentences (null: its sound is in files), and `stem` gives the
 * file of a stem of its music. `changed` tells that there is a new
 * scene or a new piece, or that the work ended. `module` has one open video: close a loader before the next one. */
export function videoLoader(
  capabilities: Capabilities<ClockCapability | HttpCapability>,
  module: SamplerModule,
  folder: string,
  { times: { chapters, music }, bytes: file }: TimesFile,
  duration: number,
  second: number,
  voice: Voice | null | undefined,
  stem: (sha256: string) => Promise<Uint8Array>,
  changed: () => void,
): VideoLoader {
  const video = module.openVideo(file);
  /** The names of the files that are a scene, and of those that are a sound. */
  const isScene = new Set(chapters.map(({ scene }) => scene.scene.name));
  const isSound = new Set(chapters.flatMap(({ sound }) => (sound.kind === "saved" ? [sound.file] : [])));
  const nameOf = (index: number): string => video.names[index] ?? fault("the video has no such file", "report it");
  /** The requests in work, by their id. */
  const reads = new Map<number, AbortController>();
  /** The bytes of each kept scene and picture, by the name of its file: null while a scene is unpacked. */
  const loaded = new Map<string, Uint8Array | null | undefined>();
  const scenes = new Map<number, SceneFile>();
  const pieces = new Map<number, HeardPiece>();
  const player: { rate: number | null | undefined; speed: number } = { rate: null, speed: 1 };
  let making = false;
  /** There is something to tell. */
  let news = false;
  let speaking = false;
  /** The stems of the music are in the module. */
  let stems = false;
  let mix: MusicMix | null | undefined = null;
  let closed = false;

  /** Takes the scenes and the pictures that came, and drops what the module dropped. */
  const collect = (): void => {
    const kept = new Set(video.pieces());
    for (const index of pieces.keys()) if (!kept.has(index)) pieces.delete(index);
    const here = new Set<string>();
    for (const index of video.files()) {
      const name = nameOf(index);
      here.add(name);
      if (loaded.has(name)) continue;
      const bytes = video.take(index);
      if (!isScene.has(name)) {
        loaded.set(name, bytes);
        continue;
      }
      loaded.set(name, null);
      void unpacked(bytes).then((scene) => {
        if (closed || !loaded.has(name)) return;
        loaded.set(name, scene);
        changed();
      });
    }
    for (const name of loaded.keys()) if (!here.has(name)) loaded.delete(name);
    chapters.forEach(({ scene }, chapter) => {
      if (![scene.scene, ...scene.pictures].every(({ name }) => loaded.has(name))) scenes.delete(chapter);
    });
  };

  /** Starts and stops the requests as the module says. */
  const load = (): void => {
    const plan = video.plan();
    for (const id of plan.stop) {
      reads.get(id)?.abort();
      reads.delete(id);
    }
    for (const { id, file: index, first, last } of plan.start) {
      const name = nameOf(index);
      const stop = new AbortController();
      reads.set(id, stop);
      const range = { first: isSound.has(name) ? first : null, last };
      void readFile(capabilities, folder + name, range, stop.signal, (bytes) => {
        if (closed || stop.signal.aborted) return;
        video.put(id, bytes);
        void make(false);
      }).then(() => {
        if (closed || !reads.delete(id)) return;
        collect();
        load();
        void make(true);
      });
    }
  };

  /** Makes the pieces that the loaded parts give, one call at a time, and tells it. With `ended`, a request ended: it can
   * be the end of the work with no new piece. */
  const make = async (ended: boolean): Promise<void> => {
    news ||= ended;
    if (making) return;
    making = true;
    for (let more = true; more;) {
      const { rate, speed } = player;
      for (let made = 0; more && made < PIECES; made++) {
        const piece = rate == null ? null : video.make();
        if (piece == null || rate == null) {
          more = false;
          break;
        }
        const { index, start, samples } = piece;
        const end = ((start + samples.length) * speed) / rate;
        // The last piece ends the video: a rounded end before it would be a wait with no end.
        const part = { start: (start * speed) / rate, end: end > duration - 1e-6 ? duration : end };
        pieces.set(index, { index, start, samples, part });
        news = true;
      }
      collect();
      if (!more) making = false;
      if (news) {
        // The page now knows that the loader makes pieces: it must know the end too, also when no piece comes after.
        news = more;
        changed();
      }
      if (more) await new Promise<void>((resolve) => void capabilities.clock.after(0, resolve));
      if (closed) return;
    }
  };

  /** Speaks the sentences that the module gives, one at a time. With no sentence to speak, it does no work: the player
   * calls it for each second that it plays, and the page must see no start and no end of a work (#837). */
  const speak = async (): Promise<void> => {
    if (voice == null || speaking || video.next() == null) return;
    speaking = true;
    await voice.ready;
    for (let next = closed ? null : video.next(); next != null; next = video.next()) {
      const samples = await voice.speak(next.sentence);
      if (closed) return;
      video.speech(next, samples);
      void make(true);
    }
    speaking = false;
    if (!closed) void make(true);
  };

  /** Loads the stems of the music. */
  const loadStems = async (): Promise<void> => {
    const files = await Promise.all((music?.stems ?? []).map(({ sha256 }) => stem(sha256)));
    if (closed) return;
    for (const [index, wav] of files.entries()) video.stem(index, wav);
    stems = true;
    playMusic();
  };
  /** Puts the mix of the viewer on the music, when its stems are there. */
  const playMusic = (): void => {
    if (!stems || mix == null) return;
    video.music(mix);
    pieces.clear();
    // The load of the stems ended: it can be the end of the work with no new piece.
    news = true;
    work();
  };

  /** The work after a change of the position or of the player. */
  const work = (): void => {
    collect();
    load();
    void make(false);
    void speak();
  };
  video.place(second);
  load();
  void speak();
  if (music != null) void loadStems();
  return {
    place: (at) => {
      video.place(at);
      work();
    },
    rate: (rate) => {
      player.rate = rate;
      video.rate(rate);
      work();
    },
    speed: (speed) => {
      player.speed = speed;
      video.speed(speed);
      pieces.clear();
      work();
    },
    mix: (value) => {
      mix = value;
      playMusic();
    },
    scene: (chapter) => {
      const known = scenes.get(chapter);
      if (known != null) return known;
      const { scene, pictures } = chapters[chapter]?.scene ?? fault("the video has no such chapter", "report it");
      const bytes = loaded.get(scene.name);
      const own = pictures.flatMap(({ name }) => {
        const picture = loaded.get(name);
        return picture == null ? [] : [{ name, bytes: picture }];
      });
      if (bytes == null || own.length < pictures.length) return null;
      const made = { bytes, pictures: own };
      scenes.set(chapter, made);
      return made;
    },
    pieces: () => [...pieces.values()].toSorted((a, b) => a.index - b.index),
    working: () =>
      making ||
      speaking ||
      reads.size > 0 ||
      (music != null && (!stems || mix == null)) ||
      [...loaded.values()].some((bytes) => bytes == null),
    [Symbol.dispose]: () => {
      closed = true;
      for (const stop of reads.values()) stop.abort();
      reads.clear();
    },
  };
}
