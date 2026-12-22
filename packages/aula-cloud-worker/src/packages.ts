// The packages of a repository in R2: after an `npm ci` that passes, a build stores each node_modules
// folder in one tar file at packages/<repository>/<hash>.tar. The next build of the repository with
// the same packages unpacks the tar and does not run `npm ci`.
//
// - The Container has no access to R2: the Worker reads the tar from the output of a command, and
//   writes it to the input of a command. The Worker makes the key.
// - The tar streams: it is larger than the memory of a Durable Object.
// - The tar goes to R2 while `aula build` runs, because the upload takes seconds. The Worker takes the
//   SHA-256 of the tar before the code of the repository runs in `aula build`, and R2 refuses other bytes.
// - An archive that the Worker cannot read or store does not end the build: the log has the error, and
//   `npm ci` makes the packages.

import type { Capabilities } from "@beff/diy";
import { settled } from "aula-engine/errors";

import type { BindingsCapability, WallClockCapability } from "./capabilities.ts";
import { type CommandContainer, runCommand } from "./container.ts";
import { hex } from "./hosted.ts";
import { ifAbsent } from "./r2.ts";

/** The longest one command on the packages may take, in milliseconds. */
const TIMEOUT_MS = 90_000;
const SIGKILL = 9;

/** The files that say what `npm ci` installs, at the top of the repository and in each workspace. */
const MANIFESTS = ["package.json", "package-lock.json", "npm-shrinkwrap.json", ".npmrc"];
const inEachFolder = (name: string): string => `:(glob)**/${name}`;

/** In a package.json or an .npmrc: `npm ci` runs a script of the repository, or copies a folder of the
 * repository into node_modules. The result then comes from more files than MANIFESTS. */
const OWN_CODE =
  '"(preinstall|install|postinstall|prepublish|preprepare|prepare|postprepare)"[[:space:]]*:|install-links';

/** The tar file of the packages in the Container. */
const TAR = "/tmp/aula-packages.tar";

/** The output of a command in `folder` that must pass. */
async function output(container: CommandContainer, folder: string, cmd: readonly string[]): Promise<string> {
  const ran = await runCommand(container, cmd, { cwd: folder, stderr: "combined", timeoutMs: TIMEOUT_MS });
  if (ran.code !== 0) throw new Error(`${cmd.slice(0, 2).join(" ")} gave ${String(ran.code)}: ${ran.output}`);
  return ran.output;
}

/** The key in R2 of the packages of the commit in `folder`, or null when the build must not keep them
 * (OWN_CODE). The hash is of the image of the Container, and of the path and the content of each file of
 * MANIFESTS in the commit. */
export async function packagesKey(
  container: CommandContainer,
  folder: string,
  repository: string,
  image: string,
): Promise<string | null | undefined> {
  const own = await runCommand(
    container,
    ["git", "grep", "--cached", "-qE", OWN_CODE, "--", ...["package.json", ".npmrc"].map(inEachFolder)],
    { cwd: folder, stderr: "combined", timeoutMs: TIMEOUT_MS },
  );
  if (own.code === 0) return null;
  // 1: no file has it.
  if (own.code !== 1) throw new Error(`git grep gave ${String(own.code)}: ${own.output}`);
  const files = await output(container, folder, ["git", "ls-files", "-s", "-z", "--", ...MANIFESTS.map(inEachFolder)]);
  const inputs = new TextEncoder().encode(JSON.stringify([image, files]));
  return `packages/${repository}/${hex(await crypto.subtle.digest("SHA-256", inputs))}.tar`;
}

/** A tar file in the Container. */
interface PackedFile {
  readonly path: string;
  /** In bytes. */
  readonly size: number;
  readonly sha256: string;
}

/** Makes the tar file of each node_modules folder that `npm ci` made in `folder`. Null when `npm ci` made no folder, or changed another file: the tar would not have it. */
export async function packPackages(
  container: CommandContainer,
  folder: string,
): Promise<PackedFile | null | undefined> {
  // Each entry is two letters of state, a space and a path. A new folder is one entry, with a / at its end.
  const status = await output(container, folder, ["git", "status", "--porcelain", "--ignored", "-z"]);
  const changed = status
    .split("\0")
    .filter((entry) => entry !== "")
    .map((entry) => entry.slice(3));
  if (changed.length === 0 || !changed.every((path) => /(^|\/)node_modules\/$/.test(path))) return null;
  await output(container, folder, ["tar", "-cf", TAR, "--", ...changed]);
  const size = Number(await output(container, folder, ["stat", "-c", "%s", TAR]));
  // The output is the hash, two spaces and the path.
  const sha256 = (await output(container, folder, ["sha256sum", TAR])).slice(0, 64);
  return { path: TAR, size, sha256 };
}

/** Unpacks the tar `archive` into `folder`. It throws when a byte is missing: tar can pass on a tar that is cut. */
export async function unpackPackages(
  container: CommandContainer,
  folder: string,
  archive: ReadableStream<Uint8Array>,
): Promise<void> {
  const tar = await container.exec(["tar", "-xf", "-"], {
    cwd: folder,
    stdin: "pipe",
    stderr: "combined",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (tar.stdin == null) throw new Error("the Container gave no input for the tar of the packages");
  const sent = await settled(archive.pipeTo(tar.stdin));
  // `npm ci` can run after this: tar must not write any more.
  if (sent._tag === "Left") tar.kill(SIGKILL);
  const { exitCode, stdout } = await tar.output();
  if (exitCode !== 0) throw new Error(`tar gave ${String(exitCode)}: ${new TextDecoder().decode(stdout)}`);
  if (sent._tag === "Left") throw new Error("the tar of the packages is cut", { cause: sent.left });
}

/** Sends the tar file to R2 at `key`. R2 keeps nothing when the stream has another size or another
 * SHA-256. When R2 has the key (a build at the same time), the first one stays. */
async function sendPackages(
  capabilities: Capabilities<BindingsCapability | WallClockCapability>,
  container: CommandContainer,
  file: PackedFile,
  key: string,
): Promise<void> {
  const started = capabilities.clock.wall();
  const stop = new AbortController();
  const cat = await container.exec(["cat", file.path], {
    stderr: "ignore",
    signal: AbortSignal.any([stop.signal, AbortSignal.timeout(TIMEOUT_MS)]),
  });
  if (cat.stdout == null) throw new Error("the Container gave no output for the tar of the packages");
  const { readable, writable } = new FixedLengthStream(file.size);
  const sent = settled(cat.stdout.pipeTo(writable, { signal: stop.signal }));
  const stored = await settled(
    capabilities.bindings.BUNDLES.put(key, readable, { sha256: file.sha256, ...ifAbsent() }),
  );
  // R2 did not read the stream to its end.
  if (stored._tag === "Left" || stored.right == null) stop.abort();
  await sent;
  if (stored._tag === "Left") throw stored.left;
  const ms = capabilities.clock.wall() - started;
  console.log(JSON.stringify({ message: "aula-cloud packages stored", key, bytes: file.size, ms }));
}

/** The packages of one build. */
export interface Packages {
  /** The archive in R2, or null when R2 has none. */
  readonly archive: ReadableStream<Uint8Array> | null | undefined;
  /** Unpacks the archive: false when it cannot. */
  unpack(archive: ReadableStream<Uint8Array>): Promise<boolean>;
  /** Packs what `npm ci` made, and starts to send it to R2. Dispose of the result: that waits for the end
   * of the upload, which needs the Container. */
  store(): Promise<AsyncDisposable>;
}

/** The packages of the commit in `folder`, or null when the build must not keep them. */
export async function packagesOf(
  capabilities: Capabilities<BindingsCapability | WallClockCapability>,
  container: CommandContainer,
  folder: string,
  repository: string,
  image: string,
): Promise<Packages | null | undefined> {
  /** The value of `running`, or null with its error in the log. */
  const logged = async <T>(doing: string, running: Promise<T>): Promise<T | null | undefined> => {
    const done = await settled(running);
    if (done._tag === "Right") return done.right;
    const error = done.left instanceof Error ? done.left.message : String(done.left);
    console.log(JSON.stringify({ message: "aula-cloud packages error", repository, doing, error }));
    return null;
  };
  const key = await logged("key", packagesKey(container, folder, repository, image));
  if (key == null) return null;
  const object = await logged("read", capabilities.bindings.BUNDLES.get(key));
  return {
    archive: object?.body,
    unpack: async (archive) =>
      (await logged(
        "unpack",
        unpackPackages(container, folder, archive).then(() => true),
      )) ?? false,
    store: async () => {
      const file = await logged("pack", packPackages(container, folder));
      const sent = file == null ? null : logged("store", sendPackages(capabilities, container, file, key));
      return {
        [Symbol.asyncDispose]: async () => {
          await sent;
        },
      };
    },
  };
}
