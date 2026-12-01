// The app, the same in both builds: the player and its page, the in-browser build of the
// workspace's videos, the narrator setting. `runApp` takes the browser's services
// (src/services.ts), with the narrators, and the entry's files module. A project zip
// that the viewer drops or opens (src/zip.ts) takes the place of the module's files, until the
// module's files change.

import { Capabilities } from "@beff/diy";
import type { Either } from "@beff/aula/errors";
import type { Diagnostic } from "@beff/aula/text";

import type { SpeechStore, SpeechStoreCapability } from "@beff/aula-narration";
import {
  type BuildCapability,
  type LocalProject,
  localVideos,
  type NarratorCapability,
  type WorkspaceCapability,
} from "@beff/aula-project";
import type { AudioCapability, FilesLike, FilesModule } from "./capabilities.ts";
import { type Crash, showCrash } from "./crash.ts";
import { MARKUP } from "./markup.ts";
import type { NarratorChoice } from "./narrator/choice.ts";
import { createPlayer } from "./player.ts";
import { Page } from "./view.ts";
import { zipFiles, zipName } from "./zip.ts";

/** The browser's services (src/browser.ts). */
export interface Services {
  document: Document;
  /** `requestAnimationFrame`. */
  frame(callback: () => void): void;
  audio: Capabilities<AudioCapability>["audio"];
  /** The narrator setting: the narrators that run here and the chosen one. */
  narrator: NarratorChoice;
  /** The projects of a workspace's files, bundled and loaded in this page; a Left has the
   * diagnostics of the workspace's code. */
  projects(files: FilesLike): Promise<Either<Diagnostic[], LocalProject[]>>;
  /** Calls `crash` with each error that went up to the page (its `error` and
   * `unhandledrejection` events): its message and its place. */
  onError(crash: (crash: Crash) => void): void;
  /** Loads the page again. */
  reload(): void;
  /** The speech of narrated cues, kept between visits. */
  store: SpeechStore;
}

/** Starts the app in `services.document`. */
export function runApp(services: Services, files: FilesModule): void {
  const document = services.document;
  document.body.innerHTML = MARKUP;
  const capabilities = Capabilities.create<AudioCapability | NarratorCapability>({
    audio: services.audio,
    narrator: services.narrator,
  });
  /** The zip that the viewer opened last, in place of the module's files. */
  let opened: FilesLike | null = null;
  const current = (): FilesLike | null => opened ?? files.files();
  const built = localVideos(
    Capabilities.extend(
      capabilities,
      Capabilities.create<SpeechStoreCapability | WorkspaceCapability>({
        workspace: {
          projects: async () => {
            const workspace = current();
            return workspace ? services.projects(workspace) : { _tag: "Right", right: [] };
          },
        },
        store: services.store,
      }),
    ),
  );
  const all = Capabilities.extend(capabilities, Capabilities.create<BuildCapability>({ build: built.build }));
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
  // Another narrator: the build of the video on show narrates again with it, from the position.
  services.narrator.panel((panel) => {
    page.narrators(panel, (key) => {
      void services.narrator.choose(key).then((chose) => {
        if (chose) built.refresh();
      });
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
  // After an edit, the builds make their chapters again.
  const watched = new WeakSet<FilesLike>();
  const watch = (): void => {
    const now = current();
    if (!now || watched.has(now)) return;
    watched.add(now);
    now.watch(() => {
      if (current() === now) built.refresh();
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
