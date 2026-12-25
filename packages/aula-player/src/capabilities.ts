// The DIY capabilities of the page: only I/O. The entry (src/services.ts) makes the bag one time
// (`PageCapabilities`), from the `platform` (`window`) and the files of the site; every other value
// of the page (the worker pool, the build, the stills, the slides) is a function of the bag, and
// tests replace only the I/O with plain fakes.
//
// `files` is the site that the entry injects: the site list (`site-<hash>.json`) and the
// bundle of each video (`<video>/`), as `aula build` writes them
// (src/site-bundle.ts). The browser never bundles code.

import type { Capabilities, Capability } from "@beff/diy";
import type { NarrationLanguage } from "@beff/aula";
import type { Assets, Either, Listing, NarrationCatalog, PinnedFile, RunStorageCapability } from "aula-engine";
import type { ClockCapability, HttpCapability, LogCapability } from "aula-engine/capability";
import type { PrebuiltSite } from "aula-engine/contract";
import type { SiteBundles } from "aula-project";
import type { Crash } from "aula-ui/crash";
import type { AssetStore } from "./asset-cache.ts";
import type { PageVoice } from "./narrator/serve.ts";
import type { Card, WebApp } from "./frame-host.ts";
import type { PageModeSource } from "./page-mode.ts";
import type { PlayerEventHandler } from "./player-events.ts";
import type { SettingStore } from "./settings.ts";
import type { FromProcessor, ToProcessor } from "./worklet.ts";

/** The site for the app (`aula build`): its list, and a built bundle for each
 * video. */
export interface FilesLike {
  /** The URL of the site root: the code of each video bundle is read from it. */
  root: string;
  /** The videos of the site list, each with the folder of its bundle, and the version of aula of
   * this page: the build worker reads the manifest of a bundle and plays a bundle of this version
   * only. */
  videos(): Promise<SiteBundles>;
  /** The bytes of `path` of the bundle of the video `video` (a path from the folder of the bundle:
   * `aula-bundle-<hash>.json`, `code/…`, `media/a-<hash>.mp4`). A read that fails (no such file) is
   * a Left. */
  file(video: string, path: string): Promise<Either<unknown, Uint8Array>>;
  /** The bytes of the file that a scene of the video `video` imports from `path` (a path from the
   * repository, as the scene has it): the manifest of the bundle gives its file. */
  media(video: string, path: string): Promise<Either<unknown, Uint8Array>>;
  /** The URL of the manifest of the bundle of the video `video`. */
  manifestUrl(video: string): Promise<string>;
  /** What the site lists (its title, its playlists and their videos), from the site list, so the
   * list shows before the engine loads. */
  listing(): Promise<Listing>;
  /** The speech that the page has (`prebuiltSite` of src/host-data.ts): of its host data, or of its own site
   * (`aula build --prebuilt`); null when only the browser speaks. Host data that is not of the type rejects
   * with its one line. */
  prebuilt(): Promise<PrebuiltSite | null | undefined>;
  /** The absolute URL of the hosted file `file`, found by its SHA-256 in the hosted files of the
   * paths. A file that the site does not
   * list rejects with an error that names it. */
  hostedUrl(file: Pick<PinnedFile, "name" | "sha256">): Promise<string>;
  /** The engine's catalog (`SiteList.catalog` of aula-engine): the voices and the narration
   * languages, for the page, which has no engine on its main thread. */
  catalog(): Promise<NarrationCatalog>;
}

/** The module of an entry that provides `files`. */
export interface FilesModule {
  /** The repository's source; null while there is none. */
  files(): FilesLike | null | undefined;
  /** Loads the code that only a dynamic page has. Only `liveVoices` (src/narrator/live.ts) calls it. The
   * entry has the `import()`: that code imports the code that the entries share, and with the `import()` in the shared
   * code, the two files name each other. A prebuilt site has only one of them, so its name does not agree with the
   * files of the site (ADR 44). */
  voices(): Promise<typeof import("./narrator/live-voices.ts")>;
}

/** Sound on one audio clock (Web Audio). */
export interface AudioLike {
  /** Starts the clock and plays one silent sample. Call it inside a click: Safari starts sound
   * only in a context that a click started. It resolves when the clock runs. While the system
   * interrupts the sound, it waits for the end of the interruption. It rejects when the browser
   * does not start the sound. */
  resume(): Promise<void>;
  /** Calls `listener` after each change of the clock's state: it stops or it runs. */
  changed(listener: () => void): void;
  /** Reads the clock's state now. A change that the browser did not tell (its event is late, or
   * it does not come) acts as a change: the `changed` listeners and a wait of `resume` see it. The
   * page calls it at each animation frame (#862). */
  check(): void;
  /** The clock, in seconds: the audio time of the next sample that the audio thread makes. */
  now(): number;
  /** The audio time of the sample that the speaker plays now: the clock less the latency of the
   * output. It does not go back. The picture follows it. */
  heard(): number;
  /** True while the clock runs. */
  running(): boolean;
  /** Sends `message` to the processor that makes the player's sound (worklet.ts), and moves the
   * buffers of `transfer` to it (no copy). */
  send(message: ToProcessor, transfer: ArrayBuffer[]): void;
  /** Calls `listener` with each message of the processor. */
  listen(listener: (message: FromProcessor) => void): void;
  /** The output level, from 0 (silent) to 1. */
  volume(level: number): void;
  /** The rate of the audio context: the rate of the device. The build mixes the sound at this
   * rate, so the processor plays its samples as they are, and neither the browser nor the system
   * resamples them (#1110). It makes the context. */
  rate(): number;
  /** Calls `listener` with the rate of the audio context when the page makes it (its first use),
   * or at once when it exists. */
  made(listener: (rate: number) => void): void;
}
export type AudioCapability = Capability<"audio", AudioLike>;

/** The page's document. */
export type DocumentCapability = Capability<"document", Document>;

/** The store of the player's settings (src/settings.ts, #1024): the page's `localStorage`. */
export type SettingsCapability = Capability<"settings", SettingStore>;

/** The Web Workers of the page. `start` starts a worker of the pool, named `name` in the browser's
 * tools: the entry chunk `pool-worker` (vite.ts), whose URL is `script`.
 * `cores` and `memory` (in GiB) are what the browser tells of the device
 * (`navigator.hardwareConcurrency`, `navigator.deviceMemory`): absent when it tells nothing. */
interface Threads {
  start(name: string): Worker;
  script: string;
  cores: number | null | undefined;
  memory: number | null | undefined;
}
export type ThreadCapability = Capability<"thread", Threads>;

/** The narrator of the page (src/narrator/live-voices.ts). */
export type PageNarratorCapability = Capability<"narrator", PageVoice>;

/** The source of the files of the site (the entry injects it). */
export type FilesCapability = Capability<"files", FilesModule>;

/** aula's own files on the page: the compiled files of its packages, aula-voice's weight file of the page
 * (`hosted`: a worker asks for the other hosted files), and the page's Cache Storage, with
 * SubtleCrypto to check what it keeps (`cache`, src/asset-cache.ts). */
export type PageAssetsCapability = Capability<
  "assets",
  Omit<Assets, "hosted"> & {
    hosted(file: PinnedFile): Promise<Either<string, Uint8Array<ArrayBuffer>>>;
    cache: AssetStore;
  }
>;

/** The two pages of the player, from one code (packages/aula-player/README.md): the player full
 * is the page of a site (`index.html`, every feature); the player lite is the page of the card of
 * aula-cloud (`lite-<hash>.html`): only the prebuilt voices of the video, no list and no
 * article. */
export type PlayerPage = "full" | "lite";

/** The I/O of the page that no other capability has. */
interface PageLike {
  /** `requestAnimationFrame`: the callback gets the time of the frame, in milliseconds. */
  frame: (callback: (time: number) => void) => void;
  /** The screen wake lock (wake.ts). True: keep the screen on while the page is visible. False:
   * let it sleep. A call that changes nothing does nothing. */
  holdWake: (on: boolean) => void;
  /** Puts `text` on the clipboard. */
  copy: (text: string) => Promise<void>;
  /** Loads the page again. */
  reload: () => void;
  /** The handler of the events of the player (src/player-events.ts), from the host of the page: null
   * when the host has none. */
  events: PlayerEventHandler | null | undefined;
  /** The web app of aula-cloud around the full player (src/frame-host.ts). Null on every other page. */
  webApp: WebApp | null | undefined;
  /** The card of aula-cloud around the lite player, when it takes a comment. Null on every other page. With no
   * `card` and no message `aula-takes-comment` of `webApp`, the player has no comment button. */
  card: Card | null | undefined;
  /** Where the mode of the page comes from (src/page-mode.ts). */
  mode: PageModeSource;
  /** Asks the server if it has the file at `url`, not the caches of the browser. */
  onServer: (url: string) => Promise<boolean>;
  /** Calls `crash` with each error that went up to the page (its `error` and `unhandledrejection`
   * events): its message and its place. */
  onError: (crash: (crash: Crash) => void) => void;
  /** A URL of `blob` (`URL.createObjectURL`) once its picture is decoded. */
  blobUrl: (blob: Blob) => Promise<string>;
  /** A pair of ports that talk to each other (`MessageChannel`): one end stays on the page, the
   * other goes to a worker. */
  channel: () => MessageChannel;
  /** The browser, for the bug report: `navigator.userAgent`. */
  userAgent: string;
  /** Whether the page is cross-origin isolated (src/isolation/): only then can it share bytes
   * with its workers (`SharedArrayBuffer`) and a narrator use WebAssembly threads. */
  isolated: boolean;
  /** The player of the page (`PageEntry.page` of src/services.ts). */
  player: PlayerPage;
}
export type PageCapability = Capability<"page", PageLike>;

/** The capabilities of the page: the entry (src/services.ts) makes the bag one time, with only
 * I/O. Every other value of the page is a function of it. */
export type PageIo =
  | AudioCapability
  | ClockCapability
  | DocumentCapability
  | FilesCapability
  | HttpCapability
  | LogCapability
  | PageNarratorCapability
  | PageAssetsCapability
  | PageCapability
  | RunStorageCapability
  | SettingsCapability
  | ThreadCapability;
export type PageCapabilities = Capabilities<PageIo>;

/** What the page's data and the browser say of the site, read one time when the page opens
 * (`readSite` of src/page-data.ts). */
export interface Site {
  /** The language of the repository (#1459): the text of the whole app is resolved from it. */
  language: NarrationLanguage;
  /** Who makes the sound. `dynamic`: the browser speaks (`PageData.live`). `weights` is the weight file of
   * aula-voice in the language of the repository, which the app reads when it opens a video; `voices` are the
   * voices of the site that speak its language: the dialog of the voices lists only these, and a kept narrator
   * is one of them. `prebuilt`: the page only plays files. */
  narration:
    | { mode: "dynamic"; weights: PinnedFile; voices: readonly string[] }
    | { mode: "prebuilt"; prebuilt: PrebuiltSite };
  /** The page will not be cross-origin isolated and will not load again to become so (#1315,
   * src/isolation/register.ts): the app shows the error screen and plays no video. */
  isolationFailed: boolean;
  /** The browser, for the bug report. */
  browser: string;
}
