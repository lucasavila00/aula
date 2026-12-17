// The app, the same in `aula web` and on a site: the player and its page, the build of the workspace's videos
// on the worker pool, and the narrator of the build (cue tasks on the same pool). `pageApp` takes the browser's services
// (src/services.ts), the entry's files module and the lazies of the page.
//
// The list of videos, the chosen video and the video and the view of the URL are one state
// (src/workspace.ts): each event goes through its function `next`, and `send` here runs the effects
// that it gives. The app starts one time for each load of the page (#1281): a move to another video
// or view changes the URL and the state, and the engine and the narrator stay. `pageApp` reads no
// URL: it gives the React part of the page (src/pages/) its bag of capabilities, and `start` takes
// the router. The code that reads or changes the URL runs in `start`.
//
// The page opens with the first video of the list (or the video of its URL) chosen and
// paused at 0:00: its build runs, so the first-use work (the engine, the narrator) is done
// before the first click. A click on a video goes to the player at once. The page lists the projects each time the set of files
// changes, and the build keeps that load until an edit.
//
// The page's thread keeps only the DOM, the frame clock and the scheduling of the sound (the render
// worker, src/render/, samples and paints the frames): the
// build bundles, asks the narrator for the clock of each cue, draws the chapters on
// it with the engine, asks for the speech of each cue, and gives each drawing and each cue sound
// to the page (src/build/).

import { Capabilities } from "@beff/diy";

import type { LazyScope } from "aula-engine";
import type { EngineModulesCapability } from "aula-engine/capability";

import type { NarrationLanguage, Voice } from "@beff/aula";
import { type BuildPort, buildClient } from "./build/client.ts";
import type { AudioCapability, FilesModule } from "./capabilities.ts";
import { type Crash, showCrash, showStale } from "./crash.ts";
import { type BuildCapability, type Listing, listedVideos, uiStrings, type UiStrings } from "aula-site";
import type { VoiceChoice } from "aula-voice";
import { markup } from "./markup.ts";
import type {
  ChangesCapability,
  PageCapability,
  SlidesCapability,
  SplashCapability,
  StillsCapability,
} from "./shell.ts";
import { bugReport } from "./report.ts";
import type { Place, Router } from "./route.ts";
import type { NarratorProgress } from "./narrator/protocol.ts";
import type { VoiceLoad } from "./narrator/voice-load.ts";
import { createPlayer } from "./player.ts";
import { Splash } from "./splash/splash.ts";
import { videoSlides } from "./slides.ts";
import { articleStills } from "./stills.ts";
import type { RenderLike } from "./render/client.ts";
import type { ToSlide } from "./render/protocol.ts";
import { readSettings, type SettingStore } from "./settings.ts";
import { setting, tuning, voiceChoice } from "./ui/state.ts";
import { Page } from "./view.ts";
import type { WakeCapability, WakeLike } from "./wake.ts";
import {
  type Effect,
  type List,
  next,
  start as startWorkspace,
  type Workspace,
  type WorkspaceEvent,
} from "./workspace.ts";

/** The browser's services (src/services.ts). */
export interface Services {
  document: Document;
  /** The language of the root of the page (#1459), required declared data from its hosts
   * element (`Parsers.Hosts` rejects a page without it): the text of the whole app is resolved
   * from it (uiStrings, with fallback to English for a tag with no catalog). */
  language: NarrationLanguage;
  /** The voices that the site bundles (`aula site --copy-assets`, #1560), from the page's hosts
   * element: the dialog of the voices lists only these. Absent: every voice. */
  voices?: readonly Voice[] | null | undefined;
  /** The page will not be cross-origin isolated and will not load again to become so (#1315,
   * src/isolation/register.ts): the app shows the error screen and plays no video. */
  isolationFailed: boolean;
  /** The store of the player's settings (src/settings.ts, #1024): the page's `localStorage`, for
   * the page's site (`siteStore`). */
  settings: SettingStore;
  /** `requestAnimationFrame`: the callback gets the time of the frame, in milliseconds. */
  frame(callback: (time: number) => void): void;
  audio: Capabilities<AudioCapability>["audio"];
  /** The screen wake lock: the player holds it while it plays (src/wake.ts). */
  wake: WakeLike;
  /** Starts the build (src/build/build-task.ts) on the worker pool, with the port to the narrator
   * (`narrator`): the page's port to it, and the player's setting of the voice at the start. */
  build(narrator: MessagePort, voices: VoiceChoice): BuildPort;
  /** The render task (src/render/render-task.ts) on the worker pool. */
  renderer(): RenderLike;
  /** The PNG of each frame of `frames` of `scene`: the stills of an article (#1265), painted by the
   * render task. */
  paintStills(scene: Uint8Array<ArrayBuffer>, frames: number[]): Promise<Blob[]>;
  /** The bitmap of the thumbnail scene `scene`, painted by the render task (ADR 16). */
  paintThumbnail(scene: Uint8Array<ArrayBuffer>): Promise<ImageBitmap>;
  /** Gives `message` to the slide task of the render worker (#1262): it paints one slide
   * frame live on the slides page's canvas. */
  slidePaint(message: ToSlide): Promise<{ frame: number }>;
  /** A URL of `blob` (`URL.createObjectURL`) once its picture is decoded, and its end. */
  blobUrl(blob: Blob): Promise<string>;
  dropUrl(url: string): void;
  /** The download of aula-voice's weight file, which the page's HTML started before this script
   * ran. `progress` gets the bytes that arrived and the length of the pinned file. */
  weights(progress: (received: number, total: number) => void): Promise<Uint8Array<ArrayBuffer>>;
  /** The narrator of the build: each cue is a task on the worker pool, whose workers get the
   * downloaded `weights`. The port to give to the build. `progress` gets the start of the first cue
   * and its end. `loading` gets the load of a voice that is not aula-voice, and null when no voice
   * loads. */
  narrator(
    weights: Promise<Uint8Array<ArrayBuffer>>,
    progress: (report: NarratorProgress) => void,
    loading: (load: VoiceLoad | null | undefined) => void,
  ): MessagePort;
  /** The viewer cancelled the load of a voice: its indicator goes. */
  cancelLoad(): void;
  /** Downloads and checks the files of `voice` (a pick in the cog menu). The load of the voice
   * (`loading` of `narrator`) shows from now: the download, then the start of the voice, until its
   * first answer. It rejects with what failed: the file and the cause. */
  prepare(voice: Voice, signal: AbortSignal): Promise<void>;
  /** Stops every worker of the pool: an error stopped the app. */
  stop(): void;
  /** Calls `crash` with each error that went up to the page (its `error` and
   * `unhandledrejection` events): its message and its place. Calls `stale` for a stale site
   * bundle (#1314), which the page shows with the reload screen, not the error screen. */
  onError(crash: (crash: Crash) => void, stale: () => void): void;
  /** Loads the page again. */
  reload(): void;
  /** The browser, for the bug report: `navigator.userAgent`. */
  browser: string;
  /** Puts `text` on the clipboard. */
  copy(text: string): Promise<void>;
  /** The compiled core modules of the engine, for the workers: the page never runs the engine. */
  getEngineModules: Capabilities<EngineModulesCapability>["getEngineModules"];
}

/** The app of a page: the bag of capabilities of its React part, and its start on the URL. */
export interface App {
  capabilities: Capabilities<PageCapability>;
  /** Opens the video and the view of the URL of `router`, and follows its changes. */
  start(router: Router): void;
}

/** The list of a page with no files. */
const NO_VIDEOS: Listing = { root: "series", title: "", description: null, series: [] };

/** Makes the app in `services.document`, with the lazies of the page. At its start, the page opens
 * the video and the view of its URL, a click on a video puts the URL of its player in the history,
 * and a link, back and forward choose the video of the URL (the first video for the list) and show
 * its view. */
export function pageApp(services: Services, files: FilesModule, lazies: LazyScope): App {
  const document = services.document;
  const strings: UiStrings = uiStrings(services.language);
  // The splash (src/splash/) is in the page's HTML and stays: the app's markup goes beside it.
  const splash = new Splash(document, strings);
  document.body.insertAdjacentHTML("afterbegin", markup(strings));
  // Vite's `appBuild` inlines the version tag and an optional commit SHA (Pages sets
  // `AULA_COMMIT_SHA`; npm and local builds leave it empty). The React part shows them in the
  // build tag of the Info dialog, through the bag of the page (`build`).
  const tagEnv = import.meta.env.AULA_BUILD_TAG;
  const commitEnv = import.meta.env.AULA_COMMIT_SHA;
  const tag = typeof tagEnv === "string" ? tagEnv : "";
  const commit = typeof commitEnv === "string" ? commitEnv : "";
  splash.start();
  // The weight file has been downloading since the first byte of the HTML, in parallel with this
  // script and the engine. The workers of the cues, which start with the first cue of the
  // build (after its first project load), take it.
  splash.voice("download", 0, null);
  const weights = services
    .weights((received, total) => splash.voice("download", received, total))
    .then((bytes) => {
      splash.voice("downloaded", bytes.length, bytes.length);
      return bytes;
    });
  /** The list of videos and the chosen video: `send` changes it. `start` gives it the place of
   * the URL. */
  let state: Workspace = startWorkspace(null, "video");
  const current = () => (state.kind === "open" ? files.files() : null);
  // The UI (src/ui/) does the effects of the voice setting through the app: the downloads of a
  // pick, the player's wait for the new voice, and the build with the new setting.
  const page = new Page(
    document,
    {
      settings: services.settings,
      prepare: (voice, signal) => services.prepare(voice, signal),
      cancelLoad: () => {
        services.cancelLoad();
      },
      expect: (voice) => {
        player.expect(voice);
      },
      useVoice: (choice) => {
        built.voices(choice, player.place());
      },
      // The load of a picked voice failed (#1315): the error screen, as a worker crash.
      crash: (message) => {
        send({ type: "crashed", crash: { message, place: null, stack: [] } });
      },
      useSpeed: (speed) => {
        useSpeed(speed);
      },
      useTuning: (value) => {
        built.tune(value, player.place());
      },
    },
    () => services.renderer(),
    strings,
    services.language,
    services.voices,
  );
  page.showView("video");
  /** The voice of the video that plays, for the bug report: null before its first build. */
  let voiceInUse: Voice | null | undefined = null;
  // The kept settings (#1024), read once before the first build.
  page.send({
    type: "kept",
    settings: readSettings(services.settings, services.language),
  });
  const narrator = services.narrator(
    weights,
    (report) => {
      splash.voice(report.kind === "ready" ? "done" : "start", 0, null);
    },
    (load) => {
      player.voice(load);
    },
  );
  const built = buildClient(services.build(narrator, voiceChoice(page.ui.state)), current, (stage) => {
    splash.engine(stage === "engine" ? "project" : "done");
  });
  // The build mixes the sound at the rate of the audio context (#1110): it gets the rate when the
  // page makes the context, on its first use.
  services.audio.made((rate) => {
    built.rate(rate);
  });
  // The first video is drawn, or the load failed and the page shows why: the splash ends.
  page.onSettled = () => {
    splash.end();
  };
  page.reads(async (path) => await current()?.bytes(path));
  const all = Capabilities.create<AudioCapability | BuildCapability | WakeCapability>({
    audio: services.audio,
    // The build tag names the voice that speaks the video.
    build: {
      ...built.build,
      watch: (name, watching) => {
        built.build.watch(name, {
          changed: (now) => {
            voiceInUse = now.voice;
            page.playingVoice(now.voice);
            page.send({ type: "video", name, theme: now.theme });
            page.notice(now.theme?.notice);
            watching.changed(now);
          },
        });
      },
    },
    wake: services.wake,
  });
  const player = createPlayer(all, page, strings);
  /** The player and the build play at `speed` (#1151): the player waits at its place until the
   * build's sound is at it. */
  const useSpeed = (speed: number): void => {
    player.speed(speed);
    built.speed(speed);
  };
  // The kept speed, before the first video.
  useSpeed(setting(page.ui.state, "speed"));
  // The kept pauses and mix (#1115), before the first video.
  built.tune(tuning(page.ui.state), player.place());
  /** The errors after the first one, for the bug report; and the function that writes the report
   * of the error screen again. */
  const later: Crash[] = [];
  let reported: (() => void) | null | undefined = null;
  /** Runs `effect` of an event of the workspace. */
  const run = (effect: Effect): void => {
    switch (effect.kind) {
      case "refresh":
        // After an edit, the build makes its chapters again, from the chapter that plays.
        page.forgetClips();
        built.refresh(player.place());
        return;
      case "show":
        show(effect.list);
        return;
      case "choose":
        page.pick(effect.name);
        player.choose(effect.name, effect.play);
        return;
      case "play":
        player.play();
        return;
      case "title":
        document.title = effect.text;
        return;
      case "view":
        // The player plays only in its own view.
        if (effect.view !== "video") player.pause();
        page.showView(effect.view);
        return;
      case "later":
        later.push(effect.crash);
        reported?.();
        return;
      case "stale": {
        // The site bundle is stale (#1314): playback, the builds and the pool stop, and the
        // reload screen takes the place of the page. A reload fetches a fresh `index.html`,
        // which names this build's files. The errors of the stopped work show nothing: the
        // workspace is stale, so they get no effect.
        player.pause();
        built.stop();
        services.stop();
        showStale(
          document,
          {
            reload: () => {
              services.reload();
            },
          },
          strings,
        );
        return;
      }
      default: {
        // An error went up: playback, the builds and the frame loop stop, and the error screen takes
        // the place of the page. The first error wins.
        player.pause();
        built.stop();
        services.stop();
        const first = effect.crash;
        reported = showCrash(
          document,
          first,
          {
            reload: () => {
              services.reload();
            },
            report: () =>
              bugReport({
                tag,
                commit,
                url: document.URL,
                voice: `${voiceInUse ?? "none yet"} (setting: ${voiceChoice(page.ui.state).picked ?? "recommended"})`,
                browser: services.browser,
                crash: first,
                later,
              }),
            copy: (report) => services.copy(report),
          },
          strings,
        );
      }
    }
  };
  /** Gives `event` to the workspace, and runs its effects. */
  const send = (event: WorkspaceEvent): void => {
    const step = next(state, event, (view) => strings.views[view]);
    state = step.state;
    for (const effect of step.effects) run(effect);
  };
  // The one handler of the page: an error that went up stops the app.
  services.onError(
    (crash) => {
      send({ type: "crashed", crash });
    },
    () => {
      send({ type: "stale" });
    },
  );
  // A page that is not cross-origin isolated after its one isolation reload (#1315): the same
  // error screen as each other crash, before the list comes or a video plays. There is no
  // fallback voice.
  if (services.isolationFailed) {
    send({ type: "crashed", crash: { message: strings.app.isolationError, place: null, stack: [] } });
  }
  /** The slides of the videos (#1262): the build draws a chapter's slides on demand, and the
   * render task paints the current slide live. The slide show follows the URL and the keys. */
  const getSlides = lazies.sync(() =>
    videoSlides({
      ask: (name, chapter, key) => built.slides(name, chapter, key),
      paint: (message) => services.slidePaint(message),
      frame: () =>
        new Promise((resolve) => {
          services.frame(resolve);
        }),
      side: page.side,
      settled: () => {
        splash.end();
      },
    }),
  );
  page.wire(player, (level) => {
    all.audio.volume(level);
  });
  // A browser starts the sound only in a click (Safari, and Chrome before the first click on the
  // page). So each click on the page starts the sound clock.
  // The listener is on the document, after the controls: a control sees the clock as it was
  // before the click.
  document.addEventListener("click", () => {
    player.unlock();
  });
  // A page that is hidden or shown again ends the run of the notice of a slow voice (#1394): the
  // state of the document at the start first.
  player.visible(document.visibilityState === "visible");
  document.addEventListener("visibilitychange", () => {
    player.visible(document.visibilityState === "visible");
  });
  // Left, Right, Home and End walk the slides while they show (slides.ts).
  document.addEventListener("keydown", (event) => {
    getSlides().key(event);
  });
  const tick = (): void => {
    if (state.kind !== "open") return;
    services.frame(tick);
    const moment = player.tick();
    if (moment) page.render(moment);
  };
  services.frame(tick);
  // The header shows the site's title: the title of the page's HTML until the site bundle gives
  // it, and on a page with no site bundle.
  page.siteTitle(document.title);
  /** Lists the videos: from the site bundle, which Node writes, so the list shows at once and no
   * chapter loads. When it has diagnostics, the build worker writes their texts. With no files,
   * the list is empty. A stale bundle (#1314) rejects here and goes up to the page's one handler,
   * which stops the app with the reload screen. */
  async function list(): Promise<void> {
    const listing = (await files.files()?.listing()) ?? { _tag: "Right", right: NO_VIDEOS };
    if (listing._tag === "Left") {
      send({ type: "listed", result: { _tag: "Left", left: await built.shown(listing.left) }, site: null });
      return;
    }
    page.siteTitle(listing.right.title);
    send({ type: "listed", result: listing, site: listing.right.title });
  }
  /** Shows the list that came. */
  function show(listed: Exclude<List, { kind: "loading" }>): void {
    if (listed.kind === "failed") page.fail(strings.app.videosCouldNotLoad, listed.errors);
    const listing = listed.kind === "listed" ? listed.listing : null;
    const count = listing == null ? 0 : listedVideos(listing).length;
    splash.videos(count);
    if (count === 0) splash.end();
    page.videos(listing);
  }
  /** The stills of the articles (#1265): the build draws them, and the render task paints them. */
  const getStills = lazies.sync(() =>
    articleStills({
      ask: (name, chapter) => built.stills(name, chapter),
      // The thumbnail of a video comes from the entry file of the bundle (ADR 16): no chapter loads.
      thumbnail: (name) => built.thumbnail(name),
      paint: (scene, frames) => services.paintStills(scene, frames),
      paintThumbnail: (scene) => services.paintThumbnail(scene),
      url: (blob) => services.blobUrl(blob),
      drop: (url) => {
        services.dropUrl(url);
      },
    }),
  );
  /** The listeners of the changes of the files: the React part of the page (`changes`). */
  const changes: (() => void)[] = [];
  files.files()?.watch(() => {
    send({ type: "module changed" });
    getStills().forget();
    getSlides().forget();
    for (const changed of changes) changed();
  });
  const capabilities = page.shell(
    Capabilities.create<
      StillsCapability | SlidesCapability | SplashCapability | ChangesCapability | EngineModulesCapability
    >({
      getStills,
      getSlides,
      splash: {
        settled: () => {
          splash.end();
        },
      },
      changes: {
        changed: (listener) => {
          changes.push(listener);
        },
      },
      getEngineModules: services.getEngineModules,
    }),
    { tag, commit },
  );
  return {
    capabilities,
    start: (router) => {
      /** The URL is at `place`: the workspace and the slides follow it. */
      const placed = (place: Place): void => {
        send({ type: "url changed", name: place.video, view: place.view });
        getSlides().placed(place);
      };
      placed(router.current());
      router.changed(() => {
        placed(router.current());
      });
      // A click on a video chooses it and puts the URL of its player in the history.
      page.onViewerChoice = (name) => {
        send({ type: "chose", name });
        router.push(name);
      };
      // The fragment of the URL follows the slide show.
      getSlides().moved((video, id) => {
        router.slide(video, id);
      });
      if (!services.isolationFailed) {
        page.listing(true);
        void list();
      }
    },
  };
}
