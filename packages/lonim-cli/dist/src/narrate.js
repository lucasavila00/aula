// Narration of an English Markdown script with Kokoro v1.0 and the `bf_emma` voice, by the
// Python script `narration/narrate.py`, run with `uv run` (MLX on the GPU on Apple Silicon, ONNX Runtime's CPU
// provider elsewhere) as a child process. It writes `narration.wav`, `narration.mp3`,
// `narration.txt` and `narration.meta.json`. `startNarrator` keeps one such process to narrate
// single sections in any order (`lonim web`). The caller holds the host's heavy lock; the
// child is told so (LONIM_JOB_HEAVY) and does not wait for it.
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import { Parsers } from "./parsers.js";
import { status } from "./process.js";
/** The narration script's folder: a uv project (pyproject.toml, uv.lock) with narrate.py. */
const NARRATION = fileURLToPath(new URL("../narration", import.meta.url));
/** `uv run` arguments for narrate.py; uv makes the locked environment on first use. */
function uvArgs(script, rest, readings) {
    const args = [
        "run",
        "--quiet",
        "--locked",
        "--project",
        NARRATION,
        path.join(NARRATION, "narrate.py"),
        script,
        ...rest,
    ];
    if (readings !== null)
        args.push("--readings", readings);
    return args;
}
/** Narrates `script` into `destination` with the math readings in `readings`. A failure leaves
 * the previous outputs in place. Run from the repository root. */
export function narrate(capabilities, script, destination, readings) {
    const args = uvArgs(script, ["--destination", destination], readings);
    const env = { ...capabilities.env.variables, LONIM_JOB_HEAVY: String(capabilities.env.pid) };
    return new Promise((resolve, reject) => {
        const child = capabilities.spawn("uv", args, { env, stdio: "inherit" });
        child.on("error", (e) => {
            reject(new Error(`cannot run uv (narrate.py): ${e.message}`));
        });
        child.on("exit", (code, signal) => {
            if (code === 0)
                resolve();
            else
                reject(new Error(`narrate.py failed: ${status({ code, signal })}`));
        });
    });
}
/** Starts narrating `script` (math from `readings`) with `narrate.py --serve`, the
 * sections' samples passed through `folder`; resolves once the model is loaded. */
export async function startNarrator(capabilities, script, readings, folder) {
    const args = uvArgs(script, ["--serve", folder], readings);
    const env = { ...capabilities.env.variables, LONIM_JOB_HEAVY: String(capabilities.env.pid) };
    const child = capabilities.spawn("uv", args, { env, stdio: ["pipe", "pipe", "inherit"] });
    const lines = readline.createInterface({ input: child.stdout })[Symbol.asyncIterator]();
    const exit = new Promise((resolve) => {
        child.on("error", (e) => {
            resolve(`cannot run uv (narrate.py): ${e.message}`);
        });
        child.on("exit", (code, signal) => {
            resolve(`narrate.py failed: ${status({ code, signal })}`);
        });
    });
    // Passes the child's output lines on until `wanted` picks one.
    const read = async (wanted) => {
        for (;;) {
            const next = await lines.next();
            if (next.done === true)
                throw new Error(await exit);
            const found = wanted(next.value);
            if (found !== undefined)
                return found;
            capabilities.log.out(next.value);
        }
    };
    await read((line) => (line === "ready" ? true : undefined));
    return {
        async section(index) {
            if (!child.stdin.writable)
                throw new Error("the narrator is closed");
            child.stdin.write(`${String(index)}\n`);
            const text = await read((line) => (line.startsWith("section ") ? line.slice("section ".length) : undefined));
            let event;
            try {
                event = JSON.parse(text);
            }
            catch (e) {
                throw new Error(`bad section event: ${e instanceof Error ? e.message : String(e)}`, { cause: e });
            }
            const parsed = Parsers.SectionEvent.parse(event);
            const bytes = await capabilities.fs.readFile(parsed.samples);
            await capabilities.fs.rm(parsed.samples, { force: true });
            const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
            const samples = new Float32Array(Math.floor(bytes.byteLength / 4));
            for (let i = 0; i < samples.length; i++)
                samples[i] = view.getFloat32(i * 4, true);
            return { meta: parsed.meta, samples };
        },
        async close() {
            child.stdin.end();
            if (child.exitCode === null && child.signalCode === null)
                await exit;
            await capabilities.fs.rm(folder, { recursive: true, force: true });
        },
    };
}
