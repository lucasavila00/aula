// `aula export --host-url` with a real HTTP server as the host (contract 1): the host gives the
// finished cues and keeps the video of each chapter.
import type { ClockCapability, HttpCapability, LogCapability } from "aula-engine/capability";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import * as fs from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";

import {
  AulaChapter,
  AulaThumbnail,
  AulaVideo,
  m,
  paragraph,
  type ResolvedVideo,
  say,
  show,
  videoRun,
} from "@beff/aula";
import { nodeEngine } from "@beff/aula/node";
import { Capabilities } from "@beff/diy";
import {
  type AssetsCapability,
  getEngine,
  narrationScript,
  nodeHost,
  type RunStorageCapability,
  type TexCapability,
} from "aula-engine";
import type { SpawnCapability } from "aula-project/node";
import { texts } from "aula-video";
import { getCueBuildMemoized, type NarratorCapability } from "aula-voice";
import type { FsCapability } from "aula-voice/node";
import { expect, test } from "vitest";

import type { DrawCapability, EnvCapability, ThreadCapability } from "../src/capabilities.ts";
import { ffmpeg } from "../src/media.ts";
import { run as runCommand } from "../src/run.ts";
import { collectingLog, fakeNarrator, oneNarrator, testFs } from "./fixtures/capabilities.ts";
import { stillClock } from "./fixtures/clock.ts";
import { theme } from "./fixtures/errors/theme.ts";
import { testDrawing } from "./fixtures/drawing.ts";
import { threads } from "./fixtures/test-pool.ts";
import { lazy, resolvedVideo } from "./test-inputs.ts";

/** The root bag of a test. */
const tested = await nodeEngine();

const VOICE = "cloud-test/voice";

/** The host: its finished cues, its kept chapters and the requests that it got. */
interface TestHost extends AsyncDisposable {
  url: string;
  cues: Map<string, Uint8Array>;
  chapters: Map<string, Uint8Array>;
  requests: string[];
}

/** Starts a host with no cue and no chapter on a free port of this machine. */
async function startHost(): Promise<TestHost> {
  const cues: TestHost["cues"] = new Map();
  const chapters: TestHost["chapters"] = new Map();
  const requests: string[] = [];
  const server = http.createServer((request, response) => {
    const [, kind = "", hash = ""] = (request.url ?? "").split("/");
    requests.push(`${request.method ?? ""} ${kind}`);
    const kept = kind === "aula-cue" ? cues : chapters;
    if (request.method === "PUT") {
      const parts: Uint8Array[] = [];
      request.on("data", (part: Uint8Array) => parts.push(part));
      request.on("end", () => {
        kept.set(hash, Buffer.concat(parts));
        response.writeHead(204).end();
      });
      return;
    }
    const found = kept.get(hash);
    if (found == null) response.writeHead(404).end("not found");
    else response.writeHead(200).end(found);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the address of a server that listens on a port
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${String(port)}`,
    cues,
    chapters,
    requests,
    [Symbol.asyncDispose]: async () => {
      server.closeAllConnections();
      server.close();
      await once(server, "close");
    },
  };
}

/** A chapter that says `text` and shows a square of side `side`. */
const chapter = (id: string, text: ReturnType<typeof say>, side: number) =>
  AulaChapter({
    id,
    heading: say`One`,
    metaphor: "a tile",
    camera: "push-in",
    timeline: () => [
      paragraph({}, {}),
      text,
      show`a square comes in``25%`((s) => {
        s.play(m.FadeIn(m.Square({ sideLength: side })));
      }),
    ],
  });

/** A video of two chapters that a cloud voice speaks: the first chapter says `first`. */
function videoOf(first: ReturnType<typeof say>): Promise<ResolvedVideo> {
  return resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "export-host",
      music: false,
      title: say`Go.`,
      theme: { ...theme, narration: { narrator: VOICE } },
      chapters: [lazy(chapter("first", first, 2)), lazy(chapter("second", say`Go again.`, 3))],
    }),
  );
}

type Used =
  | AssetsCapability
  | ClockCapability
  | DrawCapability
  | EnvCapability
  | FsCapability
  | HttpCapability
  | LogCapability
  | NarratorCapability
  | RunStorageCapability
  | SpawnCapability
  | TexCapability
  | ThreadCapability;

/** The capabilities of an export in `temp`. Its narrator gives the clock of the check, and no speech. */
const capabilitiesOf = (temp: string, out: string[]): Capabilities<Used> =>
  Capabilities.create<Used>({
    ...tested,
    clock: stillClock,
    draw: testDrawing,
    env: { variables: {}, temp, cores: 2, freeMemory: () => Number.POSITIVE_INFINITY },
    fs: testFs,
    http: (url, init) =>
      fetch(url, {
        ...(init?.headers == null ? {} : { headers: init.headers }),
        ...(init?.method == null ? {} : { method: init.method }),
        ...(init?.body == null ? {} : { body: init.body }),
      }),
    log: collectingLog(out, out),
    narrator: oneNarrator({
      ...fakeNarrator(6000),
      speak: () => Promise.reject(new Error("an export with a host makes no speech")),
    }),
    spawn,
    ...threads(),
  });

/** Puts the finished cue of each sentence of `video` in `host`, by the hash of contract 1: a tone.
 * The length of a cue is not a whole number of frames. */
async function narrated(host: TestHost, video: ResolvedVideo): Promise<void> {
  const { tts } = getEngine(tested);
  const build = await getCueBuildMemoized(tested);
  const speech = fakeNarrator(6007);
  for (const cue of narrationScript(tested, video, texts(video, nodeHost(tested))).flat()) {
    const { plain, sentencePause, words } = cue;
    const key = { build, language: video.language, plain, sentencePause, sentences: [...cue.sentences], words };
    const hash = createHash("sha256")
      .update(JSON.stringify({ key, voice: VOICE }))
      .digest("hex");
    const { samples: flat, words: starts, sentences, sounds } = await speech.speak(words, cue);
    const samples = flat.map((_, i) => 0.5 * Math.sin(i / 10));
    const clock = {
      samples: samples.length,
      words: starts,
      sentences: sentences,
      sounds: sounds,
    };
    host.cues.set(hash, tts.finishedCue({ samples, clock }));
  }
}

/** The MD5 of the decoded picture of `file`: ffmpeg gives an error when it does not decode. */
const pictureOf = (capabilities: Capabilities<SpawnCapability>, file: string): Promise<string> =>
  ffmpeg(capabilities, ["-xerror", "-i", file, "-map", "0:v:0", "-f", "md5", "-"]);

/** True when ffmpeg is on the PATH. */
const media = ["ffmpeg"].every((tool) => spawnSync(tool, ["-version"]).error == null);

test.skipIf(!media && process.env["CI"] == null)(
  "export --host-url: the speech and the kept chapters are of the host, and a change of one chapter draws only that chapter",
  { timeout: 120_000 },
  async () => {
    await using _opened = await videoRun(await nodeEngine());
    await using temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-export-host-"));
    await using host = await startHost();
    const capabilities = capabilitiesOf(temp.path, []);
    const exported = async (video: ResolvedVideo, name: string): Promise<string> => {
      host.requests.length = 0;
      const values = new Map<string, number | string>([
        ["--host-url", `${host.url}/`],
        ["--fps", 30],
      ]);
      expect(await runCommand(capabilities, temp.path, temp.path, "export", video, [name], new Set(), values)).toBe(
        true,
      );
      return path.join(temp.path, name);
    };
    const drawn = (): number => host.requests.filter((request) => request === "PUT chapter").length;

    const video = await videoOf(say`Go.`);
    await narrated(host, video);
    const first = await exported(video, "first.mp4");
    // The title card and the two chapters.
    expect(drawn()).toBe(3);
    // The tone of the cues of the host: the narrator of the test gives no speech.
    const raw = path.join(temp.path, "audio.f32");
    await ffmpeg(capabilities, ["-i", first, "-map", "0:a:0", "-f", "f32le", raw]);
    const audio = new Float32Array(new Uint8Array(await fs.readFile(raw)).buffer);
    expect(audio.filter((sample) => sample > 0.1).length).toBeGreaterThan(10_000);

    const second = await exported(video, "second.mp4");
    expect(drawn()).toBe(0);
    expect(await pictureOf(capabilities, second)).toBe(await pictureOf(capabilities, first));

    // The first chapter is longer, so the second one starts later: its file is still the kept one.
    const changed = await videoOf(say`Go now, and stay.`);
    await narrated(host, changed);
    const third = await exported(changed, "third.mp4");
    expect(drawn()).toBe(1);
    // The picture of kept and new chapters is the picture of an export that draws them all.
    host.chapters.clear();
    const whole = await exported(changed, "whole.mp4");
    expect(drawn()).toBe(3);
    expect(await pictureOf(capabilities, third)).toBe(await pictureOf(capabilities, whole));
  },
);

test.skipIf(!media && process.env["CI"] == null)(
  "export --host-url: a cue that the host does not have is an error, and no chapter is drawn",
  async () => {
    await using _opened = await videoRun(await nodeEngine());
    await using temp = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-export-no-cue-"));
    await using host = await startHost();
    const exported = runCommand(
      capabilitiesOf(temp.path, []),
      temp.path,
      temp.path,
      "export",
      await videoOf(say`Go.`),
      ["out.mp4"],
      new Set(),
      new Map([["--host-url", host.url]]),
    );
    await expect(exported).rejects.toThrow(`the host has no speech of "Go." by ${VOICE}`);
    await expect(exported).rejects.toMatchObject({ hint: expect.stringContaining("aula narrate") });
    expect(host.requests).not.toContain("GET chapter");
  },
);
