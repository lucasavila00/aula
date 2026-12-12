// One Python process for `aula tokens --language pt-BR`. eSpeak NG `pt-br` is not in the
// engine (the engine voice is `gmw/en`), so the line comes from phonemizer, the same call
// misaki 0.9.4 `EspeakG2P` makes. The entry point passes `spawn` and the Python path.

import { createInterface } from "node:readline";
import type { Readable } from "node:stream";

/** phonemizer 3.6 `EspeakBackend("pt-br")`, as misaki builds it. One JSON line in, one out. */
export const ESPEAK_PT_PROGRAM = `
import json, sys
try:
    import espeakng_loader
    from phonemizer.backend.espeak.wrapper import EspeakWrapper
    EspeakWrapper.set_library(espeakng_loader.get_library_path())
    EspeakWrapper.set_data_path(espeakng_loader.get_data_path())
    from phonemizer.backend import EspeakBackend
    backend = EspeakBackend(
        "pt-br",
        preserve_punctuation=True,
        with_stress=True,
        tie="^",
        language_switch="remove-flags",
    )
except Exception as error:
    sys.stdout.write(json.dumps({"error": "pt-BR tokens need phonemizer and espeakng-loader. Set AULA_PYTHON to a Python that has them. " + str(error)}) + "\\n")
    sys.stdout.flush()
    raise SystemExit(1)
for line in sys.stdin:
    line = line.strip()
    if not line:
        continue
    text = json.loads(line)["text"]
    raw = backend.phonemize([text])
    raw = raw[0] if raw else ""
    sys.stdout.write(json.dumps({"raw": raw}, ensure_ascii=False) + "\\n")
    sys.stdout.flush()
`;

/** A child with pipes. The entry point's `spawn` makes it. */
interface PipedChild {
  stdin: { write(chunk: string): void; end(): void } | null;
  stdout: Readable | null;
  stderr: Readable | null;
  on(event: "exit", listener: (code: number | null) => void): void;
  off(event: "exit", listener: (code: number | null) => void): void;
  kill(): void;
}

/** The `raw` field of one Python line, or the error the process wrote. */
function rawOf(value: unknown): string {
  if (typeof value !== "object" || value === null)
    throw new Error("eSpeak for pt-BR sent a line that is not an object");
  if ("error" in value && typeof value.error === "string") throw new Error(value.error);
  if ("raw" in value && typeof value.raw === "string") return value.raw;
  throw new Error("eSpeak for pt-BR sent a line with no raw phonemes");
}

/** The raw eSpeak line of one text, and a close for the end of the command. */
export interface PortugueseEspeak {
  phonemize(text: string): Promise<string>;
  close(): void;
}

/** Starts the Python process. `python` is `AULA_PYTHON` or `python3`. Texts run one at a time
 * on the one process. */
export function startPortugueseEspeak(
  python: string,
  spawnChild: (python: string, program: string) => PipedChild,
): PortugueseEspeak {
  const child = spawnChild(python, ESPEAK_PT_PROGRAM);
  const stdin = child.stdin;
  const stdout = child.stdout;
  if (stdin === null || stdout === null) throw new Error("eSpeak for pt-BR has no pipes");
  let stderr = "";
  child.stderr?.on("data", (chunk: { toString(): string }) => {
    stderr += chunk.toString();
  });
  const lines = createInterface({ input: stdout });
  let dead: string | undefined;
  child.on("exit", (code) => {
    dead = `eSpeak for pt-BR stopped (${String(code)}). ${stderr}`.trim();
  });
  // The tail is the last ask. A failure stays on that promise, which the caller awaits.
  let tail: Promise<unknown> = Promise.resolve();

  const nextLine = (): Promise<string> =>
    new Promise((resolve, reject) => {
      if (dead !== undefined) {
        reject(new Error(dead));
        return;
      }
      const onLine = (line: string) => {
        lines.off("line", onLine);
        child.off("exit", onExit);
        resolve(line);
      };
      const onExit = () => {
        lines.off("line", onLine);
        reject(new Error(dead ?? (stderr || "eSpeak for pt-BR stopped")));
      };
      lines.on("line", onLine);
      child.on("exit", onExit);
    });

  const ask = async (text: string): Promise<string> => {
    if (dead !== undefined) throw new Error(dead);
    const pending = nextLine();
    stdin.write(`${JSON.stringify({ text })}\n`);
    return rawOf(JSON.parse(await pending));
  };

  return {
    phonemize(text: string): Promise<string> {
      const turn = tail.then(() => ask(text));
      tail = turn;
      return turn;
    },
    close() {
      stdin.end();
      child.kill();
    },
  };
}
