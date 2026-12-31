// The DIY capabilities of the page: only I/O. The entry (src/services.ts) makes the bag one time
// (`PageCapabilities`), from the `platform` (`window`) and the files of the site; every other value
// of the page (the workers, the videos, the stills, the slides) is a function of the bag, and
// tests replace only the I/O with plain fakes.
//
// `files` is the site that the entry injects (src/site-bundle.ts), as `aula build` writes it. The browser runs no code of
// a video.

import type { FileStore, SoundOutput } from "@beff/aula-voice/prepared";
import type { Capabilities, Capability } from "@beff/diy";
import type { Assets, BedMix, Listing, RunStorageCapability } from "aula-engine";
import type { Either } from "aula-contract/either";
import type { HttpCapability } from "aula-engine/capability";
import type { Crash } from "aula-ui/crash";
import type { Card, FullVideo, WebApp } from "./frame-host.ts";
import type { PageModeSource } from "./page-mode.ts";
import type { PageStart, PageVideo } from "./page-start.ts";
import type { PlayerEventHandler } from "./player-events.ts";
import type { SettingStore } from "./settings.ts";

/** The music that the browser mixes under its voice. */
interface Music {
  /** The absolute URL of each of its files, by its SHA-256. */
  readonly stems: ReadonlyMap<string, string>;
  /** Its mix, when the viewer picks none. */
  readonly mix: BedMix;
}

/** The site for the app: its start, what it lists, and the files of its videos. */
export interface FilesLike {
  /** The start of the page. */
  readonly start: PageStart;
  /** The video whose page of the full player is at `frame`, from the host of the page. */
  video(frame: string): Promise<PageVideo>;
  /** The bytes of the saved file at `url` of a clip, or of the picture of a sound (`ClipTimes` of the times of a video). */
  clip(url: string): Promise<Either<unknown, Uint8Array>>;
  /** What the site lists (its title, its playlists and their videos). On the page of a host, the videos of `start` now. */
  listing(): Promise<Listing>;
  /** The music of the site. Null: the browser does not speak, and the sound of a video has its music. */
  readonly music: (() => Promise<Music>) | null | undefined;
}

/** The module of an entry that provides `files`. */
export interface FilesModule {
  /** The project's source; null while there is none. */
  files(): FilesLike | null | undefined;
}

/** The sound output of the page. */
export type AudioCapability = Capability<"audio", SoundOutput>;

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
 * SubtleCrypto to check what it keeps (`cache`). */
export type PageAssetsCapability = Capability<
  "assets",
  Assets & { voice: (() => Promise<Response>) | null | undefined; cache: FileStore }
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
  /** The card of aula-cloud around the lite player, when a person can write in it. Null on every other page. With no
   * `card` and no message `aula-takes` of `webApp`, the player has no write button. */
  card: Card | null | undefined;
  /** The page of the full video, that the aula button of the lite player opens. Null on every other page. */
  fullVideo: FullVideo | null | undefined;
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
  | PageAssetsCapability
  | PageCapability
  | RunStorageCapability
  | SettingsCapability
  | ThreadCapability;
export type PageCapabilities = Capabilities<PageIo>;
