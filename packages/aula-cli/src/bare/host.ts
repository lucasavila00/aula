// What the native code gives to the code of aula in an isolate (`serve` and `drawing`), next to the globals of a bare V8
// context that scripts/build-bare.ts lists. crates/aula-runtime/src/host.rs makes it. This type is the contract.

import type { Capability } from "@beff/diy";
import type { CoreModule, Highlight } from "aula-engine";

/** The open project. A path is from the root of the tree, which has the folder of the project. */
export interface Project {
  /** Imports the entry: the exports of the entry module and of the theme module of `aula.json` (`entryVideos`). An import
   * reads its file: a module that nothing imports is never read. */
  readonly load: () => Promise<unknown>;
  /** The name of a file in the messages, or null for a file of aula. */
  readonly name: (path: string) => string | null | undefined;
  /** The file, the line and the column of a place in the code of a module, from its URL. Null for a module that is not one
   * of the project. */
  readonly place: (
    url: string,
    line: number,
    column: number,
  ) => readonly [file: string, line: number, column: number] | null | undefined;
  /** The file of the module whose exports are `exports`, when an `import()` loaded it. Null for another value. */
  readonly moduleOf: (exports: unknown) => string | null | undefined;
  /** Whether the project has the file `path`, from the folder of its `aula.json`. */
  readonly exists: (path: string) => boolean;
  /** The size of the picture, the clip or the font `path`, or null when no import of the run loaded it. */
  readonly mediaSize: (path: string) => number | null | undefined;
  readonly readMedia: (path: string) => Uint8Array;
}
export type ProjectCapability = Capability<"project", Project>;

export interface IsolateHost {
  readonly project: Project;
  /** The highlighter of `m.Code`. The process compiles each grammar one time, for all its isolates. */
  readonly highlight: Highlight;
  /** The compiled WebAssembly module of a file of aula, by its `file:` URL. The process compiles each file one time, for
   * all its isolates. */
  readonly wasm: (url: string) => CoreModule;
}
