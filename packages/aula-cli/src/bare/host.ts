// What the native code gives to the code of aula in an isolate (`serve` and `drawing`), next to the globals of a bare V8
// context that scripts/build-bare.ts lists. crates/aula-runtime/src/host.rs makes it. This type is the contract.

import type { Capability } from "@beff/diy";
import type { ClipSource, CoreModule, Highlight } from "aula-engine";

/** The open project. Its files are those of `RunProject` and of the imports: the real path of a file, from the folder of
 * `aula.json`. */
interface Project {
  /** Imports the module `file` of `RunProject`: its exports. A module that nothing imports is never read. */
  readonly load: (file: string) => Promise<unknown>;
  /** The name of a file in the messages, or null for a file of aula. */
  readonly name: (file: string) => string | null | undefined;
  /** The file, the line and the column of a place in the code of a module, from its URL. Null for a module that is not one
   * of the project. */
  readonly place: (
    url: string,
    line: number,
    column: number,
  ) => readonly [file: string, line: number, column: number] | null | undefined;
  /** The line and the column of the default export of the module `file`. Null for a module with none. */
  readonly defaultExport: (file: string) => readonly [line: number, column: number] | null | undefined;
  /** Whether the project has the file `path`, from the folder of its `aula.json`. */
  readonly exists: (path: string) => boolean;
  /** The size of the picture, the clip or the font `file`, or null when no import names it. */
  readonly mediaSize: (file: string) => number | null | undefined;
  /** The bytes of a picture or a font. */
  readonly readMedia: (file: string) => Uint8Array;
  readonly clip: ClipSource["clip"];
  readonly clipImage: ClipSource["clipImage"];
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
