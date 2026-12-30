// The storage of aula's own files (`assets`): the files that an aula package ships, their compiled
// wasm modules. Each entry gives it: the program reads the packages, the page fetches the files, and a worker gets them
// from its parent.

import type { Capability } from "@beff/diy";

import type { Either } from "aula-contract/either";
import type { HighlightedCode } from "./generated/interfaces/aula-engine-engine.js";
import type { Diagnostic } from "./generated/interfaces/aula-engine-types.js";
import type { CoreModule } from "./load.ts";

/** The URL of a file of an aula package (a `URL` of `import.meta.url`). Only its `href` is named:
 * the published types of @beff/aula name no type of the platform. */
export interface FileUrl {
  readonly href: string;
}

/** aula's own files. `wasm(url)`: the compiled module of a file that an aula package ships. */
export interface Assets {
  wasm(url: FileUrl): Promise<CoreModule>;
}
export type AssetsCapability = Capability<"assets", Assets>;

/** Source code for `Highlight`. */
interface SourceCode {
  readonly code: string;
  /** A language name or file extension. Null: plain text. */
  readonly language: string | null | undefined;
  readonly style: "dark" | "light";
}

/** The highlighter of `m.Code`, which only the `aula` program has (crates/aula-runtime/src/highlight.rs): the lines with their
 * colours. A Left is the error of a language with no grammar. */
export type Highlight = (source: SourceCode) => Either<Diagnostic, HighlightedCode>;
export type HighlightCapability = Capability<"highlight", Highlight>;
