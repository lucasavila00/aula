// The app, the same in `aula web` and on a site: the player and its page, the build of the workspace's videos
// on the worker pool, and the narrator of the build (cue tasks on the same pool). `pageApp` takes the bag of the
// browser's capabilities (src/services.ts), with the lazies of the page, and the entry's files module.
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

import { Capabilities, type Capability } from "@beff/diy";

import { type AssetsCapability, type PinnedFile, type RunStorageCapability, once } from "aula-engine";

import type { NarrationLanguage } from "@beff/aula";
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
import type { Splash } from "./splash/splash.ts";
import type { PoolCapability } from "./pool/pool-browser.ts";
import { videoSlides } from "./slides.ts";
import { articleStills } from "./stills.ts";
import { paintSlide, paintStills, paintThumbnail, poolRenderer, type SlidePortCapability } from "./render/client.ts";
import { readSettings, type SettingStore } from "./settings.ts";
import { setting, tuning, voiceChoice } from "./ui/state.ts";
import { Page } from "./view.ts";
import type { WakeCapability } from "./wake.ts";
import {
  type Effect,
  type List,
  next,
  start as startWorkspace,
  type Workspace,
  type WorkspaceEvent,
} from "./workspace.ts";

/** The page's document. */
type DocumentCapability = Capability<"document", Document>;
/** The language of the root of the page (#1459), required declared data from its hosts element
 * (`Parsers.Hosts` rejects a page without it): the text of the whole app is resolved from it
 * (uiStrings, with fallback to English for a tag with no catalog). */
type LanguageCapability = Capability<"language", NarrationLanguage>;
/** The voices of the page (`PageData.voices`): the voices of the site that speak its language. The
 * dialog of the voices lists only these, and a kept voice of another is not valid here. */
type SiteVoicesCapability = Capability<"voices", readonly string[]>;
/** The weight file of aula-voice in the language of the root (`PageData.weights`): the app reads it
 * when it opens a video. */
type WeightsCapability = Capability<"weights", PinnedFile>;
/** The page will not be cross-origin isolated and will not load again to become so (#1315,
 * src/isolation/register.ts): the app shows the error screen and plays no video. */
type IsolationFailedCapability = Capability<"isolationFailed", boolean>;
/** The store of the player's settings (src/settings.ts, #1024): the page's `localStorage`, for the
 * page's site (`siteStore`). */
type SettingsCapability = Capability<"settings", SettingStore>;
/** `requestAnimationFrame`: the callback gets the time of the frame, in milliseconds. */
type FrameCapability = Capability<"frame", (callback: (time: number) => void) => void>;
/** Starts the build (src/build/build-task.ts) on the worker pool, with the port to the narrator
 * (`narrator`): the page's port to it, and the player's setting of the voice at the start. */
type OpenBuildCapability = Capability<"openBuild", (narrator: MessagePort, voices: VoiceChoice) => BuildPort>;
/** A URL of `blob` (`URL.createObjectURL`) once its picture is decoded. */
type BlobUrlCapability = Capability<"blobUrl", (blob: Blob) => Promise<string>>;
/** The end of a URL of `blobUrl`. */
type DropUrlCapability = Capability<"dropUrl", (url: string) => void>;
/** The narrator of the build: each cue is a task on the worker pool, whose workers get the weight
 * file (`assets.hosted`). The port to give to the build. `progress` gets the start of the first
 * cue and its end. `loading` gets the load of a voice that is not aula-voice, and null when no
 * voice loads. */
type NarratorPortCapability = Capability<
  "narratorPort",
  (progress: (report: NarratorProgress) => void, loading: (load: VoiceLoad | null | undefined) => void) => MessagePort
>;
/** The viewer cancelled the load of a voice: its indicator goes. */
type CancelLoadCapability = Capability<"cancelLoad", () => void>;
/** Downloads and checks the files of `voice` (a pick in the cog menu). The load of the voice
 * (`loading` of `narratorPort`) shows from now: the download, then the start of the voice, until
 * its first answer. It rejects with what failed: the file and the cause. */
type PrepareCapability = Capability<"prepare", (voice: string, signal: AbortSignal) => Promise<void>>;
/** Calls `crash` with each error that went up to the page (its `error` and `unhandledrejection`
 * events): its message and its place. Calls `stale` for a stale site bundle (#1314), which the
 * page shows with the reload screen, not the error screen. */
type OnErrorCapability = Capability<"onError", (crash: (crash: Crash) => void, stale: () => void) => void>;
/** Loads the page again. */
type ReloadCapability = Capability<"reload", () => void>;
/** The browser, for the bug report: `navigator.userAgent`. */
type BrowserCapability = Capability<"browser", string>;
/** Puts `text` on the clipboard. */
type CopyCapability = Capability<"copy", (text: string) => Promise<void>>;
/** The splash of the page's HTML (src/splash/): it shows the load of the page. */
type SplashScreenCapability = Capability<"splash", Splash>;

/** The browser's capabilities of the app (src/services.ts). The worker pool runs the build, the
 * render task and the cues: an error that stops the app closes it. The compiled core modules of
 * the engine are for the workers: the page never runs the engine. aula-voice's weight file is read
 * when the app opens a video (`choose`) and by the workers of the cues. */
export type AppCapability =
  | AssetsCapability
  | AudioCapability
  | BlobUrlCapability
  | BrowserCapability
  | CancelLoadCapability
  | CopyCapability
  | DocumentCapability
  | DropUrlCapability
  | FrameCapability
  | IsolationFailedCapability
  | LanguageCapability
  | RunStorageCapability
  | NarratorPortCapability
  | OnErrorCapability
  | OpenBuildCapability
  | PoolCapability
  | PrepareCapability
  | ReloadCapability
  | SettingsCapability
  | SiteVoicesCapability
  | SlidePortCapability
  | WeightsCapability
  | SplashScreenCapability
  | WakeCapability;

/** The app of a page: the bag of capabilities of its React part, and its start on the URL. */
export interface App {
  capabilities: Capabilities<PageCapability>;
  /** Opens the video and the view of the URL of `router`, and follows its changes. */
  start(router: Router): void;
}

/** The list of a page with no files. */
const NO_VIDEOS: Listing = { root: "series", title: "", description: null, series: [] };

/** Makes the app in `capabilities.document`. At its start, the page opens
 * the video and the view of its URL, a click on a video puts the URL of its player in the history,
 * and a link, back and forward choose the video of the URL (the first video for the list) and show
 * its view. */
export function pageApp(capabilities: Capabilities<AppCapability>, files: FilesModule): App {
  const strings: UiStrings = uiStrings(capabilities.language);
  // The splash stays: the app's markup goes beside it.
  capabilities.document.body.insertAdjacentHTML("afterbegin", markup(strings));
  // Vite's `appBuild` inlines the version tag and an optional commit SHA (Pages sets
  // `AULA_COMMIT_SHA`; npm and local builds leave it empty). The React part shows them in the
  // build tag of the Info dialog, through the bag of the page (`build`).
  const tagEnv = import.meta.env.AULA_BUILD_TAG;
  const commitEnv = import.meta.env.AULA_COMMIT_SHA;
  const tag = typeof tagEnv === "string" ? tagEnv : "";
  const commit = typeof commitEnv === "string" ? commitEnv : "";
  capabilities.splash.start();
  /** The list of videos and the chosen video: `send` changes it. `start` gives it the place of
   * the URL. */
  let state: Workspace = startWorkspace(null, "video");
  const current = () => (state.kind === "open" ? files.files() : null);
  // The UI (src/ui/) does the effects of the voice setting through the app: the downloads of a
  // pick, the player's wait for the new voice, and the build with the new setting.
  const page = new Page(
    capabilities.document,
    {
      settings: capabilities.settings,
      prepare: capabilities.prepare,
      cancelLoad: capabilities.cancelLoad,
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
    () => poolRenderer(capabilities),
    strings,
    capabilities.language,
    capabilities.voices,
  );
  page.showView("video");
  /** The voice of the video that plays, for the bug report: null before its first build. */
  let voiceInUse: string | null | undefined = null;
  // The kept settings (#1024), read once before the first build.
  page.send({
    type: "kept",
    settings: readSettings(capabilities.settings, capabilities.voices),
  });
  const narrator = capabilities.narratorPort(
    (report) => {
      capabilities.splash.voice(report.kind === "ready" ? "done" : "start", 0, null);
    },
    (load) => {
      player.voice(load);
    },
  );
  const built = buildClient(capabilities.openBuild(narrator, voiceChoice(page.ui.state)), current, (stage) => {
    capabilities.splash.engine(stage === "engine" ? "project" : "done");
  });
  // The build mixes the sound at the rate of the audio context (#1110): it gets the rate when the
  // page makes the context, on its first use.
  capabilities.audio.made((rate) => {
    built.rate(rate);
  });
  // The first video is drawn, or the load failed and the page shows why: the splash ends.
  page.onSettled = () => {
    capabilities.splash.end();
  };
  page.reads(async (path) => await current()?.bytes(path));
  const all = Capabilities.create<AudioCapability | BuildCapability | WakeCapability>({
    audio: capabilities.audio,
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
    holdWake: capabilities.holdWake,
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
        // A failed download goes up to the page's handler.
        void capabilities.assets.hosted(capabilities.weights);
        page.pick(effect.name);
        player.choose(effect.name, effect.play);
        return;
      case "play":
        player.play();
        return;
      case "title":
        capabilities.document.title = effect.text;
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
        void capabilities.pool.close();
        showStale(capabilities.document, { reload: capabilities.reload }, strings);
        return;
      }
      default: {
        // An error went up: playback, the builds and the frame loop stop, and the error screen takes
        // the place of the page. The first error wins.
        player.pause();
        built.stop();
        void capabilities.pool.close();
        const first = effect.crash;
        reported = showCrash(
          capabilities.document,
          first,
          {
            reload: capabilities.reload,
            report: () =>
              bugReport({
                tag,
                commit,
                url: capabilities.document.URL,
                voice: `${voiceInUse ?? "none yet"} (setting: ${voiceChoice(page.ui.state).picked ?? "recommended"})`,
                browser: capabilities.browser,
                crash: first,
                later,
              }),
            copy: capabilities.copy,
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
  capabilities.onError(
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
  if (capabilities.isolationFailed) {
    send({ type: "crashed", crash: { message: strings.app.isolationError, place: null, stack: [] } });
  }
  /** The slides of the videos (#1262): the build draws a chapter's slides on demand, and the
   * render task paints the current slide live. The slide show follows the URL and the keys. */
  const getSlides = () =>
    once(capabilities, "slides", () =>
      videoSlides({
        ask: (name, chapter, key) => built.slides(name, chapter, key),
        paint: (message) => paintSlide(capabilities, message),
        frame: () =>
          new Promise((resolve) => {
            capabilities.frame(resolve);
          }),
        side: page.side,
        settled: () => {
          capabilities.splash.end();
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
  capabilities.document.addEventListener("click", () => {
    player.unlock();
  });
  // A wait for speech in a hidden page does not count for the button of a slow voice: the state
  // of the document at the start first.
  player.visible(capabilities.document.visibilityState === "visible");
  capabilities.document.addEventListener("visibilitychange", () => {
    player.visible(capabilities.document.visibilityState === "visible");
  });
  // Left, Right, Home and End walk the slides while they show (slides.ts).
  capabilities.document.addEventListener("keydown", (event) => {
    getSlides().key(event);
  });
  const tick = (): void => {
    if (state.kind !== "open") return;
    capabilities.frame(tick);
    const moment = player.tick();
    if (moment) page.render(moment);
  };
  capabilities.frame(tick);
  // The header shows the site's title: the title of the page's HTML until the site bundle gives
  // it, and on a page with no site bundle.
  page.siteTitle(capabilities.document.title);
  /** Lists the videos: from the site bundle, which Node writes, so the list shows at once and no
   * chapter loads. When it has diagnostics, the build worker writes their texts. With no files,
   * the list is empty. A stale bundle (#1314) rejects here and goes up to the page's one handler,
   * which stops the app with the reload screen. */
  async function list(): Promise<void> {
    const site = files.files();
    const listing = (await site?.listing()) ?? { _tag: "Right", right: NO_VIDEOS };
    if (listing._tag === "Left") {
      send({ type: "listed", result: { _tag: "Left", left: await built.shown(listing.left) }, site: null });
      return;
    }
    // The paths come with the list, from the same site bundle: the side column shows a video only
    // after the list.
    if (site != null) {
      page.sitePaths(await site.paths());
      page.catalog(await site.catalog());
    }
    page.siteTitle(listing.right.title);
    send({ type: "listed", result: listing, site: listing.right.title });
  }
  /** Shows the list that came. */
  function show(listed: Exclude<List, { kind: "loading" }>): void {
    if (listed.kind === "failed") page.fail(strings.app.videosCouldNotLoad, listed.errors);
    const listing = listed.kind === "listed" ? listed.listing : null;
    const count = listing == null ? 0 : listedVideos(listing).length;
    capabilities.splash.videos(count);
    if (count === 0) capabilities.splash.end();
    page.videos(listing);
  }
  /** The stills of the articles (#1265): the build draws them, and the render task paints them. */
  const getStills = () =>
    once(capabilities, "stills", () =>
      articleStills({
        ask: (name, chapter) => built.stills(name, chapter),
        // The thumbnail of a video comes from the entry file of the bundle (ADR 16): no chapter loads.
        thumbnail: (name) => built.thumbnail(name),
        paint: (scene, frames) => paintStills(capabilities, scene, frames),
        paintThumbnail: (scene) => paintThumbnail(capabilities, scene),
        url: capabilities.blobUrl,
        drop: capabilities.dropUrl,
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
  const shell = page.shell(
    Capabilities.create<ChangesCapability | SlidesCapability | SplashCapability | StillsCapability>({
      getStills,
      getSlides,
      splash: {
        settled: () => {
          capabilities.splash.end();
        },
      },
      changes: {
        changed: (listener) => {
          changes.push(listener);
        },
      },
    }),
    { tag, commit },
  );
  return {
    capabilities: shell,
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
      if (!capabilities.isolationFailed) {
        page.listing(true);
        void list();
      }
    },
  };
}
