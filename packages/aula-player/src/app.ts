// The app, the same in `aula dev` and on a site: the player and its page, the build of the workspace's videos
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

import { offeredNarrators } from "./host-data.ts";
import { getBuildClientMemoized } from "./build/page-build.ts";
import type { PageIo, Site } from "./capabilities.ts";
import { showCrash } from "./crash.ts";
import type { Listing } from "aula-engine";
import type { Crash } from "aula-ui/crash";
import { listedVideos } from "./library.ts";
import { uiStrings, type UiStrings } from "./ui-catalog/index.ts";
import { markup } from "./markup.ts";
import type { Shell } from "./shell.ts";
import { bugReport } from "./report.ts";
import type { Place, Router } from "./route.ts";
import { getPoolMemoized, getVoiceLoadsMemoized } from "./pool/page-pool.ts";
import { prepareVoice } from "./narrator/page-narrator.ts";
import { createPlayer } from "./player.ts";
import { getSplashMemoized } from "./splash/splash.ts";
import { getSideMemoized } from "./page-views.ts";
import type { Moment } from "./site-version.ts";
import { getSlidesMemoized } from "./slides.ts";
import { getStillsMemoized } from "./stills.ts";
import { poolRenderer } from "./render/client.ts";
import { readSettings } from "./settings.ts";
import { setting, tuning, voiceChoice } from "./ui/state.ts";
import { Page } from "./view.ts";
import {
  type WorkspaceEffect,
  type List,
  next,
  pageView,
  start as startWorkspace,
  type Workspace,
  type WorkspaceEvent,
} from "./workspace.ts";

/** The bag of the page. */
type PageCapabilities = Capabilities<PageIo>;

/** The app of a page: the props of its React part, and its start on the URL. */
export interface App {
  shell: Shell;
  /** Opens the video and the view of the URL of `router`, and follows its changes. The first video
   * starts at `startAt`. */
  start(router: Router, startAt?: Moment | null | undefined): void;
}

/** The list of a page with no files. */
const NO_VIDEOS: Listing = { root: "series", title: "", description: null, series: [] };

/** Makes the app in `capabilities.document`, for `site`. At its start, the page opens
 * the video and the view of its URL, a click on a video puts the URL of its player in the history,
 * and a link, back and forward choose the video of the URL (the first video for the list) and show
 * its view. */
export function pageApp(capabilities: PageCapabilities, site: Site): App {
  const strings: UiStrings = uiStrings(site.language);
  const splash = getSplashMemoized(capabilities);
  // The splash stays: the app's markup goes beside it.
  capabilities.document.body.insertAdjacentHTML("afterbegin", markup(strings));
  // Vite's `appBuild` inlines the version tag and an optional commit SHA (the Pages and the npm
  // workflows set `AULA_COMMIT_SHA`; a local build leaves it empty). The bug report names them.
  const tagEnv = import.meta.env.AULA_BUILD_TAG;
  const commitEnv = import.meta.env.AULA_COMMIT_SHA;
  const tag = typeof tagEnv === "string" ? tagEnv : "";
  const commit = typeof commitEnv === "string" ? commitEnv : "";
  splash.start();
  /** The list of videos and the chosen video: `send` changes it. `start` gives it the place of
   * the URL. */
  let state: Workspace = startWorkspace(null, "video");
  let startAt: Moment | null | undefined = null;
  let startedAt = false;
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
        playAt(speed);
      },
      useTuning: (value) => {
        built.tune(value, player.place());
      },
    },
    getSideMemoized(capabilities),
    () => poolRenderer(capabilities),
    strings,
    site.language,
    site.voices,
    null,
    capabilities.page.player,
  );
  page.showView("video");
  // The kept settings (#1024), read once before the first build.
  page.send({
    type: "kept",
    settings: readSettings(capabilities.settings, site.voices),
  });
  // The player shows the load of a voice that is not aula-voice.
  getVoiceLoadsMemoized(capabilities).show((load) => {
    player.voice(load);
  });
  // The build starts now, with the kept setting of the voice.
  const built = getBuildClientMemoized(capabilities);
  // The build mixes the sound at the rate of the audio context (#1110): it gets the rate when the
  // page makes the context, on its first use.
  capabilities.audio.made((rate) => {
    built.rate(rate);
  });
  // The first video is drawn, or the load failed and the page shows why: the splash ends.
  page.onSettled = () => {
    splash.end();
  };
  // A clip of the chosen video is a file of its bundle.
  page.reads(async (path) => {
    const files = current();
    const chosen = state.kind === "open" && state.chosen.kind === "chosen" ? state.chosen.name : null;
    return files == null || chosen == null ? { _tag: "Right", right: null } : await files.media(chosen, path);
  });
  const player = createPlayer(capabilities, page, strings);
  /** The player and the build play at `speed` (#1151): the player waits at its place until the
   * build's sound is at it. */
  const playAt = (speed: number): void => {
    player.speed(speed);
    built.speed(speed);
  };
  // The kept speed, before the first video.
  playAt(setting(page.ui.state, "speed"));
  /** The errors after the first one, for the bug report; and the function that writes the report
   * of the error screen again. */
  const later: Crash[] = [];
  let reported: (() => void) | null | undefined = null;
  /** Runs `effect` of an event of the workspace. */
  const run = (effect: WorkspaceEffect): void => {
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
        // The player full reads aula-voice's weight file now, but not on a page whose host
        // narrated (aula-cloud: the cues of its build speak): a voice reads it when it needs it. A
        // failed download goes up to the page's handler. The player lite downloads no voice.
        if (site.narration.mode === "withPrebuilt") {
          const offered = offeredNarrators(site.narration.host, effect.name, site.voices);
          const { narrator } = readSettings(capabilities.settings, offered.voices);
          page.send({ type: "offer narrators", ...offered, narrator });
          built.voices(voiceChoice(page.ui.state), player.place());
        } else if (capabilities.page.player === "full") void capabilities.assets.hosted(site.weights);
        page.pick(effect.name);
        player.choose(effect.name, effect.play);
        if (startAt != null && !startedAt) {
          startedAt = true;
          player.seek(startAt.seconds);
          if (startAt.plays) player.play();
        }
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
                voice: `${page.voiceInUse.state ?? "none yet"} (setting: ${voiceChoice(page.ui.state).picked ?? "initial"})`,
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
  /** Where the video of the URL is, for the page that loads again: null on a page of the list, and
   * for a video that is at its start. */
  const videoMoment = (): Moment | null | undefined => {
    if (state.kind !== "open" || state.chosen.kind === "none" || pageView(state) === "list") return null;
    if (startAt != null && !startedAt) return startAt;
    const now = { seconds: player.position(), plays: player.plays() };
    return now.plays || now.seconds > 0 ? now : null;
  };
  /** True while the page asks the server for its version (ADR 43). */
  let asking = false;
  /** The errors that came during that question: they show when the page does not load again. */
  let held: Crash[] = [];
  /** Asks the server for the version of the site, and loads the page in full when it is new. */
  const checkVersion = async (): Promise<void> => {
    if (asking) return;
    asking = true;
    const again = await capabilities.page.loadNewVersion(videoMoment);
    asking = false;
    const crashes = held;
    held = [];
    if (!again) for (const crash of crashes) send({ type: "crashed", crash });
  };
  // The one handler of the page: an error that went up stops the app. A file that is missing first
  // asks for the version: the files of a new version have other names.
  capabilities.page.onError((crash) => {
    if (state.kind === "open" && (asking || crash.fileMissing === true)) {
      held.push(crash);
      void checkVersion();
    } else send({ type: "crashed", crash });
  });
  // The code of a chapter or a clip that is missing is an error in the player, as each error of a
  // video.
  page.onFail = () => {
    void checkVersion();
  };
  // A page that is not cross-origin isolated after its one isolation reload (#1315): the same
  // error screen as each other crash, before the list comes or a video plays. There is no
  // fallback voice.
  if (site.isolationFailed) {
    send({ type: "crashed", crash: { message: strings.app.isolationError, place: null, stack: [] } });
  }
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
    getSlidesMemoized(capabilities).key(event);
  });
  const tick = (): void => {
    if (state.kind !== "open") return;
    capabilities.page.frame(tick);
    const moment = player.tick();
    if (moment) page.render(moment);
  };
  capabilities.page.frame(tick);
  // The header shows the site's title: the title of the page's HTML until the site list gives
  // it, and on a page with no site list.
  page.siteTitle(capabilities.document.title);
  /** Lists the videos: from the site list, which Node writes, so the list shows at once and no
   * chapter loads. When it has diagnostics, the build worker writes their texts. With no files,
   * the list is empty. A list that does not decode (#1314) goes up to the page's one handler. */
  async function list(): Promise<void> {
    const bundle = capabilities.files.files();
    const listing = (await bundle?.listing()) ?? { _tag: "Right", right: NO_VIDEOS };
    if (listing._tag === "Left") {
      send({ type: "listed", result: { _tag: "Left", left: await built.shown(listing.left) }, site: null });
      return;
    }
    // The catalog of the voices comes with the list, from the same site list: the settings name
    // the voices from it.
    if (bundle != null) page.catalog(await bundle.catalog());
    // The kept pauses and mix (#1115), from the catalog, before the first video.
    built.tune(tuning(page.ui.state), player.place());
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
  /** The listeners of the changes of the files: the React part of the page (`changes`). */
  const changes: (() => void)[] = [];
  capabilities.files.files()?.watch(() => {
    send({ type: "module changed" });
    getStillsMemoized(capabilities).forget();
    getSlidesMemoized(capabilities).forget();
    for (const changed of changes) changed();
  });
  const shell = page.shell({
    stills: () => getStillsMemoized(capabilities),
    slides: () => getSlidesMemoized(capabilities),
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
  });
  return {
    shell,
    start: (router, at) => {
      startAt = at == null ? null : at;
      startedAt = false;
      /** The URL is at `place`: the workspace and the slides follow it. */
      const placed = (place: Place): void => {
        send({ type: "url changed", name: place.video, view: place.view });
        getSlidesMemoized(capabilities).placed(place);
      };
      let shown = router.current();
      placed(shown);
      router.changed(() => {
        const before = shown;
        shown = router.current();
        placed(shown);
        // Another page: it shows now, and loads in full when the server has a new version.
        if (shown.video !== before.video || shown.view !== before.view) void checkVersion();
      });
      // A click on a video chooses it and puts the URL of its player in the history.
      page.onViewerChoice = (name) => {
        send({ type: "chose", name });
        router.push(name);
      };
      // The fragment of the URL follows the slide show.
      getSlidesMemoized(capabilities).moved((video, id) => {
        router.slide(video, id);
      });
      if (!site.isolationFailed) {
        page.listing(true);
        void list();
      }
    },
  };
}
