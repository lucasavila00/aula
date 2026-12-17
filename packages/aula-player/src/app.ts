// The app, the same in `aula web` and on a site: the player and its page, the build of the workspace's videos
// on the worker pool, and the narrator of the build (cue tasks on the same pool). `pageApp` takes the bag of the
// page (src/services.ts) and what the page's data says of the site (`Site`).
//
// The list of videos, the chosen video and the video and the view of the URL are one state
// (src/workspace.ts): each event goes through its function `next`, and `send` here runs the effects
// that it gives. The app starts one time for each load of the page (#1281): a move to another video
// or view changes the URL and the state, and the engine and the narrator stay. `pageApp` reads no
// URL: it gives the React part of the page (src/pages/) its props (`Shell`), and `start` takes the
// router. The code that reads or changes the URL runs in `start`.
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

import type { Capabilities } from "@beff/diy";
import { once, type RunStorageCapability } from "aula-engine";
import type { ClockCapability, HttpCapability, LogCapability } from "aula-engine/capability";

import type { Voice } from "@beff/aula";
import { type BuildPort, buildClient } from "./build/client.ts";
import type {
  FilesCapability,
  PageAssetsCapability,
  PageCapability,
  PageIo,
  PageNarratorCapability,
  Site,
  ThreadCapability,
} from "./capabilities.ts";
import { type Crash, showCrash, showStale } from "./crash.ts";
import { type BuildLike, type Listing, listedVideos, uiStrings, type UiStrings } from "aula-site";
import { aulaVoiceOf, type VoiceChoice } from "aula-voice";
import { markup } from "./markup.ts";
import type { Shell } from "./shell.ts";
import { bugReport } from "./report.ts";
import type { Place, Router } from "./route.ts";
import { getPoolMemoized, getVoiceLoadsMemoized, narratorWorkers } from "./pool/page-pool.ts";
import { browserTask } from "./pool/tasks.ts";
import { prepareVoice } from "./narrator/page-narrator.ts";
import type { NarratorProgress } from "./narrator/protocol.ts";
import { serveNarrator } from "./narrator/serve.ts";
import { createPlayer } from "./player.ts";
import { getSplashMemoized } from "./splash/splash.ts";
import { videoSlides } from "./slides.ts";
import { articleStills } from "./stills.ts";
import { getSlidesChannelMemoized, paintSlide, paintStills, paintThumbnail, poolRenderer } from "./render/client.ts";
import { readSettings } from "./settings.ts";
import { setting, tuning, voiceChoice } from "./ui/state.ts";
import { Page } from "./view.ts";
import {
  type Effect,
  type List,
  next,
  start as startWorkspace,
  type Workspace,
  type WorkspaceEvent,
} from "./workspace.ts";

/** The bag of the page. */
type PageCapabilities = Capabilities<PageIo>;

const OPEN_BUILD = browserTask("build", "open");

/** Starts the build (src/build/build-task.ts) on the worker pool, with the port to the narrator
 * (`narrator`) and the player's setting of the voice at the start: the page's port to it. The
 * build lives in its worker: the task only starts it. An error goes up. */
function openBuild(
  capabilities: Capabilities<
    | ClockCapability
    | FilesCapability
    | HttpCapability
    | LogCapability
    | PageAssetsCapability
    | PageCapability
    | RunStorageCapability
    | ThreadCapability
  >,
  narrator: MessagePort,
  voices: VoiceChoice,
): BuildPort {
  const channel = new MessageChannel();
  void getPoolMemoized(capabilities).run(
    OPEN_BUILD,
    {
      port: channel.port1,
      slidePort: getSlidesChannelMemoized(capabilities).port1,
      narrator,
      folder: capabilities.thread.folder,
      voices,
      workers: narratorWorkers(capabilities),
    },
    { affinity: "build" },
  );
  return channel.port2;
}

/** The narrator of the build: the port to give to the build, on whose other end the page answers
 * with `capabilities.narrator`. `progress` gets the start of the first cue and its end. */
function narratorPort(
  capabilities: Capabilities<PageNarratorCapability>,
  progress: (report: NarratorProgress) => void,
): MessagePort {
  const channel = new MessageChannel();
  serveNarrator(channel.port1, capabilities.narrator, progress);
  return channel.port2;
}

/** The app of a page: the props of its React part, and its start on the URL. */
export interface App {
  shell: Shell;
  /** Opens the video and the view of the URL of `router`, and follows its changes. */
  start(router: Router): void;
}

/** The list of a page with no files. */
const NO_VIDEOS: Listing = { root: "series", title: "", description: null, series: [] };

/** Makes the app in `capabilities.document`, for `site`. At its start, the page opens
 * the video and the view of its URL, a click on a video puts the URL of its player in the history,
 * and a link, back and forward choose the video of the URL (the first video for the list) and show
 * its view. */
export function pageApp(capabilities: PageCapabilities, site: Site): App {
  const strings: UiStrings = uiStrings(site.language);
  const splash = getSplashMemoized(capabilities, site.language);
  // The splash stays: the app's markup goes beside it.
  capabilities.document.body.insertAdjacentHTML("afterbegin", markup(strings));
  // Vite's `appBuild` inlines the version tag and an optional commit SHA (Pages sets
  // `AULA_COMMIT_SHA`; npm and local builds leave it empty). The React part shows them in the
  // build tag of the Info dialog, through its shell (`build`).
  const tagEnv = import.meta.env.AULA_BUILD_TAG;
  const commitEnv = import.meta.env.AULA_COMMIT_SHA;
  const tag = typeof tagEnv === "string" ? tagEnv : "";
  const commit = typeof commitEnv === "string" ? commitEnv : "";
  splash.start();
  /** The list of videos and the chosen video: `send` changes it. `start` gives it the place of
   * the URL. */
  let state: Workspace = startWorkspace(null, "video");
  const current = () => (state.kind === "open" ? capabilities.files.files() : null);
  // The UI (src/ui/) does the effects of the voice setting through the app: the downloads of a
  // pick, the player's wait for the new voice, and the build with the new setting.
  const page = new Page(
    capabilities.document,
    {
      settings: capabilities.settings,
      prepare: (voice, signal) => prepareVoice(capabilities, voice, signal),
      cancelLoad: () => {
        getVoiceLoadsMemoized(capabilities).cancel();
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
    () => poolRenderer(capabilities),
    strings,
    site.language,
    site.voices,
  );
  page.showView("video");
  /** The voice of the video that plays, for the bug report: null before its first build. */
  let voiceInUse: Voice | null | undefined = null;
  // The kept settings (#1024), read once before the first build.
  page.send({
    type: "kept",
    settings: readSettings(capabilities.settings, site.language),
  });
  // The player shows the load of a voice that is not aula-voice.
  getVoiceLoadsMemoized(capabilities).show((load) => {
    player.voice(load);
  });
  const narrator = narratorPort(capabilities, (report) => {
    splash.voice(report.kind === "ready" ? "done" : "start", 0, null);
  });
  const built = buildClient(openBuild(capabilities, narrator, voiceChoice(page.ui.state)), current, (stage) => {
    splash.engine(stage === "engine" ? "project" : "done");
  });
  // The build mixes the sound at the rate of the audio context (#1110): it gets the rate when the
  // page makes the context, on its first use.
  capabilities.audio.made((rate) => {
    built.rate(rate);
  });
  // The first video is drawn, or the load failed and the page shows why: the splash ends.
  page.onSettled = () => {
    splash.end();
  };
  page.reads(async (path) => await current()?.bytes(path));
  // The build tag names the voice that speaks the video.
  const watched: BuildLike = {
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
  };
  const player = createPlayer(capabilities, watched, page, strings);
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
        void capabilities.assets.hosted(aulaVoiceOf(site.language));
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
        void getPoolMemoized(capabilities).close();
        showStale(capabilities.document, { reload: capabilities.page.reload }, strings);
        return;
      }
      default: {
        // An error went up: playback, the builds and the frame loop stop, and the error screen takes
        // the place of the page. The first error wins.
        player.pause();
        built.stop();
        void getPoolMemoized(capabilities).close();
        const first = effect.crash;
        reported = showCrash(
          capabilities.document,
          first,
          {
            reload: capabilities.page.reload,
            report: () =>
              bugReport({
                tag,
                commit,
                url: capabilities.document.URL,
                voice: `${voiceInUse ?? "none yet"} (setting: ${voiceChoice(page.ui.state).picked ?? "recommended"})`,
                browser: site.browser,
                crash: first,
                later,
              }),
            copy: capabilities.page.copy,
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
  capabilities.page.onError(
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
  if (site.isolationFailed) {
    send({ type: "crashed", crash: { message: strings.app.isolationError, place: null, stack: [] } });
  }
  /** The slides of the videos (#1262): the build draws a chapter's slides on demand, and the
   * render task paints the current slide live. The slide show follows the URL and the keys. */
  const getSlidesMemoized = () =>
    once(capabilities, "slides", () =>
      videoSlides({
        ask: (name, chapter, key) => built.slides(name, chapter, key),
        paint: (message) => paintSlide(capabilities, message),
        frame: () =>
          new Promise((resolve) => {
            capabilities.page.frame(resolve);
          }),
        side: page.side,
        settled: () => {
          splash.end();
        },
      }),
    );
  page.wire(player, (level) => {
    capabilities.audio.volume(level);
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
    getSlidesMemoized().key(event);
  });
  const tick = (): void => {
    if (state.kind !== "open") return;
    capabilities.page.frame(tick);
    const moment = player.tick();
    if (moment) page.render(moment);
  };
  capabilities.page.frame(tick);
  // The header shows the site's title: the title of the page's HTML until the site bundle gives
  // it, and on a page with no site bundle.
  page.siteTitle(capabilities.document.title);
  /** Lists the videos: from the site bundle, which Node writes, so the list shows at once and no
   * chapter loads. When it has diagnostics, the build worker writes their texts. With no files,
   * the list is empty. A stale bundle (#1314) rejects here and goes up to the page's one handler,
   * which stops the app with the reload screen. */
  async function list(): Promise<void> {
    const bundle = capabilities.files.files();
    const listing = (await bundle?.listing()) ?? { _tag: "Right", right: NO_VIDEOS };
    if (listing._tag === "Left") {
      send({ type: "listed", result: { _tag: "Left", left: await built.shown(listing.left) }, site: null });
      return;
    }
    // The paths come with the list, from the same site bundle: the side column shows a video only
    // after the list.
    if (bundle != null) page.sitePaths(await bundle.paths());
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
  const getStillsMemoized = () =>
    once(capabilities, "stills", () =>
      articleStills({
        ask: (name, chapter) => built.stills(name, chapter),
        // The thumbnail of a video comes from the entry file of the bundle (ADR 16): no chapter loads.
        thumbnail: (name) => built.thumbnail(name),
        paint: (scene, frames) => paintStills(capabilities, scene, frames),
        paintThumbnail: (scene) => paintThumbnail(capabilities, scene),
        url: (blob) => capabilities.page.blobUrl(blob),
        drop: (url) => {
          capabilities.page.dropUrl(url);
        },
      }),
    );
  /** The listeners of the changes of the files: the React part of the page (`changes`). */
  const changes: (() => void)[] = [];
  capabilities.files.files()?.watch(() => {
    send({ type: "module changed" });
    getStillsMemoized().forget();
    getSlidesMemoized().forget();
    for (const changed of changes) changed();
  });
  const shell = page.shell(
    {
      stills: getStillsMemoized,
      slides: getSlidesMemoized,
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
    },
    { tag, commit },
  );
  return {
    shell,
    start: (router) => {
      /** The URL is at `place`: the workspace and the slides follow it. */
      const placed = (place: Place): void => {
        send({ type: "url changed", name: place.video, view: place.view });
        getSlidesMemoized().placed(place);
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
      getSlidesMemoized().moved((video, id) => {
        router.slide(video, id);
      });
      if (!site.isolationFailed) {
        page.listing(true);
        void list();
      }
    },
  };
}
