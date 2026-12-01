// The app, the same in both builds: the player and its page, the in-browser build of the
// workspace's videos, and the settings page. `runApp` takes the browser's services
// (src/browser.ts), the build's default settings and the entry's files module. A project zip
// that the viewer drops or opens (src/zip.ts) takes the place of the module's files, until the
// module's files change.

import { Capabilities } from "@beff/diy";
import type { Either } from "@beff/aula/errors";

import type { SpeechStore, SpeechStoreCapability } from "./build/narration.ts";
import { localVideos, type WorkspaceCapability } from "./build/videos.ts";
import type { LocalProject } from "./build/workspace.ts";
import type {
  AudioCapability,
  BuildCapability,
  ClockCapability,
  FilesLike,
  FilesModule,
  NarratorCapability,
  NarratorLike,
  VideosCapability,
} from "./capabilities.ts";
import { MARKUP } from "./markup.ts";
import { Parsers } from "./parsers.ts";
import { createPlayer } from "./player.ts";
import { currentSettings, type NarratorSetting, type Settings, type SettingsStorage } from "./settings.ts";
import { wireSettings } from "./settings-view.ts";
import { Page } from "./view.ts";
import { zipFiles } from "./zip.ts";

/** The browser's services (src/browser.ts). */
export interface Services {
  document: Document;
  /** `requestAnimationFrame`. */
  frame(callback: () => void): void;
  clock: Capabilities<ClockCapability>["clock"];
  audio: Capabilities<AudioCapability>["audio"];
  /** The narrator of a setting. */
  narrator(setting: NarratorSetting): NarratorLike;
  /** The projects of a workspace's files, bundled and loaded in this page; a Left has the error
   * of the workspace's code. */
  projects(files: FilesLike): Promise<Either<string, LocalProject[]>>;
  /** Calls `show` with the message of each error that went up to the page (its `error` and
   * `unhandledrejection` events). */
  onError(show: (message: string) => void): void;
  /** The speech of narrated cues, kept between visits. */
  store: SpeechStore;
  settings: SettingsStorage;
}

/** A narrator that forwards to the one of the current setting, so a new setting applies with
 * no reload. */
function switchable(make: (setting: NarratorSetting) => NarratorLike, first: NarratorSetting) {
  let current = make(first);
  const narrator: NarratorLike = {
    speak: (text, speed) => current.speak(text, speed),
    status: () => current.status(),
  };
  return {
    narrator,
    use: (setting: NarratorSetting) => {
      current = make(setting);
    },
  };
}

/** Starts the app in `services.document`. */
export function runApp(services: Services, defaults: Settings, files: FilesModule): void {
  const document = services.document;
  document.body.innerHTML = MARKUP;
  let settings = currentSettings(defaults, services.settings, (v): v is Settings => Parsers.Settings.validate(v));
  const narration = switchable((setting) => services.narrator(setting), settings.narrator);
  const capabilities = Capabilities.create<AudioCapability | ClockCapability | NarratorCapability>({
    clock: services.clock,
    audio: services.audio,
    narrator: narration.narrator,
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
  const all = Capabilities.extend(
    capabilities,
    Capabilities.create<BuildCapability | VideosCapability>({ videos: built.videos, build: built.build }),
  );
  const page = new Page(document);
  // The one handler of the page: an error that went up shows here.
  services.onError((message) => {
    page.fail(message);
  });
  const player = createPlayer(all, page);
  page.wire(player, (level) => {
    all.audio.volume(level);
  });
  const tick = (): void => {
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
    const projects = await all.videos.list();
    if (projects._tag === "Left") page.fail(`The videos could not load: ${projects.left}`);
    const listed = projects._tag === "Right" ? projects.right : [];
    const shown = await shelved;
    const own = listed.filter((project) => !shown.some((video) => video.slug === project.slug));
    page.videos([...shown, ...own], (slug) => {
      if (listed.some((project) => project.slug === slug)) player.choose(slug);
      // A shelf video that the files do not have: its zip opens, then plays.
      else if (shelf) void shelf.zip(slug).then(open);
    });
    const [only, ...more] = listed;
    if (play && only !== undefined && more.length === 0) page.pick(only.slug);
  };
  wireSettings(
    document,
    () => settings,
    (saved) => {
      if (saved) services.settings.save(JSON.stringify(saved));
      else services.settings.clear();
      settings = saved ?? defaults;
      narration.use(settings.narrator);
    },
  );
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
  const open = async (bytes: Uint8Array): Promise<void> => {
    opened = zipFiles(bytes);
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
function wireZip(document: Document, open: (bytes: Uint8Array) => Promise<void>): void {
  const input = document.querySelector("nav .zip input");
  const button = document.querySelector("nav .open-zip");
  if (!(input instanceof HTMLInputElement) || !(button instanceof HTMLButtonElement)) return;
  const read = async (file: File): Promise<void> => {
    await open(new Uint8Array(await file.arrayBuffer()));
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
