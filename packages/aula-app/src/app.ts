// The app, the same in both builds: the player and its page, the build of the workspace's videos
// in the build worker, and the aula-voice worker that narrates for it. `runApp` takes the browser's services
// (src/services.ts) and the entry's files module. A project zip that the viewer drops or opens
// (src/zip.ts) takes the place of the module's files, until the module's files change.
//
// The page opens with the first video of the list chosen and paused at 0:00: its build runs, so
// the first-use work (esbuild, the engine, the narrator) is done before the first click. A click on
// a video goes to the player at once. The page lists the projects each time the set of files
// changes, and the build keeps that load until an edit.
//
// The page's thread keeps only the DOM, lottie-web's drawing and the scheduling of the sound: the
// build worker bundles, asks the narrator worker for the clock of each cue, draws the chapters on
// it with the engine, asks for the speech of each cue, and gives each drawing and each cue sound
// to the page (src/build/).

import { Capabilities } from "@beff/diy";

import type { BuildCapability, BuildLike, Video } from "@beff/aula-project";
import { type BuildWorker, buildClient } from "./build/client.ts";
import { fillBuildTag } from "./build-tag.ts";
import type { AudioCapability, FilesLike, FilesModule } from "./capabilities.ts";
import { type Crash, showCrash } from "./crash.ts";
import { IDLE, type Loading, loading } from "./loading.ts";
import { MARKUP } from "./markup.ts";
import type { NarratorProgress } from "./narrator/protocol.ts";
import { createPlayer } from "./player.ts";
import { Splash } from "./splash/splash.ts";
import { Page } from "./view.ts";
import { zipFiles, zipName } from "./zip.ts";

/** The browser's services (src/services.ts). */
export interface Services {
  document: Document;
  /** `requestAnimationFrame`: the callback gets the time of the frame, in milliseconds. */
  frame(callback: (time: number) => void): void;
  audio: Capabilities<AudioCapability>["audio"];
  /** Starts the build worker. */
  build(): BuildWorker;
  /** Resolves in a later task: the page draws and plays between two parts of a long work. */
  pause(): Promise<void>;
  /** The download of aula-voice's weight file, which the page's HTML started before this script
   * ran. `progress` gets the bytes that arrived and the length (null when unknown). */
  weights(progress: (received: number, total: number | null) => void): Promise<Uint8Array<ArrayBuffer>>;
  /** Starts the narrator worker with the downloaded `weights`: the port to give to the build
   * worker. `progress` gets each report of the worker's load. */
  narrator(weights: Promise<Uint8Array<ArrayBuffer>>, progress: (report: NarratorProgress) => void): MessagePort;
  /** Calls `crash` with each error that went up to the page (its `error` and
   * `unhandledrejection` events): its message and its place. */
  onError(crash: (crash: Crash) => void): void;
  /** Loads the page again. */
  reload(): void;
}

/** Starts the app in `services.document`. */
export function runApp(services: Services, files: FilesModule): void {
  const document = services.document;
  // The splash (src/splash/) is in the page's HTML and stays: the app's markup goes beside it.
  const splash = new Splash(document);
  document.body.insertAdjacentHTML("afterbegin", MARKUP);
  const buildTag = document.querySelector(".build-tag");
  if (!(buildTag instanceof HTMLElement)) throw new Error("the page has no .build-tag");
  // Vite's `appBuild` inlines the version tag and an optional commit SHA (Pages sets
  // `AULA_COMMIT_SHA`; npm and local builds leave it empty).
  const tag = import.meta.env.AULA_BUILD_TAG;
  const commit = import.meta.env.AULA_COMMIT_SHA;
  fillBuildTag(buildTag, typeof tag === "string" ? tag : "", typeof commit === "string" ? commit : "");
  splash.start();
  // The weight file has been downloading since the first byte of the HTML, in parallel with this
  // script, esbuild and the engine. The narrator worker, which starts after the engine, takes it.
  splash.voice("download");
  const weights = services
    .weights((received, total) => splash.voice("download", received, total))
    .then((bytes) => {
      splash.voice("downloaded", bytes.length, bytes.length);
      return bytes;
    });
  /** The zip that the viewer opened last, in place of the module's files. */
  let opened: FilesLike | null = null;
  /** The count of the changes of the set of files: a folder or a zip opens. */
  let changes = 0;
  let crashed = false;
  let narrated = false;
  const current = (): FilesLike | null => opened ?? files.files();
  const built = buildClient(
    services.build(),
    current,
    () => services.pause(),
    () => {
      if (crashed || narrated) return;
      narrated = true;
      built.narrate(
        services.narrator(weights, (report) => {
          splash.voice(report.kind === "ready" ? "done" : "start");
        }),
      );
    },
    (stage) => {
      splash.engine(stage === "engine" ? "project" : "done");
    },
  );
  const page = new Page(document);
  // The first video is drawn, or the load failed and the page shows why: the splash ends.
  page.onSettled = () => {
    splash.end();
  };
  page.reads(async (path) => (await current()?.bytes(path)) ?? null);
  /** The video that the viewer chose last; null before a choice. */
  let wanted: string | null = null;
  const build: BuildLike = {
    list: () => built.build.list(),
    seek: (name, place) => {
      built.build.seek(name, place);
    },
    watch: (name, watcher) => {
      wanted = name;
      built.build.watch(name, watcher);
    },
  };
  const all = Capabilities.create<AudioCapability | BuildCapability>({ audio: services.audio, build });
  const player = createPlayer(all, page);
  // The one handler of the page: an error that went up stops the app. Playback, the builds and
  // the frame loop stop, and the error screen takes the place of the page. The first error wins.
  services.onError((crash) => {
    if (crashed) return;
    crashed = true;
    player.pause();
    built.stop();
    showCrash(document, crash, () => {
      services.reload();
    });
  });
  page.wire(player, (level) => {
    all.audio.volume(level);
  });
  // A browser starts the sound only in a click (Safari, and Chrome before the first click on the
  // page). A zip opens out of a click: after the file picker closes, after a drop, after the
  // download of a link. So each click on the page starts the sound clock, and the zip's video has
  // its sound when it plays. After a drop with no click before it, the video waits for a click.
  // The listener is on the document, after the controls: a control sees the clock as it was
  // before the click.
  document.addEventListener("click", () => {
    player.unlock();
  });
  /** The loading indicator: it shows when a wait for the build lasts more than its delay. */
  let wait: Loading = IDLE;
  const tick = (time: number): void => {
    if (crashed) return;
    services.frame(tick);
    const moment = player.tick();
    if (!moment) return;
    wait = loading(wait, moment.waiting, time);
    page.render(moment, wait.shown);
  };
  services.frame(tick);
  /** Lists the projects of the files. Call it each time the set of files changes: the build
   * keeps this load. With `play`, plays the project when there is only one. Else, when no video
   * is chosen, chooses the first project, paused. A list of files that changed during the load
   * shows nothing. When the source provides a precomputed video list (`bundle.json` of `aula site`),
   * the sidebar renders at once without waiting for the engine. */
  async function list(play = false): Promise<void> {
    const at = changes;
    const now = current();
    page.listing(true);
    const show = (own: readonly Video[]): void => {
      splash.videos(own.length);
      if (own.length === 0) splash.end();
      page.videos(own, (name, playing) => {
        player.choose(name, playing);
      });
      const [only, ...more] = own;
      if (own.length === 0) {
        // Empty playlist: clear the old choice. Do not watch a name that is gone.
        wanted = null;
        return;
      }
      if (play && only !== undefined && more.length === 0) page.pick(only.name, true);
      else if (wanted === null && only !== undefined) page.pick(only.name, false);
      else if (wanted !== null && !own.some((video) => video.name === wanted)) {
        // Stale choice (draft skipped, rename, or removal): show the not-in-playlist message.
        player.choose(wanted, false);
      }
    };
    const fast = await now?.videos?.();
    if (at !== changes) return;
    if (fast !== null && fast !== undefined) {
      show(fast);
      return;
    }
    const projects = await build.list();
    // The files changed during the load: the list of the new files comes after it.
    if (at !== changes) return;
    if (projects._tag === "Left") page.fail("The videos could not load.", projects.left);
    show(projects._tag === "Right" ? projects.right : []);
  }
  // After an edit, the builds make their chapters again, from the chapter that plays.
  const watched = new WeakSet<FilesLike>();
  const watch = (): void => {
    const now = current();
    if (!now || watched.has(now)) return;
    watched.add(now);
    now.watch(() => {
      if (current() !== now) return;
      page.forgetClips();
      built.refresh(player.place());
    });
  };
  const open = async (bytes: Uint8Array, name: string): Promise<void> => {
    changes++;
    opened = zipFiles(bytes, name);
    built.halt();
    page.forgetClips();
    page.recover();
    await list(true);
  };
  const slot = (selector: string): HTMLElement => {
    const found = document.querySelector(selector);
    if (!(found instanceof HTMLElement)) throw new Error(`the page has no ${selector}`);
    return found;
  };
  files.mount?.({ notice: slot("nav .notice") }, { open });
  wireZip(document, open);
  watch();
  void list();
}

/** The file button and the drop of a zip on the page: each calls `open`. An error goes up to
 * the page's error listener, which shows it. */
function wireZip(document: Document, open: (bytes: Uint8Array, name: string) => Promise<void>): void {
  const input = document.querySelector("nav .zip input");
  const button = document.querySelector("nav .open-zip");
  if (!(input instanceof HTMLInputElement) || !(button instanceof HTMLButtonElement)) return;
  const read = async (file: File): Promise<void> => {
    await open(new Uint8Array(await file.arrayBuffer()), zipName(file.name));
  };
  button.addEventListener("click", () => {
    input.click();
  });
  input.addEventListener("change", () => {
    const file = input.files?.[0];
    input.value = "";
    if (file) void read(file);
  });
  document.addEventListener("dragover", (event) => {
    event.preventDefault();
  });
  document.addEventListener("drop", (event) => {
    event.preventDefault();
    const file = event.dataTransfer?.files[0];
    if (file) void read(file);
  });
}
