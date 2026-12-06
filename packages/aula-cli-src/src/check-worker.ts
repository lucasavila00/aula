#!/usr/bin/env node
// Long-lived playlist check worker: loads the engine and narrator once, then runs one project
// check per JSON line on stdin. Protocol: check-worker-protocol.ts. Stdout is protocol only;
// check text is returned in result messages. Stderr is for worker faults the parent forwards.

import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { Capabilities } from "@beff/diy";
import { initG2p, loadEngine, loadTex } from "@beff/aula-core/run";
import { processRunStorage, runStorageCapabilities } from "@beff/aula-narration";

import type {
  ClockCapability,
  EnvCapability,
  FsCapability,
  LogCapability,
  NarratorCapability,
  SpawnCapability,
} from "./capabilities.ts";
import { createAulaVoice } from "./aula-voice.ts";
import { check } from "./commands.ts";
import { encodeMessage, parseParentMessage, type WorkerMessage } from "./check-worker-protocol.ts";
import { diagnosticsOf, printDiagnostics } from "./problems.ts";
import { host, loadProject } from "./project.ts";

process.stdout.on("error", (e: NodeJS.ErrnoException) => {
  if (e.code !== "EPIPE") throw e;
});

const base = Capabilities.create<ClockCapability | EnvCapability | FsCapability | LogCapability | SpawnCapability>({
  clock: { now: () => performance.now(), timeout: (seconds) => AbortSignal.timeout(Math.ceil(seconds * 1000)) },
  env: { variables: process.env, temp: os.tmpdir(), parallelism: 1 },
  fs: { ...fs, existsSync, statSync, readFileSync },
  log: {
    out: () => undefined,
    write: () => undefined,
    err: (line) => process.stderr.write(`${line}\n`),
  },
  spawn,
});

const models = path.join(os.homedir(), ".cache/aula/models");
const narrator = createAulaVoice(base, fetch, models);
const capabilities = Capabilities.extend(base, Capabilities.create<NarratorCapability>({ narrator }));

/** Sends one protocol message on stdout. */
function send(message: WorkerMessage): void {
  process.stdout.write(encodeMessage(message));
}

/** Current RSS of this worker, in bytes. */
function rssBytes(): number {
  return process.memoryUsage().rss;
}

/** Runs one check job: loads the project folder and captures stdout lines. */
async function runCheck(job: {
  cwd: string;
  projectFolder: string;
  json: boolean;
  includeDrafts: boolean;
}): Promise<{ ok: boolean; lines: string[] }> {
  const lines: string[] = [];
  const nested = Capabilities.extend(
    capabilities,
    Capabilities.create<LogCapability>({
      log: {
        out: (line) => void lines.push(line),
        write: (text) => void lines.push(text),
        err: () => undefined,
      },
    }),
  );
  const project = await loadProject(nested, job.cwd, job.projectFolder, []);
  if (project.draft && !job.includeDrafts) {
    throw new Error("check worker received a draft without includeDrafts");
  }
  const ok = await check(nested, job.cwd, project, [], job.json);
  return { ok, lines };
}

/** Loads the engine, G2P, MathJax and narrator weights once before the first job. */
async function warm(): Promise<void> {
  await loadEngine();
  await initG2p();
  await loadTex();
  // First narrator use loads the weight file and keeps it for later jobs.
  // Same diy runStorage bag as `clock` / `clockWithUnclear` in aula-project.
  await narrator.tryTime(runStorageCapabilities(processRunStorage), ["warm"]);
}

await warm();
send({ kind: "ready" });

const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
for await (const raw of input) {
  if (raw === "") continue;
  const message = parseParentMessage(raw);
  if (message === undefined) {
    process.stderr.write(`check worker: bad parent message\n`);
    continue;
  }
  if (message.kind === "shutdown") break;
  try {
    const ran = await runCheck(message);
    send({ kind: "result", id: message.id, ok: ran.ok, lines: ran.lines, rss: rssBytes() });
  } catch (error: unknown) {
    const text: string[] = [];
    const sink = Capabilities.extend(
      capabilities,
      Capabilities.create<LogCapability>({
        log: {
          out: (part) => void text.push(part),
          write: (chunk) => void text.push(chunk),
          err: () => undefined,
        },
      }),
    );
    await printDiagnostics(sink, message.cwd, diagnosticsOf(error, host(capabilities, message.cwd)), (part) =>
      text.push(part.trimEnd()),
    );
    const fallback = error instanceof Error ? error.message : String(error);
    send({
      kind: "fail",
      id: message.id,
      message: text.length > 0 ? text.join("\n") : fallback,
      rss: rssBytes(),
    });
  }
}
