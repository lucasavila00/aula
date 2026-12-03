// The app, the same in both builds: the player and its page, the build of the workspace's videos
// in the build worker, and the aula-voice worker that narrates for it. `runApp` takes the browser's services
// (src/services.ts) and the entry's files module. A project zip that the viewer drops or opens
// (src/zip.ts) takes the place of the module's files, until the module's files change.
//
// The page's thread keeps only the DOM, lottie-web's drawing and the scheduling of the sound: the
// build worker bundles, asks the narrator worker for the clock of each cue, draws the chapters on
// it with the engine, asks for the speech of each cue, and gives each drawing and each cue sound
// to the page (src/build/).

import { Capabilities } from "@beff/diy";

import type { BuildCapability } from "@beff/aula-project";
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
  const current = (): FilesLike | null => opened ?? files.files();
  const built = buildClient(services.build(), current, () => services.pause());
  built.narrate(services.narrator());
  const all = Capabilities.create<AudioCapability | BuildCapability>({ audio: services.audio, build: built.build });
  const page = new Page(document);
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
  const tick = (): void => {
    if (crashed) return;
    services.frame(tick);
    const moment = player.tick();
    if (moment) page.render(moment);
  };
  services.frame(tick);
  // The module's shelf, read once: its videos stay in the list whatever files are open.
  const shelf = files.shelf;
  const shelved = shelf ? shelf.videos() : Promise.resolve([]);
  /** Lists the videos of the shelf, then the other projects of the files, each one time. With
   * `play`, plays the project of the files when there is only one. */
  const list = async (play = false): Promise<void> => {
    const projects = await all.build.list();
    if (projects._tag === "Left") page.fail("The videos could not load.", projects.left);
    const listed = projects._tag === "Right" ? projects.right : [];
    const shown = await shelved;
    const own = listed.filter((project) => !shown.some((video) => video.name === project.name));
    page.videos([...shown, ...own], (name) => {
      if (listed.some((project) => project.name === name)) player.choose(name);
      // A shelf video that the files do not have: its zip opens, then plays.
      else if (shelf) void shelf.zip(name).then((bytes) => open(bytes, name));
    });
    const [only, ...more] = listed;
    if (play && only !== undefined && more.length === 0) page.pick(only.name);
  };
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
