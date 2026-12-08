// The app, the same in both builds: the player and its page, the build of the workspace's videos
// on the worker pool, and the narrator of the build (cue tasks on the same pool). `runApp` takes the browser's services
// (src/services.ts) and the entry's files module. A project zip that the viewer drops or opens
// (src/zip.ts) takes the place of the module's files, until the module's files change.
//
// The files that show, their list of videos and the chosen video are one state (src/workspace.ts):
// each event goes through its function `next`, and the effects here follow the change of state.
// A zip that opens again builds the chosen video from the new files (#806).
//
// The page opens with the first video of the list (or the video of its URL, in a site) chosen and
// paused at 0:00: its build runs, so the first-use work (esbuild, the engine, the narrator) is done
// before the first click. A click on a video goes to the player at once. The page lists the projects each time the set of files
// changes, and the build keeps that load until an edit.
//
// The page's thread keeps only the DOM, the frame clock and the scheduling of the sound (the render
// worker, src/render/, samples and paints the frames): the
// build bundles, asks the narrator for the clock of each cue, draws the chapters on
// it with the engine, asks for the speech of each cue, and gives each drawing and each cue sound
// to the page (src/build/).

import { Capabilities } from "@beff/diy";

import { isVoice, type Voice } from "@beff/aula-core";
import type { BuildCapability, VoiceChoice } from "@beff/aula-project";
import { type BuildPort, buildClient } from "./build/client.ts";
import { fillBuildTag } from "./build-tag.ts";
import type { AudioCapability, FilesLike, FilesModule } from "./capabilities.ts";
import { type Crash, showCrash } from "./crash.ts";
import { MARKUP } from "./markup.ts";
import type { Router } from "./route.ts";
import type { NarratorProgress } from "./narrator/protocol.ts";
import type { VoiceLoad } from "./narrator/voice-load.ts";
import { createPlayer } from "./player.ts";
import { Splash } from "./splash/splash.ts";
import type { RenderLike } from "./render/client.ts";
import { Page } from "./view.ts";
import type { WakeCapability, WakeLike } from "./wake.ts";
import { type List, next, type Source, start, type Chosen, type Workspace, type WorkspaceEvent } from "./workspace.ts";
import { zipFiles, zipName } from "./zip.ts";

/** The browser's services (src/services.ts). */
export interface Services {
  document: Document;
  /** Whether the page is cross-origin isolated (src/isolation/), read one time at the start: the
   * one signal that says if a narrator can use WebAssembly threads (#934). */
  isolated: boolean;
  /** The voices that this page can run (#934): each voice of the table on an isolated page, else
   * only aula-voice. */
  voices: readonly Voice[];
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
  /** Stops every worker of the pool: an error stopped the app. */
  stop(): void;
  /** Calls `crash` with each error that went up to the page (its `error` and
   * `unhandledrejection` events): its message and its place. */
  onError(crash: (crash: Crash) => void): void;
  /** Loads the page again. */
  reload(): void;
}

/** Starts the app in `services.document`. With `router` (the site build), the page opens the
 * video of its URL, a click on a video puts the video's URL in the history, and back and forward
 * choose the video of the URL (the first video for the list). */
export function runApp(services: Services, files: FilesModule, router?: Router): void {
  const document = services.document;
  // The splash (src/splash/) is in the page's HTML and stays: the app's markup goes beside it.
  const splash = new Splash(document);
  document.body.insertAdjacentHTML("afterbegin", MARKUP);
  const buildTag = document.querySelector(".build-tag");
  if (!(buildTag instanceof HTMLElement)) throw new Error("the page has no .build-tag");
  // Vite's `appBuild` inlines the version tag and an optional commit SHA (Pages sets
  // `AULA_COMMIT_SHA`; npm and local builds leave it empty).
  const tag = import.meta.env.AULA_BUILD_TAG;
  const commit = import.meta.env.AULA_COMMIT_SHA;
  fillBuildTag(buildTag, typeof tag === "string" ? tag : "", typeof commit === "string" ? commit : "");
  splash.start();
  // The weight file has been downloading since the first byte of the HTML, in parallel with this
  // script, esbuild and the engine. The workers of the cues, which start with the first cue of the
  // build (after its first project load), take it.
  splash.voice("download");
  const weights = services
    .weights((received, total) => splash.voice("download", received, total))
    .then((bytes) => {
      splash.voice("downloaded", bytes.length, bytes.length);
      return bytes;
    });
  /** The files that show, their list and the chosen video: `send` changes it. */
  // The query of the page's URL can give the video to open (`?video=<name>`, for a build with no
  // router: `aula web`) and the start of the voice setting (`?voice=<voice>`: "Force <voice>").
  const query = new URL(document.URL).searchParams;
  const opening = start<FilesLike>(router?.current() ?? query.get("video"));
  let state: Workspace<FilesLike> = opening;
  const filesOf = (source: Source<FilesLike>): FilesLike | null =>
    source.kind === "zip" ? source.files : files.files();
  const current = (): FilesLike | null => (state.kind === "open" ? filesOf(state.source) : null);
  const page = new Page(document, () => services.renderer());
  /** The player's setting of the voice (#934): in memory only, so a reload goes back to "Use
   * recommended". */
  const asked = query.get("voice");
  let voices: VoiceChoice = {
    forced: isVoice(asked) && services.voices.includes(asked) ? asked : null,
    runnable: services.voices,
    recommended: siteVoice(document),
  };
  const narrator = services.narrator(
    weights,
    (report) => {
      splash.voice(report.kind === "ready" ? "done" : "start");
    },
    (load) => {
      page.voiceLoad(load);
    },
  );
  const built = buildClient(services.build(narrator, voices), current, (stage) => {
    splash.engine(stage === "engine" ? "project" : "done");
  });
  /** The viewer chose a voice: the build makes the video again with it, from the place that plays,
   * with no reload. */
  const force = (forced: Voice | null): void => {
    voices = { ...voices, forced };
    page.voiceSetting(voices);
    built.voices(voices, player.place());
  };
  page.voiceSetting(voices);
  page.onVoice = force;
  // "Cancel" of the load of a voice: the choice becomes "Force aula-voice".
  page.onCancelLoad = () => {
    services.cancelLoad();
    force("aula-voice");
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
            page.playingVoice(now.voice, voices.recommended ?? now.recommended);
            watching.changed(now);
          },
        });
      },
    },
    wake: services.wake,
  });
  const player = createPlayer(all, page);
  /** The list of the last source that the page asked for: it resolves when the list comes. */
  let listing = Promise.resolve();

  /** Gives `event` to the workspace, and runs the effects of the change. */
  const send = (event: WorkspaceEvent<FilesLike>): void => {
    const before = state;
    const after = next(before, event);
    state = after;
    if (before.kind === "crashed") return;
    if (after.kind === "crashed") {
      // An error went up: playback, the builds and the frame loop stop, and the error screen takes
      // the place of the page. The first error wins.
      if (event.type !== "crashed") return;
      player.pause();
      built.stop();
      services.stop();
      showCrash(document, event.crash, () => {
        services.reload();
      });
      return;
    }
    if (after.source !== before.source) {
      // Other files: the build of the chosen video stops, and the page lists the new files.
      built.halt();
      page.forgetClips();
      page.recover();
      page.listing(true);
      listing = list(after.source);
    } else if (event.type === "module changed") {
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
  if (router) follow(router);
  page.wire(player, (level) => {
    all.audio.volume(level);
  });
  // A browser starts the sound only in a click (Safari, and Chrome before the first click on the
  // page). A zip opens out of a click: after the file picker closes, or after a drop. So each
  // click on the page starts the sound clock, and the zip's video has its sound when it plays. After a drop with no click before it, the video waits for a click.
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
  /** Lists the videos of `source`. When the source provides a precomputed video list
   * (`bundle.json` of `aula site`), the sidebar renders at once without waiting for the engine. */
  async function list(source: Source<FilesLike>): Promise<void> {
    const fast = await filesOf(source)?.videos?.();
    if (fast !== null && fast !== undefined) {
      send({ type: "listed", source, result: { _tag: "Right", right: fast } });
      return;
    }
    send({ type: "listed", source, result: await built.build.list() });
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
  /** The URL follows the viewer's choice of a video of the module's files (not of a zip), and
   * back and forward choose the video of the URL, paused. */
  function follow(urls: Router): void {
    page.onViewerChoice = (name) => {
      if (state.kind === "open" && state.source.kind === "module") urls.push(name);
    };
    urls.changed(() => {
      if (state.kind !== "open" || state.source.kind !== "module" || state.list.kind !== "listed") return;
      const { videos } = state.list;
      const name = urls.current();
      const target = videos.some((video) => video.name === name) ? name : videos[0]?.name;
      if (target === undefined || target === null) return;
      if (state.chosen.kind === "chosen" && state.chosen.name === target) return;
      page.pick(target, false);
    });
  }
  const open = (bytes: Uint8Array, name: string): Promise<void> => {
    send({ type: "opened", source: { kind: "zip", name, files: zipFiles(bytes, name) } });
    return listing;
  };
  wireZip(document, open);
  files.files()?.watch(() => {
    send({ type: "module changed" });
  });
  page.listing(true);
  listing = list(opening.source);
}

/** The voice of "Use recommended" that the site gives (`aula site --voice`: a meta tag of the
 * page), or null. */
function siteVoice(document: Document): Voice | null {
  const given = document.querySelector('meta[name="aula-voice"]')?.getAttribute("content");
  return isVoice(given) ? given : null;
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
