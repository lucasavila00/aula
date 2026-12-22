// What a host gives to the commands of aula (`run`, run.ts), next to the globals of a bare V8 context
// that scripts/build-bare.ts lists. This type is the contract with the host.

import type { Diagnostic } from "aula-engine";

import type { Clip, Drawing, Ffmpeg, Listen, Watch } from "../capabilities.ts";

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
  /** The path with no link in it. */
  readonly realpath: (path: string) => string;
}

/** A `Clip` with plain arrays: a caption has the two lists of its draw commands (`Overlay`). */
interface HostClip extends Omit<Clip, "frames" | "captions"> {
  readonly frames: readonly number[];
  readonly captions: readonly {
    readonly from: number;
    readonly to: number;
    readonly commands: readonly number[];
    readonly geometry: readonly number[];
  }[];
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
    readonly home: string;
    /** The folder of the temporary files. */
    readonly temp: string;
    /** The cores that this process may use. */
    readonly cores: number;
    /** Whether stderr is a terminal. */
    readonly terminal: boolean;
    readonly variables: Readonly<Record<string, string>>;
    /** The free memory of the machine now, in bytes. */
    readonly freeMemory: () => number;
  };
  /** Writes the exact text: it adds no newline. */
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  /** The next line of stdin with no line end, or null at the end. */
  readonly readLine: () => Promise<string | null | undefined>;
  readonly fs: HostFs;
  /** Installs aula at `version` in `folder` (`aula install`): the lines to print, and an error for each
   * step that failed. With `dryRun`, it changes nothing and gives what it would do. A host that does not
   * install throws. */
  readonly install: (
    folder: string,
    version: string,
    dryRun: boolean,
  ) => {
    readonly lines: readonly string[];
    readonly failed: readonly Pick<Diagnostic, "code" | "message" | "hint">[];
  };
  /** Draws while the code goes on. It reads and writes the files of `fs`. A job that fails rejects with an
   * `Error`: for a file, the one that the call of `fs` throws. */
  readonly draw: Omit<Drawing, "clip"> & { readonly clip: (job: HostClip) => ReturnType<Drawing["clip"]> };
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
  /** Serves HTTP for `aula dev`: `Listen` has the rules. The host does the socket and the protocol. */
  readonly listen: Listen;
  /** Watches one folder for `aula dev`: `Watch` has the rules. */
  readonly watch: Watch;
  /** Resolves on the first SIGINT or SIGTERM after this call; that signal does not end the program, and
   * the next one does. With no call, a signal ends the program at once. */
  readonly stopped: () => Promise<void>;
  /** Imports the ES module at `url` and gives its exports. `source` gives the text of the module at a
   * URL. The host resolves an `import` or `import()` of a module against the URL of that module, asks
   * `source` for each module one time, and gives the module of `run` for its own URL. */
  readonly importModule: (url: string, source: (url: string) => string) => Promise<unknown>;
}
