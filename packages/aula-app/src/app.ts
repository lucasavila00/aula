// The app, the same in both builds: the player and its page, the build of the workspace's videos
// in the build worker, and the aula-voice worker that narrates for it. `runApp` takes the browser's services
// (src/services.ts) and the entry's files module. A project zip that the viewer drops or opens
// (src/zip.ts) takes the place of the module's files, until the module's files change.
//
// The page opens with the first video of the list chosen and paused at 0:00: its build runs, so
// the first-use work (esbuild, the engine, the narrator) is done before the first click. A click on
// a video goes to the player at once. A video of the shelf that the files do not have opens first:
// its zip downloads and takes the place of the files, then the build watches it. The page lists the
// projects each time the set of files changes, and the build keeps that load until an edit.
//
// The page's thread keeps only the DOM, lottie-web's drawing and the scheduling of the sound: the
// build worker bundles, asks the narrator worker for the clock of each cue, draws the chapters on
// it with the engine, asks for the speech of each cue, and gives each drawing and each cue sound
// to the page (src/build/).

import { Capabilities } from "@beff/diy";

import type { BuildCapability, BuildLike } from "@beff/aula-project";
import { type BuildWorker, buildClient } from "./build/client.ts";
import type { AudioCapability, FilesLike, FilesModule } from "./capabilities.ts";
import { type Crash, showCrash } from "./crash.ts";
import { MARKUP } from "./markup.ts";
import { createPlayer } from "./player.ts";
import { Page } from "./view.ts";
import { zipFiles, zipName } from "./zip.ts";

/** The browser's services (src/services.ts). */
export interface Services {
  document: Document;
  /** `requestAnimationFrame`. */
  frame(callback: () => void): void;
  audio: Capabilities<AudioCapability>["audio"];
  /** Starts the build worker. */
  build(): BuildWorker;
  /** Resolves in a later task: the page draws and plays between two parts of a long work. */
  pause(): Promise<void>;
  /** Starts the narrator worker: the port to give to the build worker. */
  narrator(): MessagePort;
  /** Calls `crash` with each error that went up to the page (its `error` and
   * `unhandledrejection` events): its message and its place. */
  onError(crash: (crash: Crash) => void): void;
  /** Loads the page again. */
  reload(): void;
}

/** Starts the app in `services.document`. */
export function runApp(services: Services, files: FilesModule): void {
  const document = services.document;
  document.body.innerHTML = MARKUP;
  /** The zip that the viewer opened last, in place of the module's files. */
  let opened: FilesLike | null = null;
  /** The count of the changes of the set of files: a folder or a zip opens. */
  let changes = 0;
  const current = (): FilesLike | null => opened ?? files.files();
  const built = buildClient(services.build(), current, () => services.pause());
  built.narrate(services.narrator());
  const page = new Page(document);
  // The shelf of the module, read once: its videos stay in the list whatever files are open.
  const shelf = files.shelf;
  const shelved = shelf ? shelf.videos() : Promise.resolve([]);
  /** The names of the projects of the files, at the last list. */
  let listed: string[] = [];
  /** The video that the viewer chose last; null before a choice. */
  let wanted: string | null = null;
  /** The build of the worker. A watch of a shelf video that the files do not have opens its zip
   * first, unless the viewer chose another video or opened other files during the download. */
  const build: BuildLike = {
    list: () => built.build.list(),
    seek: (name, seconds) => {
      built.build.seek(name, seconds);
    },
    watch: (name, watcher) => {
      wanted = name;
      if (!shelf || listed.includes(name)) {
        built.build.watch(name, watcher);
        return;
      }
      const before = changes;
      // The build of the video before it stops now: the worker is free for the list and the watch.
      built.halt();
      void shelf.zip(name).then(async (bytes) => {
        if (wanted !== name || changes !== before) return;
        const mine = ++changes;
        opened = zipFiles(bytes, name);
        page.recover();
        await list();
        if (wanted === name && changes === mine) built.build.watch(name, watcher);
      });
    },
  };
  const all = Capabilities.create<AudioCapability | BuildCapability>({ audio: services.audio, build });
  const player = createPlayer(all, page);
  // The one handler of the page: an error that went up stops the app. Playback, the builds and
  // the frame loop stop, and the error screen takes the place of the page. The first error wins.
  let crashed = false;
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
  const tick = (): void => {
    if (crashed) return;
    services.frame(tick);
    const moment = player.tick();
    if (moment) page.render(moment);
  };
  services.frame(tick);
  /** Lists the videos of the shelf, then the other projects of the files, each one time. Call it
   * each time the set of files changes: the build keeps this load. With `play`, plays the project
   * of the files when there is only one. Else, when no video is chosen, chooses the first video,
   * paused: the first project of the open files, or with no open files the first video of the
   * shelf. A list of files that changed during the load shows nothing. */
  async function list(play = false): Promise<void> {
    const at = changes;
    const projects = await build.list();
    // The files changed during the load: the list of the new files comes after it.
    if (at !== changes) return;
    if (projects._tag === "Left") page.fail("The videos could not load.", projects.left);
    const own = projects._tag === "Right" ? projects.right : [];
    listed = own.map((project) => project.name);
    const shown = await shelved;
    const videos = [...shown, ...own.filter((project) => !shown.some((video) => video.name === project.name))];
    page.videos(videos, (name, playing) => {
      player.choose(name, playing);
    });
    const [only, ...more] = own;
    // The first video that does not replace open files: with no files, the first of the shelf.
    const first = current() === null ? videos[0] : own[0];
    if (play && only !== undefined && more.length === 0) page.pick(only.name, true);
    else if (wanted === null && first !== undefined) page.pick(first.name, false);
  }
  // After an edit, the builds make their chapters again, from the chapter that plays.
  const watched = new WeakSet<FilesLike>();
  const watch = (): void => {
    const now = current();
    if (!now || watched.has(now)) return;
    watched.add(now);
    now.watch(() => {
      if (current() === now) built.refresh(player.position());
    });
  };
  const open = async (bytes: Uint8Array, name: string): Promise<void> => {
    changes++;
    opened = zipFiles(bytes, name);
    page.recover();
    await list(true);
  };
  const slot = (selector: string): HTMLElement => {
    const found = document.querySelector(selector);
    if (!(found instanceof HTMLElement)) throw new Error(`the page has no ${selector}`);
    return found;
  };
  files.mount?.(
    { notice: slot("nav .notice"), own: slot("nav .workspace"), note: slot("nav .own .note") },
    {
      changed: () => {
        changes++;
        opened = null;
        watch();
        void list();
      },
      fail: (message) => {
        page.fail(message);
      },
      open,
    },
  );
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
