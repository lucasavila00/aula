// The aula program in the Container of a build (contract 1, "The program"). The npm package of aula says
// in its package.json that it runs the program `aula-<version>` of PATH. The image does not have it: each
// repository has its own version of aula. So the Worker gets it from the GitHub release of the version,
// and writes it into the Container, which has no Internet. The Worker checks the SHA-256: it reads both
// files of the release itself, and the code of the repository has no part in it.

import type { Capabilities } from "@beff/diy";
import { type Either, settled } from "aula-engine/errors";

import type { FetchCapability } from "./capabilities.ts";
import { type CommandContainer, runCommand } from "./container.ts";
import { hex } from "./hosted.ts";
import { Refusal } from "./tar.ts";

/** The files of the releases of aula. */
const RELEASES = "https://github.com/lucasavila00/aula/releases/download";
/** The longest the copy of the program may take. */
const COPY_TIMEOUT_MS = 90_000;
/** The archive in the Container, and the folder of its PATH that gets the program. */
const ARCHIVE = "/tmp/aula-program.tar.gz";
const FOLDER = "/usr/local/bin";

/** The file `name` of the release of aula `version`, or why the release does not have it. */
async function releaseFile(
  capabilities: Capabilities<FetchCapability>,
  version: string,
  name: string,
  signal: AbortSignal,
): Promise<Either<Refusal, ReadableStream<Uint8Array>>> {
  const url = `${RELEASES}/v${version}/${name}`;
  const answer = await capabilities.http(url, { signal });
  if (answer.ok && answer.body != null) return { _tag: "Right", right: answer.body };
  await answer.body?.cancel();
  if (answer.status !== 404) throw new Error(`${url} gave ${String(answer.status)}`);
  return { _tag: "Left", left: new Refusal(502, `aula ${version} has no program: ${url} gave 404`) };
}

/** Puts the program of aula `version` (an `x.y.z`) on the PATH of `container`. `Left` with why the
 * release does not give it. */
export async function installProgram(
  capabilities: Capabilities<FetchCapability>,
  container: CommandContainer,
  version: string,
): Promise<Either<Refusal, null>> {
  const signal = AbortSignal.timeout(COPY_TIMEOUT_MS);
  const program = `aula-${version}`;
  const name = `${program}-linux-x64.tar.gz`;
  const sums = await releaseFile(capabilities, version, "SHA256SUMS", signal);
  if (sums._tag === "Left") return sums;
  const wanted = (await new Response(sums.right).text())
    .split("\n")
    .map((line) => /^([0-9a-f]{64}) [ *](.+)$/.exec(line))
    .find((line) => line?.[2] === name)?.[1];
  if (wanted == null) return { _tag: "Left", left: new Refusal(502, `SHA256SUMS of aula ${version} has no ${name}`) };
  const archive = await releaseFile(capabilities, version, name, signal);
  if (archive._tag === "Left") return archive;

  const digest = new crypto.DigestStream("SHA-256");
  const hashed = settled(digest.digest);
  const hash = digest.getWriter();
  const stdin = archive.right.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      async transform(bytes, controller) {
        await hash.write(bytes);
        controller.enqueue(bytes);
      },
      flush: () => hash.close(),
    }),
  );
  const run = async (cmd: readonly string[], given: ReadableStream<Uint8Array> | null | undefined): Promise<void> => {
    const ran = await runCommand(container, cmd, { stderr: "combined", stdin: given, timeoutMs: COPY_TIMEOUT_MS });
    if (ran.code !== 0) throw new Error(`the Container could not get ${name}:\n${ran.output.trim()}`);
  };
  await run(["dd", `of=${ARCHIVE}`, "bs=1M"], stdin);
  const got = await hashed;
  if (got._tag === "Left") throw got.left;
  if (hex(got.right) !== wanted) {
    return {
      _tag: "Left",
      left: new Refusal(502, `${name} of the release of aula ${version} does not have its SHA-256`),
    };
  }
  await run(["tar", "-xzf", ARCHIVE, "-C", FOLDER, program], null);
  return { _tag: "Right", right: null };
}
