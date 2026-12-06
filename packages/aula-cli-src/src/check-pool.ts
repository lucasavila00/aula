// A pool of long-lived check worker processes for playlist `aula check`.
// Each worker loads the engine and weights once, then runs many projects. The parent sends typed
// JSON jobs on stdin and reads typed JSON results on stdout (check-worker-protocol.ts).

import type { ChildProcess } from "node:child_process";
import { createInterface, type Interface } from "node:readline";
import { fileURLToPath } from "node:url";

import type { Capabilities } from "@beff/diy";

import type { LogCapability, SpawnCapability } from "./capabilities.ts";
import { encodeMessage, parseWorkerMessage, type CheckJob, type WorkerMessage } from "./check-worker-protocol.ts";

/** The worker entry (source in a checkout, compiled file in the npm package). */
export const CHECK_WORKER = fileURLToPath(
  new URL(import.meta.url.endsWith(".ts") ? "check-worker.ts" : "check-worker.js", import.meta.url),
);

/** Recycle a worker after a job when its RSS is at or above this many bytes (1 GiB).
 * Today's 4-child peak is about 2 GiB; one warm worker holds about 350 MiB after load. */
export const CHECK_WORKER_RSS_CAP = 1024 * 1024 * 1024;

/** One project's check result, as `checkRoot` prints it. */
export interface CheckPoolResult {
  readonly ok: boolean;
  readonly lines: readonly string[];
}

/** One running worker and its pending reply. */
interface Slot {
  child: ChildProcess;
  stdout: Interface;
  /** True while warming or running a job. */
  busy: boolean;
  nextId: number;
  pending:
    | {
        id: number;
        resolve: (value: CheckPoolResult & { rss: number }) => void;
      }
    | undefined;
}

/** Starts `size` workers, runs jobs on free workers, and recycles a worker when RSS is high. */
export class CheckPool {
  readonly #capabilities: Capabilities<LogCapability | SpawnCapability>;
  readonly #node: string;
  readonly #slots: Slot[] = [];
  readonly #waiters: Array<() => void> = [];
  #closed = false;

  constructor(capabilities: Capabilities<LogCapability | SpawnCapability>, node: string, size: number) {
    this.#capabilities = capabilities;
    this.#node = node;
    for (let i = 0; i < Math.max(1, size); i++) this.#slots.push(this.#spawn());
  }

  /** Runs one project check on a free worker. Never throws: a crash becomes `ok: false`. */
  async check(job: {
    cwd: string;
    projectFolder: string;
    json: boolean;
    includeDrafts: boolean;
    label: string;
  }): Promise<CheckPoolResult> {
    const slot = await this.#acquire();
    const id = slot.nextId++;
    const request: CheckJob = {
      kind: "check",
      id,
      cwd: job.cwd,
      projectFolder: job.projectFolder,
      json: job.json,
      includeDrafts: job.includeDrafts,
    };
    const ran = await new Promise<CheckPoolResult & { rss: number }>((resolve) => {
      slot.pending = { id, resolve };
      const stdin = slot.child.stdin;
      if (stdin === null) {
        slot.pending = undefined;
        resolve({
          ok: false,
          lines: [`error: check of ${job.label} failed (check worker has no stdin)`],
          rss: 0,
        });
        return;
      }
      stdin.write(encodeMessage(request), (error) => {
        if (error !== null && error !== undefined) {
          slot.pending = undefined;
          resolve({
            ok: false,
            lines: [`error: check of ${job.label} failed (cannot write to check worker: ${error.message})`],
            rss: 0,
          });
        }
      });
    });
    if (ran.rss >= CHECK_WORKER_RSS_CAP) {
      this.#replace(slot);
      return { ok: ran.ok, lines: ran.lines };
    }
    slot.busy = false;
    this.#release();
    return { ok: ran.ok, lines: ran.lines };
  }

  /** Stops every worker. */
  async close(): Promise<void> {
    this.#closed = true;
    await Promise.all(this.#slots.map((slot) => this.#stop(slot)));
    this.#slots.length = 0;
  }

  /** Starts one worker and waits until it sends `ready`. */
  #spawn(): Slot {
    const child = this.#capabilities.spawn(this.#node, [CHECK_WORKER], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    const stdout = createInterface({ input: child.stdout, crlfDelay: Infinity });
    const slot: Slot = { child, stdout, busy: true, nextId: 1, pending: undefined };

    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      for (const part of chunk.split("\n")) {
        if (part !== "") this.#capabilities.log.err(part);
      }
    });

    child.on("error", (error) => {
      const pending = slot.pending;
      slot.pending = undefined;
      pending?.resolve({
        ok: false,
        lines: [`error: cannot run check worker: ${error.message}`],
        rss: 0,
      });
    });

    child.on("close", (code, signal) => {
      stdout.close();
      const pending = slot.pending;
      slot.pending = undefined;
      if (pending !== undefined) {
        const why = signal !== null ? `signal ${signal}` : `exit ${String(code)}`;
        pending.resolve({
          ok: false,
          lines: [`error: check worker crashed (${why})`],
          rss: 0,
        });
        this.#replace(slot);
        return;
      }
      if (!this.#closed && this.#slots.includes(slot)) this.#replace(slot);
    });

    let ready = false;
    stdout.on("line", (text) => {
      const message = parseWorkerMessage(text);
      if (message === undefined) {
        this.#capabilities.log.err(`check worker: bad message: ${text}`);
        return;
      }
      if (message.kind === "ready") {
        if (ready) return;
        ready = true;
        slot.busy = false;
        this.#release();
        return;
      }
      this.#onMessage(slot, message);
    });

    return slot;
  }

  /** Handles one protocol message for an in-flight job. */
  #onMessage(slot: Slot, message: Exclude<WorkerMessage, { kind: "ready" }>): void {
    const pending = slot.pending;
    if (pending === undefined || pending.id !== message.id) {
      this.#capabilities.log.err(`check worker: unexpected ${message.kind} message`);
      return;
    }
    slot.pending = undefined;
    if (message.kind === "result") {
      pending.resolve({ ok: message.ok, lines: message.lines, rss: message.rss });
      return;
    }
    pending.resolve({ ok: false, lines: message.message.split("\n"), rss: message.rss });
  }

  /** Waits for a free slot. */
  #acquire(): Promise<Slot> {
    return new Promise((resolve, reject) => {
      const tryTake = (): void => {
        if (this.#closed) {
          reject(new Error("check worker pool is closed"));
          return;
        }
        const free = this.#slots.find((entry) => !entry.busy && entry.pending === undefined);
        if (free !== undefined) {
          free.busy = true;
          resolve(free);
          return;
        }
        this.#waiters.push(tryTake);
      };
      tryTake();
    });
  }

  /** Wakes one waiter after a slot becomes free. */
  #release(): void {
    const next = this.#waiters.shift();
    next?.();
  }

  /** Stops `slot` and starts a fresh worker in its place. */
  #replace(slot: Slot): void {
    const index = this.#slots.indexOf(slot);
    if (index < 0) return;
    const fresh = this.#spawn();
    this.#slots[index] = fresh;
    void this.#stop(slot);
  }

  /** Asks `slot` to exit, or kills it. */
  #stop(slot: Slot): Promise<void> {
    return new Promise((resolve) => {
      if (slot.child.exitCode !== null || slot.child.signalCode !== null) {
        resolve();
        return;
      }
      slot.child.once("close", () => resolve());
      const stdin = slot.child.stdin;
      if (stdin !== null && !stdin.destroyed && slot.pending === undefined) {
        stdin.end(encodeMessage({ kind: "shutdown", id: slot.nextId++ }));
      } else {
        slot.child.kill("SIGTERM");
      }
      setTimeout(() => {
        if (slot.child.exitCode === null && slot.child.signalCode === null) slot.child.kill("SIGKILL");
      }, 5_000).unref();
    });
  }
}
