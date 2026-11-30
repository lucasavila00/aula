// The app, the same in both builds: the player and its page, the in-browser build of the
// workspace's videos, and the settings page. `runApp` takes the browser's services
// (src/browser.ts), the build's default settings and the entry's files module.

import { Capabilities } from "@beff/diy";

import type { ChapterStore, ChapterStoreCapability } from "./build/narration.ts";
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

/** The browser's services (src/browser.ts). */
export interface Services {
  document: Document;
  /** `requestAnimationFrame`. */
  frame(callback: () => void): void;
  clock: Capabilities<ClockCapability>["clock"];
  audio: Capabilities<AudioCapability>["audio"];
  /** The narrator of a setting. */
  narrator(setting: NarratorSetting): NarratorLike;
  /** The projects of a workspace's files, bundled and loaded in this page. */
  projects(files: FilesLike): Promise<LocalProject[]>;
  /** Narrated chapters, kept between visits. */
  store: ChapterStore;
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
  const built = localVideos(
    Capabilities.extend(
      capabilities,
      Capabilities.create<ChapterStoreCapability | WorkspaceCapability>({
        workspace: {
          projects: async () => {
            const workspace = files.files();
            return workspace ? services.projects(workspace) : [];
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
  const list = async (): Promise<void> => {
    try {
      page.videos(await all.videos.list(), (slug) => {
        player.choose(slug);
      });
      // oxlint-disable-next-line lonim/no-catch -- the app's top level: it shows the error
    } catch (error) {
      page.fail(`The videos could not load: ${error instanceof Error ? error.message : String(error)}`);
    }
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
    const current = files.files();
    if (!current || watched.has(current)) return;
    watched.add(current);
    current.watch(() => {
      if (files.files() === current) built.refresh();
    });
  };
  const workspace = document.querySelector("nav .workspace");
  if (workspace instanceof HTMLElement) {
    files.mount?.(
      workspace,
      () => {
        watch();
        void list();
      },
      (message) => {
        page.fail(message);
      },
    );
  }
  watch();
  void list();
}
