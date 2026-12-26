// The page's side of the render task (render-task.ts): each message is a task on the worker pool,
// with the affinity "render", so one worker keeps the canvas and the samplers. The page asks for a
// frame on each animation frame; a frame waits while the frame before it paints, and only the last
// one that the page asked for goes: when the worker is late, the frames between are skipped.
//
// While a task says that textures of the pictures wait to be made, the client asks for one
// "texture" task at a time: the frames go between them.
//
// The stills of an article, a thumbnail and a slide frame are tasks on the same worker.

import type { Capabilities } from "@beff/diy";
import { once, type RunStorageCapability, type SceneFile } from "aula-engine";

import type { HttpCapability, LogCapability } from "aula-engine/capability";

import type {
  DocumentCapability,
  FilesCapability,
  PageAssetsCapability,
  PageCapability,
  ThreadCapability,
} from "../capabilities.ts";
import { getPoolMemoized } from "../pool/page-pool.ts";
import { browserTask } from "../pool/tasks.ts";
import { transferables } from "../pool/transfer.ts";
import type { Rendered, RenderScene, TextureMade, ToRender, ToSlide } from "./protocol.ts";

/** What the worker pool of the page uses. */
type PoolCapabilities = Capabilities<
  | DocumentCapability
  | FilesCapability
  | HttpCapability
  | LogCapability
  | PageAssetsCapability
  | RunStorageCapability
  | ThreadCapability
>;

/** What the render client uses: the worker pool, and the channels of the page. */
type RenderCapabilities = Capabilities<
  | DocumentCapability
  | FilesCapability
  | HttpCapability
  | LogCapability
  | PageAssetsCapability
  | PageCapability
  | RunStorageCapability
  | ThreadCapability
>;

const RENDER = browserTask("render", "take");
const STILLS = browserTask("render", "stills");
const THUMBNAIL = browserTask("render", "thumbnail");
const SLIDE = browserTask("render", "slide");
const SCENE_PORT = browserTask("render", "scenePort");
const SLIDE_PORT = browserTask("render", "slidePort");

/** The port between the build and render workers (#1324): the build worker's end goes with its
 * `open`, the render worker's end with the first slide task. The page carries no chapter bytes on
 * it. */
export const getSlidesChannelMemoized = (
  capabilities: Capabilities<PageCapability | RunStorageCapability>,
): MessageChannel => once(capabilities, "slides-channel", () => capabilities.page.channel());

/** The render worker gets its end of the build-to-render port one time: the `slidePort` task
 * installs its listener on the render affinity worker, the same worker every slide task runs on,
 * and messages the build worker sent before then wait in the port itself. */
const getSlidePortMemoized = (capabilities: RenderCapabilities): Promise<void> =>
  once(capabilities, "slide-port", () =>
    getPoolMemoized(capabilities).run(
      SLIDE_PORT,
      { port: getSlidesChannelMemoized(capabilities).port2 },
      { affinity: "render" },
    ),
  );

/** The part of the render task that the page uses (view.ts). */
export interface RenderLike {
  /** Gives `message` to the render task. Its buffers, canvas and bitmaps move. */
  post(message: ToRender): void;
  /** Gives the bytes of a scene to the render worker at once, before its `add` (protocol.ts). */
  scene(scene: RenderScene): void;
  /** Calls `listener` after each task of the render task: with the texture that it made (none
   * for a task that makes none), and whether textures wait to be made. */
  listen(listener: (made: TextureMade | null | undefined, more: boolean) => void): void;
  /** At the animation frame of time `time` (milliseconds): the seconds until the picture that the
   * page asks for now is on the screen (`screenDelay`). */
  ahead(time: number): number;
}

/** The most that `screenDelay` moves at one animation frame, as a share of what it follows: one late
 * frame moves the picture by less than a frame, so the picture does not jump or go back. */
const STEP = 1 / 20;

/** `from`, nearer to `to`: by `most` or less. */
const toward = (from: number, to: number, most: number): number => from + Math.min(Math.max(to - from, -most), most);

/** The delay from the animation frame that asks for a picture to the screen, measured while the page
 * runs. The browser takes the canvas of the worker at the first refresh of the screen after its
 * paint, and that picture is on the screen at the next refresh. So the delay is the refreshes until
 * the paint ends, and one more. */
function screenDelay() {
  /** The animation frames of the page until now, and the time of the last one. */
  let frames = 0;
  let last: number | null | undefined = null;
  /** The milliseconds between two refreshes of the screen: a screen of 60 Hz until the page measures more.
   * The first measured time does not count more than each other one: a page that loads, or a hidden
   * tab that comes back, can have a long one. */
  let interval = 1000 / 60;
  /** The refreshes from the question for a picture to the end of its paint: a paint ends before the
   * next refresh until the page measures more. */
  let refreshes = 1;
  return {
    /** The animation frame now: a picture that the page asks for has this number. */
    frame: () => frames,
    /** The picture of the animation frame `asked` is painted. */
    painted: (asked: number): void => {
      refreshes = toward(refreshes, frames - asked + 1, STEP);
    },
    /** The animation frame of time `time`: the seconds from it to the screen. */
    next: (time: number): number => {
      if (last != null) interval = toward(interval, time - last, interval * STEP);
      last = time;
      frames += 1;
      return ((refreshes + 1) * interval) / 1000;
    },
  };
}

/** The render task on `run` (a task on the pool, with its affinity), and its scene port on `send`.
 * A task that fails goes up to the page's error handler. */
export function renderClient(
  run: (message: ToRender) => Promise<Rendered>,
  send: (scene: RenderScene) => void,
): RenderLike {
  /** A frame paints now. */
  let painting = false;
  /** The last frame that the page asked for while a frame painted. */
  let next: { message: ToRender; asked: number } | null | undefined = null;
  const delay = screenDelay();
  /** A "texture" task runs now. */
  let making = false;
  let listener: ((made: TextureMade | null | undefined, more: boolean) => void) | null | undefined = null;
  /** Asks for "texture" tasks while textures wait. */
  const make = async (): Promise<void> => {
    making = true;
    let more = true;
    while (more) {
      const answer = await run({ kind: "texture" });
      listener?.(answer.made, answer.more);
      more = answer.more;
    }
    making = false;
  };
  const answered = (answer: Rendered): void => {
    listener?.(answer.made, answer.more);
    if (answer.more && !making) void make();
  };
  const show = async (first: { message: ToRender; asked: number }): Promise<void> => {
    painting = true;
    let current: typeof next = first;
    while (current != null) {
      const answer = await run(current.message);
      delay.painted(current.asked);
      answered(answer);
      current = next;
      next = null;
    }
    painting = false;
  };
  return {
    post(message) {
      if (message.kind !== "show") {
        void run(message).then(answered);
        return;
      }
      const frame = { message, asked: delay.frame() };
      if (painting) next = frame;
      else void show(frame);
    },
    scene: send,
    listen(found) {
      listener = found;
    },
    ahead: delay.next,
  };
}

/** The render task on the worker pool. The scene bytes of the player go on a port of their own
 * (protocol.ts `RenderScene`): its task, the first of the render worker, gives the worker its end. */
export function poolRenderer(capabilities: RenderCapabilities): RenderLike {
  const pool = getPoolMemoized(capabilities);
  const scenes = capabilities.page.channel();
  void pool.run(SCENE_PORT, { port: scenes.port2 }, { affinity: "render" });
  return renderClient(
    (message) => pool.run(RENDER, message, { affinity: "render" }),
    (scene) => {
      scenes.port1.postMessage(scene, transferables(scene));
    },
  );
}

/** The PNG of each frame of `frames` of `scene`: the stills of an article (#1265), on the worker
 * of the render task, with its sampler. */
export function paintStills(capabilities: PoolCapabilities, scene: SceneFile, frames: number[]): Promise<Blob[]> {
  return getPoolMemoized(capabilities).run(STILLS, { scene, frames }, { affinity: "render" });
}

/** The bitmap of the thumbnail scene `scene` (ADR 16), on the worker of the render task: a bitmap
 * that moves to the page. */
export function paintThumbnail(capabilities: PoolCapabilities, scene: SceneFile): Promise<ImageBitmap> {
  return getPoolMemoized(capabilities).run(THUMBNAIL, { scene }, { affinity: "render" });
}

/** Gives `message` to the slide task of the render worker (#1262): it paints one slide frame live
 * on the slides page's canvas, with the sampler module of the render task. The first slide task
 * also gives that worker its end of the build-to-render port (#1324), queued before this task on
 * the same worker. */
export function paintSlide(capabilities: RenderCapabilities, message: ToSlide): Promise<{ frame: number }> {
  void getSlidePortMemoized(capabilities);
  return getPoolMemoized(capabilities).run(SLIDE, message, { affinity: "render" });
}
