// The app of a site: the player and its page. `pageApp` takes the bag of the
// page (src/services.ts) and the start of the page (page-start.ts).
//
// The list of videos, the chosen video and the video and the view of the URL are one state
// (src/project-state.ts): each event goes through its function `next`, and `send` here runs the effects
// that it gives. The app starts one time for each load of the page (#1281): a move to another video
// or view changes the URL and the state, and the workers stay. `pageApp` reads no
// URL: it gives the React part of the page (src/pages/) its props (`Shell`), and `start` takes the
// router. The code that reads or changes the URL runs in `start`.
//
// The page opens with the first video of the list (or the video of its URL) chosen and
// paused at 0:00, or at the paragraph of the URL (`startOf` of src/route.ts): its files load and its sound is made,
// before the first click. A click on a video goes to the player at once. The page lists the videos one time.
//
// The page's thread keeps only the DOM, the frame clock and the scheduling of the sound. The paint worker (src/workers/)
// loads the files of the videos, makes the sound (src/saved/) and paints the frames (src/render/). On a page whose browser
// speaks, the voice worker speaks (src/voice.ts).

import type { Capabilities } from "@beff/diy";
import { fault, once } from "aula-engine";
import type { HttpCapability } from "aula-engine/capability";

import { settled, type Either } from "aula-contract/either";
import { type PageStart, type PageVideo, videoOf } from "./page-start.ts";
import { BUILD_FACTS } from "./build-facts.ts";
import type { PageIo } from "./capabilities.ts";
import { getClipUrlMemoized } from "./clip-url.ts";
import type { Listing } from "aula-engine";
import type { Crash } from "aula-ui/crash";
import { listedVideos } from "./library.ts";
import { uiStrings, type UiStrings } from "./ui-catalog/index.ts";
import { markup } from "./markup.ts";
import type { LoadReact } from "./shell.ts";
import type { ListedVideo, Paragraph, ShownView, Writing } from "aula-contract";
import { playerBugReport } from "./report.ts";
import type { Place, Router } from "./route.ts";
import { createPlayer } from "./player.ts";
import { playerEvents } from "./player-events.ts";
import { getSplashMemoized } from "./splash/splash.ts";
import { getSideMemoized } from "./page-views.ts";
import { getSlidesMemoized } from "./slides.ts";
import { getStillsMemoized } from "./stills.ts";
import { pageRenderer } from "./render/client.ts";
import { getVideosMemoized } from "./saved/page-videos.ts";
import { getVoiceStartedMemoized } from "./voice.ts";
import { videoPlaylist } from "./video-playlist.ts";
import { stopWorkers } from "./workers/page-workers.ts";
import { readSettings } from "./settings.ts";
import { opensPart, setting, showsMarkdown, shownVoice, type UiState, voiceFacts } from "./ui/state.ts";
import { Page } from "./view.ts";
import {
  type ProjectEffect,
  next,
  pageView,
  startProject,
  type ProjectState,
  type ProjectEvent,
} from "./project-state.ts";

/** The bag of the page. */
type PageCapabilities = Capabilities<Exclude<PageIo, HttpCapability>>;

/** The place that the page opens with. */
interface Opening {
  /** The video and the view of the URL. */
  place: Place;
  /** The page plays a video: React then loads after the first picture. Else it shows a list, or another
   * view, which React renders: React loads at once. */
  player: boolean;
  /** The first video plays. */
  plays: boolean;
  /** Where the first video starts. Null: at 0:00. */
  first: Paragraph | null | undefined;
}

/** The app of a page: its start on the URL. */
export interface App {
  /** Opens the video and the view of the URL, and follows the changes of the URL. */
  start(opening: Opening): void;
  /** Moves the video to the start of `at`. Before the list of the videos comes, the first video starts there. */
  readonly go: (at: Paragraph) => void;
}

/** The list of a page with no files. */
const NO_VIDEOS: Listing = { title: "", description: null, playlists: [], pages: false };

/** Makes the app in `capabilities.document`, for the page with the start `site`, with the React part of `loadReact`. At its start, the page opens
 * the video and the view of its URL, a click on a video puts the URL of its player in the history,
 * and a link, back and forward choose the video of the URL (the first video for the list) and show
 * its view. */
export function pageApp(capabilities: PageCapabilities, site: PageStart, loadReact: LoadReact): App {
  const strings: UiStrings = uiStrings(site.language);
  const splash = getSplashMemoized(capabilities);
  const { fullVideo } = capabilities.page;
  // The app's markup goes beside the loading screen, which covers it until the page shows its content.
  capabilities.document.body.insertAdjacentHTML("afterbegin", markup(strings, fullVideo));
  if (typeof fullVideo === "function")
    capabilities.document.querySelector(".aula-link")?.addEventListener("click", fullVideo);
  splash.start();
  /** The list of videos and the chosen video: `send` changes it. `start` gives it the place of
   * the URL, and says if the first video plays (`firstPlays`) and where it starts (`firstAt`). */
  let state: ProjectState = startProject(null, "video");
  let firstPlays = false;
  let firstAt: Paragraph | null | undefined = null;
  let listed = false;
  // The UI (src/ui/) does the effects of the settings through the app: for a pick of a voice, the player's
  // wait for the new voice, and the video with it.
  const page = new Page(
    capabilities.document,
    {
      settings: capabilities.settings,
      expect: (voice) => {
        player.expect(voice);
      },
      useVoice: (voice) => {
        videos.voice(voice, player.place());
      },
      useSpeed: (speed) => {
        playAt(speed);
      },
      useMix: (mix) => {
        videos.mix(mix);
      },
    },
    getSideMemoized(capabilities),
    () => pageRenderer(capabilities),
    strings,
    site.language,
    capabilities.page.player,
    capabilities.page.mode,
    site.live != null,
  );
  page.showView("video");
  // The kept settings (#1024), read once before the first video.
  page.send({
    type: "kept",
    settings: readSettings(capabilities.settings, []),
  });
  const videos = getVideosMemoized(capabilities);
  // The sound is at the rate of the audio context (#1110): the videos get the rate when the
  // page makes the context, on its first use.
  capabilities.audio.made((rate) => {
    videos.rate(rate);
  });
  // The first picture shows, or an error: the loading screen ends, and React loads. The loading screen leaves the
  // document when React has rendered.
  page.onSettled = () => {
    splash.end();
    void react();
  };
  // Or the viewer opened a menu or a dialog before it.
  page.ui.store.subscribe((shownUi: UiState) => {
    if (opensPart(shownUi)) void react();
  });
  page.clipUrls((clip) =>
    getClipUrlMemoized(capabilities, clip, (name) => {
      const files = capabilities.files.files() ?? fault("the page has no files", "report it");
      const video = chosenVideo() ?? fault("a clip has no video", "report it");
      return files.clip(`${videoOf(site, video).files}${name}`);
    }),
  );
  const player = createPlayer(capabilities, page);
  /** The video plays at `speed` (#1151): the player waits at its place until the sound is at it. */
  const playAt = (speed: number): void => {
    player.speed(speed);
    videos.speed(speed);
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
          playerBugReport({
            build: BUILD_FACTS,
            url: capabilities.document.URL,
            voice: voiceFacts(page.ui.state),
            browser: capabilities.page.userAgent,
            crash: first,
            later,
          }),
        copy: capabilities.page.copy,
      },
      strings,
    );
  };
  /** Runs `effect` of an event of the state of the project. */
  const run = (effect: ProjectEffect): void => {
    switch (effect.kind) {
      case "show":
        show(effect.listing);
        return;
      case "choose":
        {
          const { narrator: initial, voices } = videoOf(site, effect.name).player;
          const ids = voices.map(({ id }) => id);
          const { narrator } = readSettings(capabilities.settings, ids);
          page.send({ type: "offer narrators", offered: { initial, voices }, narrator });
        }
        videos.voice(setting(page.ui.state, "narrator"), player.place());
        if (site.live != null) void getVoiceStartedMemoized(capabilities, site.live);
        page.pick(effect.name);
        if (state.kind === "open" && state.list.kind === "listed" && site.root != null)
          page.playlist(videoPlaylist(state.list.listing, site.root, effect.name));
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
        // An error went up: playback, the workers and the frame loop stop, and the error screen takes
        // the place of the page. The first error wins.
        player.pause();
        page.ended(false);
        videos.stop();
        stopWorkers(capabilities);
        splash.fail();
        void showError(effect.crash);
      }
    }
  };
  /** Gives `event` to the state of the project, and runs its effects. */
  const send = (event: ProjectEvent): void => {
    const step = next(state, event, (view) => strings.views[view]);
    state = step.state;
    for (const effect of step.effects) run(effect);
  };
  /** The chosen video. */
  const chosenVideo = (): string | null | undefined =>
    state.kind === "open" && state.chosen.kind === "chosen" ? state.chosen.name : null;
  /** The video of the URL: null on a page of the list. */
  const openVideo = (): string | null | undefined =>
    state.kind === "open" && pageView(state) !== "list" ? chosenVideo() : null;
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
  /** A clip that does not load is an error in the player, and the browser does not say why. The file of the times of the
   * video names each of its files: when it is not on the server, they are not. */
  const checkVideo = async (): Promise<void> => {
    const name = openVideo();
    if (capabilities.page.events == null || name == null) return;
    const { files, player: video } = videoOf(site, name);
    const { times, narrator } = video;
    const url = `${files}${times[narrator] ?? fault(`no times of ${name} by ${narrator}`, "build the site again")}`;
    if (!(await capabilities.page.onServer(url))) events.missing(url);
  };
  page.onFail = () => {
    void checkVideo();
  };
  const { webApp, card } = capabilities.page;
  /** The loads of `load` that run or gave their video, by the id of the video. */
  const loads = new Map<string, Promise<Either<unknown, PageVideo>>>();
  /** Gets what plays the video `one`: only the page of a host starts with one video. A load that fails is a `Left`, and never
   * an error of the page: the viewer watches another video. The caller that opens `one` throws it. A later call loads it
   * again. */
  const load = ({ localId, frame }: ListedVideo): Promise<Either<unknown, PageVideo>> => {
    const start = async (): Promise<Either<unknown, PageVideo>> => {
      const had = site.videos.get(localId);
      if (had != null) return { _tag: "Right", right: had };
      const files = capabilities.files.files() ?? fault("the page has no files", "report it");
      const got = await settled(files.video(frame));
      if (got._tag === "Left") {
        loads.delete(localId);
        return got;
      }
      site.videos.set(localId, got.right);
      videos.add(got.right);
      await list();
      return got;
    };
    const running = loads.get(localId) ?? start();
    loads.set(localId, running);
    return running;
  };
  webApp?.onPlaylist((playlist) => {
    page.playlist(playlist);
  });
  const around = webApp ?? card;
  if (around != null) {
    const takes = (what: Writing): void =>
      page.takes(what, () => {
        void write(around.pressed);
      });
    if (webApp != null) webApp.onTakes(takes);
    else if (card != null) takes(card.takes);
    /** The voice of the last message. */
    let told: string | null | undefined;
    page.ui.store.subscribe((shown: UiState) => {
      const narrator = shownVoice(shown);
      // The host did not give the voices of the video yet.
      if (narrator == null || narrator === told) return;
      told = narrator;
      around.narrated(narrator);
    });
  }
  /** The place that the page shows. */
  let shown: Place = { video: null, view: "video" };
  /** The view of the last message. */
  let toldView: ShownView | null | undefined;
  /** Tells the web app the view, when it is a new one. The Markdown is a state of the article, with no URL of its own. */
  const tellView = (): void => {
    const { video, view } = shown;
    if (webApp == null || video == null) return;
    const now = view === "article" && showsMarkdown(page.ui.store.state, video) ? "markdown" : view;
    if (now === toldView) return;
    toldView = now;
    webApp.viewed(now);
  };
  page.ui.store.subscribe(tellView);
  /** The write button: the player pauses and leaves full screen, then the web app or the card gets the place. */
  const write = async (pressed: (at: Paragraph) => void): Promise<void> => {
    const at = player.paragraph();
    player.pause();
    if (capabilities.document.fullscreenElement != null) await capabilities.document.exitFullscreen();
    if (at != null) pressed(at);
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
  // Left, Right, Home and End walk the slides while they show (slides.ts).
  capabilities.document.addEventListener("keydown", (event) => {
    getSlidesMemoized(capabilities).key(event);
  });
  const tick = (time: number): void => {
    if (state.kind !== "open") return;
    capabilities.page.frame(tick);
    const moment = player.tick(time, page.ahead(time));
    if (moment) page.render(moment);
  };
  capabilities.page.frame(tick);
  /** Lists the videos: so the list shows at once. With no
   * files, the list is empty. A list that does not decode (#1314) goes up to the page's one
   * handler. */
  async function list(): Promise<void> {
    const bundle = capabilities.files.files();
    const listing = (await bundle?.listing()) ?? NO_VIDEOS;
    // The mix of the music (#1115), when the browser makes the sound.
    if (bundle?.stems != null) videos.mix(setting(page.ui.state, "mix"));
    send({ type: "listed", listing, site: listing.title });
    // Only the video that the page opens with starts there: each other one starts at 0:00.
    firstAt = null;
    listed = true;
  }
  /** Shows the list that came. */
  function show(listing: Listing): void {
    if (listedVideos(listing).length === 0) splash.end();
    page.videos(listing);
  }
  /** The URL is at `place`: the state of the project, the slides and the web app follow it. */
  const placed = (place: Place): void => {
    send({ type: "url changed", name: place.video, view: place.view });
    getSlidesMemoized(capabilities).placed(place);
    tellView();
  };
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
      splash.mounted();
      follow(part.router);
      part.router.changed(() => {
        follow(part.router);
      });
      return part;
    });
  /** Puts the URL of the player of the video `name` in the history. */
  const push = async (name: string, frame?: string | null | undefined): Promise<void> => {
    (await react()).router.push(name, frame);
  };
  /** The video of the last click. */
  let clicked: string | null | undefined = null;
  /** The one way to open a video: a click, or the end of the countdown. The video `name` plays, and the URL of its player
   * goes into the history. */
  const choose = async (name: string): Promise<void> => {
    clicked = name;
    const one = page.listed(name);
    const missing = one != null && !site.videos.has(name) ? one : null;
    page.opening(missing?.localId);
    if (missing != null) {
      player.pause();
      const got = await load(missing);
      if (clicked !== name) return;
      if (got._tag === "Left") throw got.left;
    }
    const again = chosenVideo() === name;
    send({ type: "chose", name });
    void push(name, webApp == null ? null : one?.frame);
    if (webApp == null || again) return;
    // What the web app said is of the video before. It says it again for this one.
    page.unknown(name);
    webApp.opened(name);
  };
  const shell = page.shell({
    stills: () => getStillsMemoized(capabilities),
    slides: () => getSlidesMemoized(capabilities),
    picture: async (ofList, width) => {
      const got = await load(ofList);
      return got._tag === "Left" ? null : videos.picture(got.right.files, got.right.player.thumbnail, width);
    },
    splash: {
      settled: () => {
        splash.end();
      },
    },
    build: BUILD_FACTS,
  });
  const go = (at: Paragraph): void => {
    if (!listed) firstAt = at;
    player.go(at);
  };
  return {
    go,
    start: ({ place, player: plain, plays, first }) => {
      firstPlays = plays;
      firstAt = first;
      shown = place;
      placed(shown);
      if (!plain) void react();
      webApp?.onGo((at) => {
        go(at);
        // The article and the slides hide the player.
        if (shown.video != null && shown.view !== "video") void push(shown.video);
      });
      page.onViewerChoice = (name) => {
        void choose(name);
      };
      void list();
    },
  };
}
