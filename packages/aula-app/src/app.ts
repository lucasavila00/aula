// The app, the same in `aula web` and on a site: the player and its page, the build of the workspace's videos
// on the worker pool, and the narrator of the build (cue tasks on the same pool). `runApp` takes the browser's services
// (src/services.ts) and the entry's files module.
//
// The list of videos and the chosen video are one state (src/workspace.ts): each event goes
// through its function `next`, and the effects here follow the change of state.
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

import { type Voice, VOICE_INFO } from "@beff/aula-core";
import { VOICES } from "@beff/aula-narration";
import { type BuildCapability, effectiveVoice, pageTitle, type VoiceChoice } from "@beff/aula-project";
import { attempt } from "@beff/aula-project/pool";
import { type BuildPort, buildClient } from "./build/client.ts";
import { fillBuildTag } from "./build-tag.ts";
import type { AudioCapability, FilesModule } from "./capabilities.ts";
import { type Crash, showCrash } from "./crash.ts";
import { MARKUP } from "./markup.ts";
import { bugReport } from "./report.ts";
import type { Router } from "./route.ts";
import type { NarratorProgress } from "./narrator/protocol.ts";
import type { VoiceLoad } from "./narrator/voice-load.ts";
import { createPlayer } from "./player.ts";
import { Splash } from "./splash/splash.ts";
import type { RenderLike } from "./render/client.ts";
import { asNarrator, narratorSetting, readSetting, SETTINGS, type SettingStore, writeSetting } from "./settings.ts";
import { Page } from "./view.ts";
import type { WakeCapability, WakeLike } from "./wake.ts";
import { type List, next, start, type Chosen, type Workspace, type WorkspaceEvent } from "./workspace.ts";

/** The browser's services (src/services.ts). */
export interface Services {
  document: Document;
  /** Whether the page is cross-origin isolated (src/isolation/), read one time at the start: the
   * one signal that says if a narrator can use WebAssembly threads (#934). */
  isolated: boolean;
  /** The voices that this page can run (#934): each voice of the table on an isolated page, else
   * only aula-voice. */
  voices: readonly Voice[];
  /** The store of the player's settings (src/settings.ts, #1024): the page's `localStorage`. */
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
    loading: (load: VoiceLoad | null) => void,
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
   * `unhandledrejection` events): its message and its place. */
  onError(crash: (crash: Crash) => void): void;
  /** Loads the page again. */
  reload(): void;
  /** The browser, for the bug report: `navigator.userAgent`. */
  browser: string;
  /** Puts `text` on the clipboard. */
  copy(text: string): Promise<void>;
}

/** Starts the app in `services.document`. The page opens the video of its URL (`router`), a click
 * on a video puts the video's URL in the history, and back and forward choose the video of the
 * URL (the first video for the list). */
export function runApp(services: Services, files: FilesModule, router: Router): void {
  const document = services.document;
  // The splash (src/splash/) is in the page's HTML and stays: the app's markup goes beside it.
  const splash = new Splash(document);
  document.body.insertAdjacentHTML("afterbegin", MARKUP);
  const buildTag = document.querySelector(".build-tag");
  if (!(buildTag instanceof HTMLElement)) throw new Error("the page has no .build-tag");
  // Vite's `appBuild` inlines the version tag and an optional commit SHA (Pages sets
  // `AULA_COMMIT_SHA`; npm and local builds leave it empty).
  const tagEnv = import.meta.env.AULA_BUILD_TAG;
  const commitEnv = import.meta.env.AULA_COMMIT_SHA;
  const tag = typeof tagEnv === "string" ? tagEnv : "";
  const commit = typeof commitEnv === "string" ? commitEnv : "";
  fillBuildTag(buildTag, tag, commit);
  splash.start();
  // The weight file has been downloading since the first byte of the HTML, in parallel with this
  // script and the engine. The workers of the cues, which start with the first cue of the
  // build (after its first project load), take it.
  splash.voice("download");
  const weights = services
    .weights((received, total) => splash.voice("download", received, total))
    .then((bytes) => {
      splash.voice("downloaded", bytes.length, bytes.length);
      return bytes;
    });
  /** The list of videos and the chosen video: `send` changes it. */
  let state: Workspace = start(router.current());
  const current = () => (state.kind === "open" ? files.files() : null);
  const page = new Page(document, () => services.renderer());
  /** The voice of the video that plays, for the bug report: null before its first build. */
  let voiceInUse: Voice | null = null;
  // The kept settings (#1024), read once before the first build. A kept voice that this page cannot
  // run is removed, and a toast says so.
  page.captionSetting(readSetting(services.settings, SETTINGS.captions));
  page.onCaptions = (captions) => {
    writeSetting(services.settings, SETTINGS.captions, captions);
  };
  const setting = readSetting(services.settings, SETTINGS.narrator);
  /** `VoiceChoice.picked` of the kept setting: a voice that this page runs, else "Use recommended". */
  let keptPick: VoiceChoice["picked"] = null;
  if (setting._tag === "picked") {
    const named = asNarrator(setting.engine, setting.language, setting.voice);
    const runnable = services.voices.find((voice) => voice === named);
    if (runnable === undefined) {
      writeSetting(services.settings, SETTINGS.narrator, SETTINGS.narrator.default);
      const name = named === null ? setting.voice : VOICE_INFO[named].name;
      page.toast(`The voice ${name} is not available here. The video uses its recommended voice.`);
    } else keptPick = runnable;
  }
  /** The player's setting of the voice (#934). */
  let voices: VoiceChoice = {
    picked: keptPick,
    runnable: services.voices,
  };
  const narrator = services.narrator(
    weights,
    (report) => {
      splash.voice(report.kind === "ready" ? "done" : "start");
    },
    (load) => {
      player.voice(load);
    },
  );
  const built = buildClient(services.build(narrator, voices), current, (stage) => {
    splash.engine(stage === "engine" ? "project" : "done");
  });
  /** The voice that the video recommends, as the build said last. */
  let recommended: Voice = "aula-voice";
  /** The video that the build watches, and the voice that its project recommends: null before the
   * build loads it. */
  let opened: { name: string; recommended: Voice | null } | null = null;
  /** The videos where the viewer chose a voice since the page loaded: in the banner, in the dialog of
   * the voices, or with the "Cancel" of a load. */
  const answered = new Set<string>();
  /** The banner (#1038): it shows while the setting is a picked voice that is not the voice that
   * the video recommends, until the viewer chooses a voice for the video. A recommended voice that
   * this page cannot run gives no banner: the viewer cannot use it here. */
  const paintBanner = (): void => {
    const wanted = opened?.recommended ?? null;
    const { picked } = voices;
    const hides =
      opened === null ||
      answered.has(opened.name) ||
      wanted === null ||
      picked === null ||
      picked === wanted ||
      !voices.runnable.includes(wanted);
    page.recommendation(hides ? null : { recommended: wanted, picked });
  };
  /** The viewer chose a voice for the video that plays: its banner hides. */
  const answer = (): void => {
    if (opened) answered.add(opened.name);
    paintBanner();
  };
  /** The setting is `picked` now: the build makes the video again with it, from the place that
   * plays, with no reload. */
  const apply = (picked: Voice | null): void => {
    voices = { ...voices, picked };
    page.voiceSetting(voices);
    paintBanner();
    built.voices(voices, player.place());
  };
  /** The viewer's pick in the dialog of the voices: the browser keeps it, and the build uses it. */
  const choose = (picked: Voice | null): void => {
    writeSetting(services.settings, SETTINGS.narrator, narratorSetting(picked));
    apply(picked);
  };
  /** The pick of a voice whose files are not loaded yet, while they download. */
  let picking: AbortController | null = null;
  /** Stops the download of a pick, and its indicator. */
  const unpick = (): void => {
    if (!picking) return;
    picking.abort();
    picking = null;
    services.cancelLoad();
  };
  /** The viewer chose a voice in the menu. From the pick to the first sound of the new voice, the
   * player waits once, at the place where it was: the sound of the old voice stops, and the
   * indicator names each step (the download of a Phonon voice, its start, the drawing, the
   * speech). Playback goes on after it, if the viewer wanted it. A failed download keeps the voice
   * that played, and the page says what failed. */
  const pickVoice = (picked: Voice | null): void => {
    unpick();
    const voice = effectiveVoice(recommended, { ...voices, picked });
    player.expect(voice);
    if (VOICES[voice].family === "aula-voice") {
      choose(picked);
      return;
    }
    const pick = new AbortController();
    picking = pick;
    void attempt(services.prepare(voice, pick.signal)).then((result) => {
      if (picking !== pick) return;
      picking = null;
      if (result._tag === "Left") {
        services.cancelLoad();
        player.expect(null);
        page.voiceSetting(voices);
        page.toast(`The voice ${VOICE_INFO[voice].name} did not load: ${result.left.message}`);
        return;
      }
      choose(picked);
    });
  };
  page.voiceSetting(voices);
  page.onVoice = (picked) => {
    answer();
    pickVoice(picked);
  };
  // "Use <recommended>" is "Use recommended" of the dialog: it holds for each video.
  page.onUseRecommended = () => {
    answer();
    pickVoice(null);
  };
  page.onKeepPicked = answer;
  // "Cancel": a pick stops and keeps the voice that played; the load of the voice of the video
  // (its first cue) makes the choice aula-voice.
  page.onCancelLoad = () => {
    answer();
    if (picking) {
      unpick();
      player.expect(null);
      page.voiceSetting(voices);
      return;
    }
    services.cancelLoad();
    player.expect("aula-voice");
    apply("aula-voice");
  };
  // The first video is drawn, or the load failed and the page shows why: the splash ends.
  page.onSettled = () => {
    splash.end();
  };
  page.reads(async (path) => (await current()?.bytes(path)) ?? null);
  const all = Capabilities.create<AudioCapability | BuildCapability | WakeCapability>({
    audio: services.audio,
    // The build tag names the voice that speaks the video.
    build: {
      ...built.build,
      watch: (name, watching) => {
        built.build.watch(name, {
          changed: (now) => {
            voiceInUse = now.voice;
            if (now.recommended !== null) recommended = now.recommended;
            page.playingVoice(now.voice, recommended);
            opened = { name, recommended: now.recommended };
            paintBanner();
            watching.changed(now);
          },
        });
      },
    },
    wake: services.wake,
  });
  const player = createPlayer(all, page);
  /** The errors after the first one, for the bug report; and the function that writes the report
   * of the error screen again. */
  const later: Crash[] = [];
  let reported: (() => void) | null = null;
  /** Gives `event` to the workspace, and runs the effects of the change. */
  const send = (event: WorkspaceEvent): void => {
    const before = state;
    const after = next(before, event);
    state = after;
    if (before.kind === "crashed") {
      if (event.type !== "crashed") return;
      later.push(event.crash);
      reported?.();
      return;
    }
    if (after.kind === "crashed") {
      // An error went up: playback, the builds and the frame loop stop, and the error screen takes
      // the place of the page. The first error wins.
      if (event.type !== "crashed") return;
      player.pause();
      built.stop();
      services.stop();
      const first = event.crash;
      reported = showCrash(document, first, {
        reload: () => {
          services.reload();
        },
        report: () =>
          bugReport({
            tag,
            commit,
            url: document.URL,
            voice: `${voiceInUse ?? "none yet"} (setting: ${voices.picked ?? "recommended"})`,
            browser: services.browser,
            crash: first,
            later,
          }),
        copy: (text) => services.copy(text),
      });
      return;
    }
    if (event.type === "module changed") {
      // After an edit, the build makes its chapters again, from the chapter that plays.
      page.forgetClips();
      built.refresh(player.place());
    }
    if (after.list !== before.list) show(after.list, after.chosen);
    if (event.type === "chose") player.choose(event.name, event.play);
  };
  // The one handler of the page: an error that went up stops the app.
  services.onError((crash) => {
    send({ type: "crashed", crash });
  });
  follow(router);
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
  const tick = (): void => {
    if (state.kind === "crashed") return;
    services.frame(tick);
    const moment = player.tick();
    if (moment) page.render(moment);
  };
  services.frame(tick);
  /** The site's title, from `bundle.json`: null while it is not known. */
  let siteTitle: string | null = null;
  /** The title of the page follows its URL, as each page of a site has its own (`pageTitle`, as
   * `aula site` writes it in the page). */
  function retitle(): void {
    if (siteTitle === null || state.kind !== "open" || state.list.kind !== "listed") return;
    const name = router.current();
    document.title = pageTitle(siteTitle, state.list.videos.find((video) => video.id === name) ?? null);
  }
  /** Lists the videos: from `bundle.json`, so the list shows at once, without waiting for the
   * engine. When it has diagnostics, the build lists them. */
  async function list(): Promise<void> {
    const listing = await files.files()?.listing();
    if (listing !== null && listing !== undefined) {
      siteTitle = listing.title;
      send({ type: "listed", result: { _tag: "Right", right: listing.videos } });
      retitle();
      return;
    }
    send({ type: "listed", result: await built.build.list() });
  }
  /** Shows the list that came, and chooses the `chosen` video in it: the player watches it. */
  function show(listed: List, chosen: Chosen): void {
    if (listed.kind === "loading") return;
    if (listed.kind === "failed") page.fail("The videos could not load.", listed.errors);
    const videos = listed.kind === "listed" ? listed.videos : [];
    splash.videos(videos.length);
    if (videos.length === 0) splash.end();
    page.videos(videos, (name, play) => {
      send({ type: "chose", name, play });
    });
    if (chosen.kind === "chosen") page.pick(chosen.name, chosen.play);
  }
  /** The URL follows the viewer's choice of a video, and back and forward choose the video of the
   * URL, paused. */
  function follow(urls: Router): void {
    page.onViewerChoice = (name) => {
      if (state.kind === "open") urls.push(name);
      retitle();
    };
    urls.changed(() => {
      retitle();
      if (state.kind !== "open" || state.list.kind !== "listed") return;
      const { videos } = state.list;
      const name = urls.current();
      const target = videos.some((video) => video.id === name) ? name : videos[0]?.id;
      if (target === undefined || target === null) return;
      if (state.chosen.kind === "chosen" && state.chosen.name === target) return;
      page.pick(target, false);
    });
  }
  files.files()?.watch(() => {
    send({ type: "module changed" });
  });
  page.listing(true);
  void list();
}
