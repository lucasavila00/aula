// The native tool `lonim-render` (crates/lonim-render): Lottie to MP4 and PNG with velato
// on vello_cpu, contact sheets, and the process locks (flock on the same files as the Python
// tools). `createNative` gives the "native" and "locks" services; each builds the tool first,
// once.
import { createRequire } from "node:module";
import { Socket } from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Parsers } from "./parsers.js";
import { run, status } from "./process.js";
/** The checkout of this package: the tool builds and runs there (lock paths are relative to it). */
const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
/** The prebuilt tool of this platform's npm package (`@beff/lonim-render-<platform>-<arch>`, an
 * optional dependency), or null in a checkout, where Cargo builds it. */
function prebuilt() {
    try {
        return createRequire(import.meta.url).resolve(`@beff/lonim-render-${os.platform()}-${os.arch()}/bin/lonim-render`);
    }
    catch {
        return null;
    }
}
const PREBUILT = prebuilt();
const BINARY = PREBUILT ?? path.join(ROOT, "target", "release", "lonim-render");
/** Where the tool runs: the checkout, or the working directory of an installed package. */
const CWD = PREBUILT === null ? ROOT : undefined;
/** The native tool and its locks, for one process. */
export function createNative(capabilities) {
    let built = null;
    const ensure = () => {
        if (PREBUILT !== null)
            return Promise.resolve();
        built ??= run(capabilities, "cargo", ["build", "--release", "--locked", "-q", "-p", "lonim-render"], {
            cwd: ROOT,
        }).then((ran) => {
            if (ran.stderr)
                capabilities.log.err(ran.stderr.trimEnd());
            if (ran.code !== 0)
                throw new Error(`cargo build -p lonim-render failed (${status(ran)})`);
        });
        return built;
    };
    // Runs the tool to completion: its stdout, or its one-line error.
    const tool = async (args) => {
        await ensure();
        const ran = await run(capabilities, BINARY, args.map(String), CWD === undefined ? {} : { cwd: CWD });
        if (ran.code !== 0)
            throw new Error(ran.stderr.trim() || `lonim-render ${String(args[0])} failed (${status(ran)})`);
        return ran.stdout;
    };
    // Starts `lonim-render lock ...`: resolves with the child once it prints "locked". Its stdin
    // is a pipe: the lock goes when the pipe closes, also when Node exits for any reason.
    const lockChild = async (args, onLine = () => undefined) => {
        await ensure();
        return new Promise((resolve, reject) => {
            const child = capabilities.spawn(BINARY, args, {
                ...(CWD === undefined ? {} : { cwd: CWD }),
                stdio: ["pipe", "pipe", "pipe"],
            });
            let err = "";
            let pending = "";
            child.stderr.setEncoding("utf8");
            child.stderr.on("data", (d) => {
                err += d;
                pending += d;
                const lines = pending.split("\n");
                pending = lines.pop() ?? "";
                for (const line of lines)
                    onLine(line);
            });
            child.stdout.setEncoding("utf8");
            child.stdout.on("data", (d) => {
                if (!d.includes("locked"))
                    return;
                // Held: the child no longer keeps Node alive; it lives as long as the pipe.
                child.unref();
                for (const pipe of [child.stdin, child.stdout, child.stderr])
                    if (pipe instanceof Socket)
                        pipe.unref();
                resolve(child);
            });
            child.on("error", reject);
            child.on("exit", (code, signal) => {
                reject(new Error(err.trim() || `lonim-render ${args.join(" ")} exited (${status({ code, signal })})`));
            });
        });
    };
    // Ends a lock child; resolves when it has exited (the file lock is free). The ref makes the
    // exit event arrive even at process end.
    const unlock = (child) => new Promise((resolve) => {
        if (child.exitCode !== null || child.signalCode !== null) {
            resolve();
            return;
        }
        child.ref();
        child.once("exit", () => {
            resolve();
        });
        child.stdin.end();
    });
    // The heavy lock is shared inside this process: one child, held while any holder remains.
    const heavy = {
        count: 0,
        child: null,
        waiting: false,
        waiters: new Set(),
        closing: Promise.resolve(),
    };
    return {
        native: {
            ensure,
            async renderVideo(lottiePath, out, fps, range) {
                const text = await tool(["video", lottiePath, out, fps, ...(range ?? [])]);
                return Parsers.NativeVideoReport.parse(JSON.parse(text));
            },
            async renderPng(lottiePath, frame, out) {
                await tool(["png", lottiePath, frame, out]);
            },
            async sheets(paths, folder, cols, rows) {
                if (paths.length === 0)
                    return [];
                const out = await tool(["sheet", cols, rows, folder, ...paths]);
                return out.split("\n").filter(Boolean);
            },
        },
        locks: {
            async heavy({ onWait }) {
                heavy.count += 1;
                if (onWait) {
                    if (heavy.waiting)
                        onWait();
                    else
                        heavy.waiters.add(onWait);
                }
                let child;
                try {
                    child = heavy.child ??= heavy.closing.then(() => lockChild(["lock", "heavy"], (line) => {
                        capabilities.log.err(line);
                        if (!line.startsWith("Waiting for lock 'heavy'"))
                            return;
                        heavy.waiting = true;
                        for (const f of heavy.waiters)
                            f();
                        heavy.waiters.clear();
                    }));
                    await child;
                }
                catch (e) {
                    heavy.count -= 1;
                    heavy.child = null;
                    throw e;
                }
                finally {
                    if (onWait)
                        heavy.waiters.delete(onWait);
                }
                let released = false;
                return async () => {
                    if (released)
                        return;
                    released = true;
                    heavy.count -= 1;
                    if (heavy.count > 0)
                        return;
                    heavy.child = null;
                    heavy.waiting = false;
                    heavy.closing = child.then(unlock);
                    await heavy.closing;
                };
            },
            async recipe(slug) {
                const child = await lockChild(["lock", "recipe", slug]);
                let released = null;
                return () => (released ??= unlock(child));
            },
        },
    };
}
