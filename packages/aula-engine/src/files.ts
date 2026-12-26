// The storage of aula's own files (`assets`): the files that an aula package ships, their compiled
// wasm modules, and the pinned files of aula's asset host. Each entry gives it: the program reads the
// packages and keeps the hosted files in its asset cache, the page fetches them and keeps them in
// Cache Storage, and a worker gets them from its parent.

import type { Capability } from "@beff/diy";

import type { Either } from "./errors.ts";
import type { HighlightedCode } from "./generated/interfaces/aula-engine-engine.js";
import type { G2pReading } from "./generated/interfaces/aula-engine-g2p.js";
import type { Diagnostic } from "./generated/interfaces/aula-engine-types.js";
import type { NarrationLanguage, PinnedFile } from "./generated/site.ts";
import type { CoreModule } from "./load.ts";

/** The URL of a file of an aula package (a `URL` of `import.meta.url`). Only its `href` is named:
 * the published types of @beff/aula name no type of the platform. */
export interface FileUrl {
  readonly href: string;
}

/** aula's own files. `wasm(url)`: the compiled module of a file that an aula package ships. `hosted(file)`: the bytes of a pinned file of the asset host, with its
 * SHA-256 checked. */
export interface Assets {
  wasm(url: FileUrl): Promise<CoreModule>;
  hosted(file: PinnedFile): Promise<Either<string, Uint8Array>>;
}
export type AssetsCapability = Capability<"assets", Assets>;

/** Throws the error of a WIT `result` of an import: jco catches an `Error` with its
 * `payload` as the error text (the type of an import gives the value, as its `read` does). */
function err(reason: string): never {
  throw Object.assign(new Error(reason), { payload: reason });
}

/** What the engine gets for its `files` import. The program gives it; the browser has none. */
export interface EngineFiles {
  read(path: string): Uint8Array | null | undefined;
  writeAtomic(path: string, bytes: Uint8Array): void;
}
export type EngineFilesCapability = Capability<"engineFiles", EngineFiles>;

/** The neural G2P of a host that runs it itself: the program has it in native code. The tests run that of the engine. */
export interface NativeG2p {
  /** Gets the model file `file` of `language` ready: the symbols that the model writes. A Left says why there is no file. */
  load(language: NarrationLanguage, file: PinnedFile): Promise<Either<string, readonly string[]>>;
  /** The phonemes of `text`, after `load` of the language. */
  read(language: NarrationLanguage, text: string): G2pReading;
}
export type NativeG2pCapability = Capability<"nativeG2p", NativeG2p>;

/** Source code for `Highlight`. */
export interface SourceCode {
  readonly code: string;
  /** A language name or file extension. Null: plain text. */
  readonly language: string | null | undefined;
  readonly style: "dark" | "light";
}

/** The highlighter of `m.Code`, which only the `aula` program has (crates/aula-highlight): the lines with their
 * colours. A Left is the error of a language with no grammar. */
export type Highlight = (source: SourceCode) => Either<Diagnostic, HighlightedCode>;
export type HighlightCapability = Capability<"highlight", Highlight>;

/** The `g2p` import of the engine. */
export type EngineG2p = Pick<NativeG2p, "read">;

/** The `g2p` import of the browser: the engine does not call it. */
export const browserG2p: EngineG2p = {
  read: () => err("no native G2P in the browser"),
};

/** The `files` import of the browser: every call throws an error. */
export const browserFiles: EngineFiles = {
  read: () => err("no files in the browser"),
  writeAtomic: () => err("no files in the browser"),
};
