// Kokoro v1.0 for the CLI: the narrator of `@beff/aula-narration/node`, with the effects of the
// CLI. The model files, the model call on the CPU, the clock and the protocol of the MLX runner
// are in the core; this module has only the I/O:
// - the files and the download (the `fs` capability, `fetch`), and the line that names a download;
// - on Apple Silicon, the MLX runner: the Python script `narration/kokoro_mlx.py` (run with
//   `uv run`, kept open for the life of the process) in a child process. MLX is approximately 5.7
//   times faster than the CPU.

import { Socket } from "node:net";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

import type { Capabilities } from "@beff/diy";
import type { Infer, Narrator, TokenBatch } from "@beff/aula-narration";
import {
  type Backend,
  createKokoro as kokoro,
  type Fetch,
  kokoroTokens,
  type MlxProtocol,
} from "@beff/aula-narration/node";

import type { FsCapability, LogCapability, SpawnCapability } from "./capabilities.ts";
import { PACKAGE } from "./package.ts";
import { Parsers } from "./parsers.ts";
import { status } from "./process.ts";

/** The MLX runner's folder: a uv project (pyproject.toml, uv.lock) with kokoro_mlx.py. */
const NARRATION = fileURLToPath(new URL("narration", PACKAGE));

/** The model on MLX: `kokoro_mlx.py` in a child process, its weights in `folder`. The child does not
 * keep this process alive while it waits for a request; it ends when this process ends. */
async function mlxInfer(
  capabilities: Capabilities<SpawnCapability>,
  protocol: MlxProtocol,
  folder: string,
): Promise<Infer> {
  const args = ["run", "--quiet", "--locked", "--project", NARRATION, path.join(NARRATION, "kokoro_mlx.py"), folder];
  const child = capabilities.spawn("uv", args, { stdio: ["pipe", "pipe", "inherit"] });
  const lines = readline.createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const exit = new Promise<string>((resolve) => {
    child.on("error", (e) => {
      resolve(`cannot run uv (narration/kokoro_mlx.py): ${e.message}`);
    });
    child.on("exit", (code, signal) => {
      resolve(`narration/kokoro_mlx.py stopped: ${status({ code, signal })}`);
    });
  });
  // Keeps this process alive only while it waits for the child. The pipes are sockets.
  const pipes = [child.stdin, child.stdout].filter((pipe) => pipe instanceof Socket);
  const waiting = async <T>(f: () => Promise<T>): Promise<T> => {
    child.ref();
    for (const pipe of pipes) pipe.ref();
    try {
      return await f();
    } finally {
      child.unref();
      for (const pipe of pipes) pipe.unref();
    }
  };
  const line = async (): Promise<string> => {
    const next = await lines.next();
    if (next.done === true) throw new Error(await exit);
    return next.value;
  };
  await waiting(async () => {
    const ready = await line();
    if (ready !== "ready") throw new Error(`narration/kokoro_mlx.py: expected "ready", got ${JSON.stringify(ready)}`);
  });
  return (ids, style, speed) =>
    waiting(async () => {
      child.stdin.write(`${protocol.request(ids, style, speed)}\n`);
      return protocol.answer(await line());
    });
}

/** Kokoro on `backend`, with its model files in `models/`. Its clock is the duration predictor
 * on the CPU, on every backend. */
export function createKokoro(
  capabilities: Capabilities<FsCapability | LogCapability | SpawnCapability>,
  fetch: Fetch,
  models: string,
  backend: Backend,
): Narrator {
  return kokoro(capabilities, {
    fetch,
    models,
    backend,
    mlx: (protocol, folder) => mlxInfer(capabilities, protocol, folder),
    tokenizer: (json) => Parsers.KokoroTokenizer.parse(json),
    downloading: (file) => {
      capabilities.log.err(`Downloading ${file} of Kokoro v1.0`);
    },
  });
}

/** Kokoro's text path with no model, for `aula tokens`: the token ids of each model run of a
 * text. Only `tokenizer.json` of the model is read (downloaded into `models/` on first use). */
export function createKokoroTokens(
  capabilities: Capabilities<FsCapability | LogCapability>,
  fetch: Fetch,
  models: string,
): Promise<(text: string) => Promise<TokenBatch[]>> {
  return kokoroTokens(capabilities, {
    fetch,
    models,
    tokenizer: (json) => Parsers.KokoroTokenizer.parse(json),
    downloading: (file) => {
      capabilities.log.err(`Downloading ${file} of Kokoro v1.0`);
    },
  });
}
