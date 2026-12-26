// The DIY capabilities of the page: only I/O. The entry (src/services.ts) makes the bag one time
// (`PageCapabilities`), from the `platform` (`window`) and the files of the site; every other value
// of the page (the workers, the videos, the stills, the slides) is a function of the bag, and
// tests replace only the I/O with plain fakes.
//
// `files` is the site that the entry injects (src/site-bundle.ts), as `aula build` writes it. The browser runs no code of
// a video.

import type { Capabilities, Capability } from "@beff/diy";
import type { NarrationLanguage } from "@beff/aula";
import type { Assets, Either, Listing, NarrationCatalog, RunStorageCapability } from "aula-engine";
import type { HttpCapability, LogCapability } from "aula-engine/capability";
import type { SavedSite } from "aula-engine/contract";
import type { HostedFile } from "aula-engine/site";
import type { Crash } from "aula-ui/crash";
import type { AssetStore } from "./asset-cache.ts";
import type { Card, WebApp } from "./frame-host.ts";
import type { PageModeSource } from "./page-mode.ts";
import type { PlayerEventHandler } from "./player-events.ts";
import type { SettingStore } from "./settings.ts";
import type { FromProcessor, ToProcessor } from "./worklet.ts";

/** The site for the app (`aula build`): its list, and the files of each video. */
export interface FilesLike {
  /** The bytes of the file that a scene of the video `video` imports from `path` (a path from the
   * repository, as the scene has it): the site list gives its file. */
  media(video: string, path: string): Promise<Either<unknown, Uint8Array>>;
  /** The absolute URL of the site list. */
  listUrl: string;
  /** What the site lists (its title, its playlists and their videos), from the site list, so the
   * list shows before the engine loads. */
  listing(): Promise<Listing>;
  /** The voices and the saved files of each video (`savedSite` of src/host-data.ts): of the host data of the page, or of
   * the data of the page. Host data that is not of the type rejects with its one line. */
  saved(): Promise<SavedSite>;
  /** The absolute URL of each hosted file of the site, by its SHA-256. */
  hosted(): Promise<ReadonlyMap<string, string>>;
  /** The engine's catalog (`SiteList.catalog` of aula-engine): the voices and the narration
   * languages, for the page, which has no engine on its main thread. */
  catalog(): Promise<NarrationCatalog>;
}

/** The module of an entry that provides `files`. */
export interface FilesModule {
  /** The repository's source; null while there is none. */
  files(): FilesLike | null | undefined;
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
  /** The audio time of the sample that the speaker plays at the animation frame of time `time` (milliseconds): the
   * clock less the latency of the output. It moves as evenly as the animation frames, and it does not go back. The
   * picture follows it. */
  heard(time: number): number;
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
type SettingsCapability = Capability<"settings", SettingStore>;

/** The Web Workers of the page (src/workers/). `start` starts the worker at `url` (an entry chunk of vite.ts), named `name`
 * in the browser's tools. */
interface Threads {
  start: (url: URL, name: string) => Worker;
  /** The paint worker. */
  paint: URL;
  /** The bitmap worker. */
  bitmap: URL;
  /** The voice worker. Null: the browser does not speak on this page. */
  voice: URL | null | undefined;
}
export type ThreadCapability = Capability<"thread", Threads>;

/** The source of the files of the site (the entry injects it). */
export type FilesCapability = Capability<"files", FilesModule>;

/** aula's own files on the page: the compiled files of its packages, the request for the weight file of the voice (null on a
 * page whose browser does not speak), and the page's Cache Storage, with
 * SubtleCrypto to check what it keeps (`cache`, src/asset-cache.ts). */
export type PageAssetsCapability = Capability<
  "assets",
  Pick<Assets, "wasm"> & { voice: (() => Promise<Response>) | null | undefined; cache: AssetStore }
>;

/** The two pages of the player, from one code (packages/aula-player/README.md): the player full
 * is the page of a site (`index.html`, every feature); the player lite is the page of the card of
 * aula-cloud (`lite-<hash>.html`): only the final sounds of the video, no list and no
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
  /** The player of the page (`PageEntry.page` of src/services.ts). */
  player: PlayerPage;
}
export type PageCapability = Capability<"page", PageLike>;

/** The capabilities of the page: the entry (src/services.ts) makes the bag one time, with only
 * I/O. Every other value of the page is a function of it. */
export type PageIo =
  | AudioCapability
  | DocumentCapability
  | FilesCapability
  | HttpCapability
  | LogCapability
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
  /** The voices and the saved files of each video. */
  saved: SavedSite;
  /** The weight file of the voice of the page. Null: the browser does not speak, and each sound is a file. */
  weights: HostedFile | null | undefined;
  /** The browser, for the bug report. */
  browser: string;
}
