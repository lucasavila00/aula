// The app of a site: the player and its page, the build of the repository's videos
// on the worker pool, and the narrator of the build (cue tasks on the same pool). `pageApp` takes the bag of the
// page (src/services.ts) and what the page's data says of the site (`Site`).
//
// The list of videos, the chosen video and the video and the view of the URL are one state
// (src/repository-state.ts): each event goes through its function `next`, and `send` here runs the effects
// that it gives. The app starts one time for each load of the page (#1281): a move to another video
// or view changes the URL and the state, and the engine and the narrator stay. `pageApp` reads no
// URL: it gives the React part of the page (src/pages/) its props (`Shell`), and `start` takes the
// router. The code that reads or changes the URL runs in `start`.
//
// The page opens with the first video of the list (or the video of its URL) chosen and
// paused at 0:00, or at the paragraph of the URL (`startOf` of src/route.ts): its build runs, so the
// first-use work (the engine, the narrator) is done
// before the first click. A click on a video goes to the player at once. The page lists the videos one time.
//
// The page's thread keeps only the DOM, the frame clock and the scheduling of the sound (the render
// worker, src/render/, samples and paints the frames): the
// build bundles, asks the narrator for the clock of each cue, draws the chapters on
// it with the engine, asks for the speech of each cue, and gives each drawing and each cue sound
// to the page (src/build/).

import type { Capabilities } from "@beff/diy";
import { once } from "aula-engine";

import { offeredNarrators } from "./host-data.ts";
import { getBuildClientMemoized } from "./build/page-build.ts";
import type { PageIo, Site } from "./capabilities.ts";
import { getClipUrlMemoized } from "./clip-url.ts";
import type { Listing } from "aula-engine";
import type { Crash } from "aula-ui/crash";
import { listedVideos } from "./library.ts";
import { uiStrings, type UiStrings } from "./ui-catalog/index.ts";
import { markup } from "./markup.ts";
import type { LoadReact } from "./shell.ts";
import type { Paragraph } from "aula-engine/contract";
import { bugReport } from "./report.ts";
import type { Place, Router } from "./route.ts";
import { getPoolMemoized, getVoiceLoadsMemoized } from "./pool/page-pool.ts";
import { liveVoices, tellCard } from "./narrator/live.ts";
import { createPlayer } from "./player.ts";
import type { Start } from "./timeline.ts";
import { playerEvents } from "./player-events.ts";
import { getSplashMemoized } from "./splash/splash.ts";
import { getSideMemoized } from "./page-views.ts";
import { getSlidesMemoized } from "./slides.ts";
import { getStillsMemoized } from "./stills.ts";
import { poolRenderer } from "./render/client.ts";
import { readSettings } from "./settings.ts";
import { opensPart, prebuiltVoice, setting, tuning, type UiState, voiceChoice } from "./ui/state.ts";
import { Page } from "./view.ts";
import {
  type RepositoryEffect,
  next,
  pageView,
  start as startRepository,
  type RepositoryState,
  type RepositoryEvent,
} from "./repository-state.ts";

/** The bag of the page. */
type PageCapabilities = Capabilities<PageIo>;

/** The place that the page opens with. */
interface Opening {
  /** The video and the view of the URL. */
  place: Place;
  /** The page plays a video: on a prebuilt page, React then loads after the first picture. Else it shows a list, or another
   * view, which React renders: React loads at once. */
  player: boolean;
  /** The first video plays. */
  plays: boolean;
  /** Where the first video starts. Null: at 0:00. */
  first: Start | null | undefined;
}

/** The app of a page: its start on the URL. */
export interface App {
  /** Opens the video and the view of the URL, and follows the changes of the URL. */
  start(opening: Opening): void;
}

/** The list of a page with no files. */
const NO_VIDEOS: Listing = { root: "playlist", title: "", description: null, playlists: [] };

/** Makes the app in `capabilities.document`, for `site`, with the React part of `loadReact`. At its start, the page opens
 * the video and the view of its URL, a click on a video puts the URL of its player in the history,
 * and a link, back and forward choose the video of the URL (the first video for the list) and show
 * its view. */
export function pageApp(capabilities: PageCapabilities, site: Site, loadReact: LoadReact): App {
  const strings: UiStrings = uiStrings(site.language);
  /** The voices that the browser speaks: none on a prebuilt page. */
  const voices = site.narration.mode === "dynamic" ? site.narration.voices : [];
  const splash = getSplashMemoized(capabilities);
  // The loading screen stays: the app's markup goes beside it.
  capabilities.document.body.insertAdjacentHTML("afterbegin", markup(strings));
  // Vite's `appBuild` inlines the version tag and the commit. The bug report names them.
  const tagEnv = import.meta.env.AULA_BUILD_TAG;
  const commitEnv = import.meta.env.AULA_COMMIT_SHA;
  const tag = typeof tagEnv === "string" ? tagEnv : "";
  const commit = typeof commitEnv === "string" ? commitEnv : "";
  splash.start();
  /** The list of videos and the chosen video: `send` changes it. `start` gives it the place of
   * the URL, and says if the first video plays (`firstPlays`) and where it starts (`firstAt`). */
  let state: RepositoryState = startRepository(null, "video");
  let firstPlays = false;
  let firstAt: Start | null | undefined = null;
  const current = () => (state.kind === "open" ? capabilities.files.files() : null);
  // The UI (src/ui/) does the effects of the voice setting through the app: the downloads of a
  // pick, the player's wait for the new voice, and the build with the new setting.
  const page = new Page(
    capabilities.document,
    {
      settings: capabilities.settings,
      prepare: async (voice, signal) => (await liveVoices(capabilities)).prepareVoice(capabilities, voice, signal),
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
    voices,
    null,
    capabilities.page.player,
    capabilities.page.mode,
  );
  page.showView("video");
  // The kept settings (#1024), read once before the first build.
  page.send({
    type: "kept",
    settings: readSettings(capabilities.settings, voices),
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
  // The first video is drawn, or the load failed and the page shows why: the loading screen ends, and React loads.
  page.onSettled = () => {
    splash.end();
    void react();
  };
  // Or the viewer opened a menu or a dialog before it.
  page.ui.store.subscribe((shownUi: UiState) => {
    if (opensPart(shownUi)) void react();
  });
  // A clip of the chosen video is a file of its bundle.
  page.clipUrls((clip) =>
    getClipUrlMemoized(capabilities, clip, async (path) => {
      const files = current();
      const chosen = state.kind === "open" && state.chosen.kind === "chosen" ? state.chosen.name : null;
      return files == null || chosen == null ? { _tag: "Right", right: null } : await files.media(chosen, path);
    }),
  );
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
  /** The code of the error screen: it comes with React, so an error that comes later needs no download. */
  const errorScreen = () => once(capabilities, "error-screen", () => import("./crash.ts"));
  /** Puts the error screen of `first` in place of the page. */
  const showError = async (first: Crash): Promise<void> => {
    const { showCrash } = await errorScreen();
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
  };
  /** Runs `effect` of an event of the state of the repository. */
  const run = (effect: RepositoryEffect): void => {
    switch (effect.kind) {
      case "show":
        show(effect.listing);
        return;
      case "choose":
        // A page whose browser speaks reads aula-voice's weight file now. A failed download goes up to
        // the page's handler. A prebuilt page downloads no voice.
        if (site.narration.mode === "prebuilt") {
          const offered = offeredNarrators(site.narration.prebuilt, effect.name);
          const { narrator } = readSettings(capabilities.settings, offered.prebuilt);
          page.send({ type: "offer narrators", ...offered, narrator });
          built.voices(voiceChoice(page.ui.state), player.place());
        } else void capabilities.assets.hosted(site.narration.weights);
        page.pick(effect.name);
        player.choose(effect.name, effect.play || firstPlays, firstAt);
        firstPlays = false;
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
        splash.fail();
        void showError(effect.crash);
      }
    }
  };
  /** Gives `event` to the state of the repository, and runs its effects. */
  const send = (event: RepositoryEvent): void => {
    const step = next(state, event, (view) => strings.views[view]);
    state = step.state;
    for (const effect of step.effects) run(effect);
  };
  /** The video of the URL: null on a page of the list. */
  const openVideo = (): string | null | undefined =>
    state.kind === "open" && state.chosen.kind === "chosen" && pageView(state) !== "list" ? state.chosen.name : null;
  const events = playerEvents(
    capabilities.page.events,
    () => openVideo() != null && (firstPlays || player.plays()),
    (crash) => {
      send({ type: "crashed", crash });
    },
  );
  // The one handler of the page: an error that went up stops the app.
  capabilities.page.onError((crash) => {
    events.crashed(crash);
  });
  /** The code of a chapter or a clip that does not load is an error in the player, as each error of a
   * video, and the browser does not say why the import of a module fails. A new version of a video
   * has a manifest with another name: when the manifest is not on the server, its files are not. */
  const checkVideo = async (): Promise<void> => {
    const video = openVideo();
    const files = current();
    if (capabilities.page.events == null || video == null || files == null) return;
    const manifest = await files.manifestUrl(video);
    if (!(await capabilities.page.onServer(manifest))) events.missing(manifest);
  };
  page.onFail = () => {
    void checkVideo();
  };
  // A page that is not cross-origin isolated after its one isolation reload (#1315): the same
  // error screen as each other crash, before the list comes or a video plays. There is no
  // fallback voice.
  if (site.isolationFailed) {
    send({ type: "crashed", crash: { message: strings.app.isolationError, place: null, stack: [] } });
  }
  const { webApp, card } = capabilities.page;
  const around = webApp ?? card;
  if (around != null) {
    const takesComment = (): void =>
      page.takesComment(() => {
        void comment(around.commented);
      });
    if (webApp == null) takesComment();
    else webApp.onTakesComment(takesComment);
    /** The voice of the last message. */
    let told: string | null | undefined;
    page.ui.store.subscribe((shown: UiState) => {
      const narrator = prebuiltVoice(shown);
      // The host did not give the voices of the video yet.
      if (narrator == null || narrator === told) return;
      told = narrator;
      around.narrated(narrator);
    });
  }
  /** The comment button: the player pauses and leaves full screen, then the web app or the card gets the place. */
  const comment = async (commented: (at: Paragraph) => void): Promise<void> => {
    const at = player.paragraph();
    player.pause();
    if (capabilities.document.fullscreenElement != null) await capabilities.document.exitFullscreen();
    if (at != null) commented(at);
  };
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
  /** Lists the videos, from the site list: so the list shows at once and no chapter loads. With no
   * files, the list is empty. A list that does not decode (#1314) goes up to the page's one
   * handler. */
  async function list(): Promise<void> {
    const bundle = capabilities.files.files();
    const listing = (await bundle?.listing()) ?? NO_VIDEOS;
    // The catalog of the voices comes with the list, from the same site list: the settings name
    // the voices from it.
    if (bundle != null) page.catalog(await bundle.catalog());
    // The kept pauses and mix (#1115), from the catalog, before the first video. A prebuilt page has neither.
    if ((await bundle?.prebuilt()) == null) built.tune(tuning(page.ui.state), player.place());
    send({ type: "listed", listing, site: listing.title });
    // Only the video that the page opens with starts there: each other one starts at 0:00.
    firstAt = null;
  }
  /** Shows the list that came. */
  function show(listing: Listing): void {
    const count = listedVideos(listing).length;
    if (site.narration.mode === "dynamic")
      void tellCard(capabilities, (rows) => {
        rows.videos(count);
      });
    if (count === 0) splash.end();
    page.videos(listing);
  }
  /** The URL is at `place`: the state of the repository and the slides follow it. */
  const placed = (place: Place): void => {
    send({ type: "url changed", name: place.video, view: place.view });
    getSlidesMemoized(capabilities).placed(place);
  };
  /** The place that the page shows. */
  let shown: Place = { video: null, view: "video" };
  /** The page follows the URL of `router`. */
  const follow = (router: Router): void => {
    const before = shown;
    shown = router.current();
    if (shown.video === before.video && shown.view === before.view) return;
    placed(shown);
    events.opened();
  };
  /** The React part of the page, loaded one time. */
  const react = () =>
    once(capabilities, "react", async () => {
      void errorScreen();
      const part = await loadReact(shell);
      page.mounted(part);
      follow(part.router);
      part.router.changed(() => {
        follow(part.router);
      });
      return part;
    });
  /** Puts the URL of the player of the video `name` in the history. */
  const push = async (name: string): Promise<void> => {
    (await react()).router.push(name);
  };
  const shell = page.shell({
    stills: () => getStillsMemoized(capabilities),
    slides: () => getSlidesMemoized(capabilities),
    splash: {
      settled: () => {
        splash.end();
      },
    },
  });
  return {
    start: ({ place, player: plain, plays, first }) => {
      firstPlays = plays;
      firstAt = first;
      shown = place;
      placed(shown);
      // The first picture of a page whose browser speaks waits for the engine: React shows the rest of the page before it.
      if (!plain || site.narration.mode === "dynamic") void react();
      webApp?.onGo((at) => {
        player.go(at);
        // The article and the slides hide the player.
        if (shown.video != null && shown.view !== "video") void push(shown.video);
      });
      // A click on a video chooses it and puts the URL of its player in the history.
      page.onViewerChoice = (name) => {
        send({ type: "chose", name });
        void push(name);
      };
      if (!site.isolationFailed) {
        page.listing(true);
        void list();
      }
    },
  };
}
