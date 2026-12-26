// What a host gives to the commands of aula (`run`, run.ts), next to the globals of a bare V8 context
// that scripts/build-bare.ts lists. This type is the contract with the host.

import type { CoreModule, Highlight } from "aula-engine";
import type { Site } from "aula-project/program";

import type { Drawing, Ffmpeg, HostedPath, NativeVoice, CommandProject, Project } from "../capabilities.ts";
import type { ChapterAnswer, ChapterCall, ChapterStart } from "../chapter-isolates.ts";
import type { Installed } from "../program.ts";

/** What is at a path. */
interface Entry {
  readonly kind: "file" | "folder" | "link";
  /** The bytes of a file. */
  readonly size: number;
}

/** The files of the host. Each path is absolute, and each call is synchronous. A call that fails
 * throws an `Error` with the `code` and the message of Node: `ENOENT` and
 * `ENOENT: no such file or directory, open '/a/b'`. */
export interface HostFs {
  readonly readFile: (path: string) => Uint8Array;
  /** Writes a file, over the one that is there. Its folder is there. */
  readonly writeFile: (path: string, bytes: Uint8Array) => void;
  readonly readdir: (path: string) => readonly { readonly name: string; readonly kind: Entry["kind"] }[];
  /** What is at `path`, after its links: never a `link`. Null when nothing is there. */
  readonly stat: (path: string) => Entry | null | undefined;
  /** Makes a folder and the folders above it. A folder that is there is no error. */
  readonly mkdir: (path: string) => void;
  /** Removes a file, a link, or a folder with all that is in it. Nothing there is no error. */
  readonly rm: (path: string) => void;
  readonly rename: (from: string, to: string) => void;
}

/** The answer of a server. */
export interface HostResponse {
  readonly status: number;
  /** The headers that came, by their names in lowercase, `content-encoding` too. */
  readonly headers: Readonly<Record<string, string>>;
  /** The whole body, with no content encoding (gzip) left on it. */
  readonly body: Uint8Array;
}

export interface Host {
  readonly env: {
    readonly cwd: string;
    /** The version of aula. */
    readonly version: string;
    /** The folder of the temporary files. */
    readonly temp: string;
    /** Whether stderr is a terminal. */
    readonly terminal: boolean;
    /** The address of the server that builds. */
    readonly cloud?: string | null | undefined;
  };
  /** Writes the exact text: it adds no newline. */
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  /** Writes a line of the progress of aula to stderr, a terminal. It does not wait for the types of the project. */
  readonly progress: (text: string) => void;
  readonly fs: HostFs;
  readonly project: CommandProject & Project;
  /** Installs this version of aula in `folder` (`aula install`): the lines to print, and an error for each
   * step that failed. With `dryRun`, it changes nothing and gives what it would do. A host that does not
   * install throws. */
  readonly install: (folder: string, dryRun: boolean) => Installed;
  readonly hosted: HostedPath;
  /** Whether the system asked the command to end (`SIGTERM`). From the first call, the signal does not kill the
   * process: the command ends its work. */
  readonly stopping: () => boolean;
  /** Draws while the code goes on. It reads and writes the files of `fs`. A job that fails rejects with an
   * `Error`: for a file, the one that the call of `fs` throws. */
  readonly draw: Drawing;
  /** The functions of crates/aula-site that only a command uses. */
  readonly site: Site;
  /** The highlighter of `m.Code`. The process compiles each grammar one time, for all its isolates. */
  readonly highlight: Highlight;
  /** Runs ffmpeg while the code goes on. A host that starts no program rejects. */
  readonly ffmpeg: Ffmpeg;
  /** Sends one request, after redirects, and gives the answer with its whole body. A server that cannot be
   * reached and a body that stops rejects as `fetch` of Node does: a `TypeError` with the message
   * `fetch failed`, whose `cause` is an `Error` with the message and the `code` of the failure
   * (`ECONNREFUSED`, `ENOTFOUND`, `ECONNRESET`). The host stops the requests that run when `run` ends. */
  readonly fetch: (
    url: string,
    init: {
      readonly method: "GET" | "POST" | "PUT";
      readonly headers: Readonly<Record<string, string>>;
      readonly body: Uint8Array | null | undefined;
    },
  ) => Promise<HostResponse>;
  /** The compiled WebAssembly module of a file of aula, by its `file:` URL. The process compiles each file one time, for
   * all its isolates. */
  readonly wasm: (url: string) => CoreModule;
  /** The voice model and the neural G2P of aula in native code. The host reads each model file of `fs` one time, and all
   * the isolates of the run use the same weights. */
  readonly voice: NativeVoice;
  /** Other isolates of the run, each on its own thread: as many as the cores and the free memory hold. An isolate calls
   * `serve(start, host)` of the module of `run`, and then the function that it gives, for one call at a time. Each value
   * is a copy (`structuredClone`). There, `host` has the files, and no server, no program and no `isolates`. */
  readonly isolates: {
    /** Keeps a value to start isolates with: its number. */
    readonly add: (start: ChapterStart) => number;
    /** Gives `call` to an isolate that started with the value `start`: what it gave, and what the isolate wrote. */
    readonly run: (
      start: number,
      call: ChapterCall,
    ) => Promise<{
      readonly value: ChapterAnswer["value"];
      readonly printed: readonly { readonly message: boolean; readonly text: string }[];
    }>;
  };
}

/** What a host gives to the drawing of `aula draw` (`drawing`, drawing.ts): all that its code can use. */
export interface DrawingHost extends Pick<Host, "highlight" | "wasm"> {
  /** It is open. */
  readonly project: Project;
}
