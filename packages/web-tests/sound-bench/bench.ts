// The sound bench: does the sound of the page have gaps on a full processor, and is the picture at the place of the sound?
// It needs a sound server whose default output plays nothing (server.sh), and `load` takes all the processors: run it in CI
// (.github/workflows/sound-bench.yml), not on a computer where a person works.
//
//   node sound-bench/bench.ts <file of the sounds> load <loops> <weight>   1 minute each: an audio worklet, the page twice, a native player.
//                                                                `loops` is the busy loops for each processor, and `weight` is their share of
//                                                                it, where the browser has 100
//   node sound-bench/bench.ts <file of the sounds> sync           the picture and the sound in each browser, and two references
//
// The controls: an audio worklet, the old way, must have gaps, or the load is too small to prove a thing and the run fails. A gap of
// the native player, or a distance between the two references, is of the sound server or of the recorder.

import { type ChildProcess, execFileSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

import { chromium, firefox, webkit } from "@playwright/test";
import { build } from "rolldown";

const [file = "", mode = "", loops = "", weight = ""] = process.argv.slice(2);
const RATE = 48_000;
/** The sounds that the example `bench-sounds` of crates/aula-sound printed. */
const [tone = "", marked = ""] = readFileSync(file, "utf8").split("\n");
const SOUNDS = new Map([
  ["/tone.mp4", Buffer.from(tone, "hex")],
  ["/marks.mp4", Buffer.from(marked, "hex")],
]);
const SINK = execFileSync("pactl", ["get-default-sink"], { encoding: "utf8" }).trim();

const { output: bundle } = await build({
  input: join(import.meta.dirname, "page.ts"),
  platform: "browser",
  write: false,
  output: { format: "esm" },
});
const server = createServer((request, response) => {
  const path = new URL(request.url ?? "/", "http://localhost").pathname;
  if (path === "/") {
    response.setHeader("Content-Type", "text/html");
    response.end('<!DOCTYPE html><button>Play</button><script type="module" src="/page.js"></script>');
  } else if (path === "/page.js") {
    response.setHeader("Content-Type", "text/javascript");
    response.end(bundle[0].code);
  } else response.end(SOUNDS.get(path));
}).listen(0, "127.0.0.1");
await once(server, "listening");
const address = server.address();
if (address == null || typeof address === "string") throw new Error("the server has no port");
const PAGE = `http://127.0.0.1:${String(address.port)}/`;

/** The output of a program when it ends. */
function collected(child: ChildProcess): { child: ChildProcess; bytes: Promise<Buffer<ArrayBuffer>> } {
  const chunks: Buffer[] = [];
  child.stdout?.on("data", (chunk: Buffer) => chunks.push(chunk));
  return { child, bytes: once(child, "close").then(() => Buffer.concat(chunks)) };
}

/** Records the sink until `stop`. */
function recorder(): { stop: () => Promise<Float32Array> } {
  const format = ["--format=float32le", `--rate=${String(RATE)}`, "--channels=1", "--latency-msec=200"];
  const { child, bytes } = collected(
    spawn("parec", ["--raw", "-d", `${SINK}.monitor`, ...format], { stdio: ["ignore", "pipe", "inherit"] }),
  );
  // The recorder goes before all other programs: it must lose nothing.
  spawnSync("sudo", ["-n", "chrt", "--all-tasks", "--fifo", "--pid", "20", String(child.pid)], { stdio: "inherit" });
  return {
    stop: async () => {
      child.kill("SIGINT");
      const all = await bytes;
      return new Float32Array(all.buffer.slice(all.byteOffset, all.byteOffset + all.length - (all.length % 4)));
    },
  };
}

const reference = (seconds: number, hertz: number, every: number) =>
  collected(
    spawn("python3", [join(import.meta.dirname, "reference.py"), SINK, String(seconds), String(hertz), String(every)], {
      stdio: ["ignore", "pipe", "inherit"],
    }),
  );

/** The level of `hertz` (a multiple of 1000) in the millisecond from sample `at`. */
function level(sound: Float32Array, at: number, hertz: number): number {
  let [cos, sin] = [0, 0];
  for (let i = 0; i < 48; i++) {
    const turn = (2 * Math.PI * hertz * i) / RATE;
    cos += (sound[at + i] ?? 0) * Math.cos(turn);
    sin += (sound[at + i] ?? 0) * Math.sin(turn);
  }
  return Math.hypot(cos, sin) / 24;
}

/** The second of each mark of `hertz` in the recording. */
function marks(sound: Float32Array, hertz: number): number[] {
  const found: number[] = [];
  let quiet = Infinity;
  for (let at = 0; at < sound.length - 48; at += 12) {
    if (level(sound, at, hertz) < 0.1) {
      quiet += 12;
      continue;
    }
    if (quiet > RATE / 10) found.push(at / RATE);
    quiet = 0;
  }
  if (found.length === 0) throw new Error(`the recording has no mark of ${String(hertz)} Hz`);
  return found;
}

/** The second of each place where the recording of 1 kHz is not 1 kHz: a gap or lost samples. */
function breaks(sound: Float32Array, from: number): number[] {
  const turn = 2 * Math.cos((2 * Math.PI * 1000) / RATE);
  const found: number[] = [];
  let last = -Infinity;
  for (let at = Math.round(from * RATE); at < sound.length; at++) {
    const expected = turn * (sound[at - 1] ?? 0) - (sound[at - 2] ?? 0);
    if (Math.abs((sound[at] ?? 0) - expected) < 0.01) continue;
    if (at - last > RATE / 20) found.push(at / RATE);
    last = at;
  }
  return found;
}

/** Plays the sound of `start` on a full processor and counts the breaks. Two recorders: a break in only one is of the recorder.
 * A mark of 3 kHz at the start says which second of one is which second of the other. */
async function underLoad(name: string, start: () => Promise<() => Promise<unknown>>): Promise<number> {
  const stop = await start();
  await wait(5_000);
  const recorders = [recorder(), recorder()];
  await wait(1_000);
  await reference(3.5, 3000, RATE).bytes;
  await wait(1_000);
  // The load is another application for the system, as on a desktop: it has its own share of the processors.
  const loop = `for ((i = 0; i < ${String(Number(loops) * availableParallelism())}; i++)); do while :; do :; done & done; wait`;
  const scope = ["systemd-run", "--scope", "--quiet", "--property=RuntimeMaxSec=60", `--property=CPUWeight=${weight}`];
  const load = spawn("sudo", ["-n", ...scope, "bash", "-c", loop], { stdio: ["ignore", "ignore", "inherit"] });
  await once(load, "close");
  const sounds = await Promise.all(recorders.map((one) => one.stop()));
  await stop();
  const [first, second] = sounds.map((sound) => {
    const mark = marks(sound, 3000)[0];
    if (mark == null) throw new Error("no mark");
    const seconds = (sound.length / RATE - mark).toFixed(1);
    return { seconds, at: breaks(sound, mark + 0.5).map((at) => at - mark) };
  });
  if (first == null || second == null) throw new Error("two recorders");
  // Each loss of samples of a recorder moves its later seconds.
  const both = first.at.filter((at) => second.at.some((other) => Math.abs(at - other) < 0.06));
  const said = [first, second].map(({ seconds, at }) => `${String(at.length)} in ${seconds} s`).join(", ");
  console.log(`${name}: ${String(both.length)} breaks in both recorders (${said})`);
  if (both.length > 0) console.log(`  at ${both.map((at) => at.toFixed(2)).join(", ")}`);
  return both.length;
}

/** Opens the page in Firefox, and clicks. */
const inFirefox = (query: string) => async () => {
  const browser = await firefox.launch();
  const page = await browser.newPage();
  page.on("pageerror", (error) => {
    throw error;
  });
  await page.goto(`${PAGE}${query}`);
  await page.locator("body[data-ready]").waitFor();
  await page.getByRole("button").click();
  return () => browser.close();
};

const native = () => {
  const format = ["--format=float32le", `--rate=${String(RATE)}`, "--channels=1", "--latency-msec=400"];
  const player = spawn("pacat", ["--raw", "-d", SINK, ...format], { stdio: ["pipe", "inherit", "inherit"] });
  const samples = Float32Array.from({ length: 120 * RATE }, (_, i) => 0.3 * Math.sin((2 * Math.PI * (i % 48)) / 48));
  // It ends when the run stops the player.
  player.stdin.on("error", () => undefined);
  player.stdin.write(new Uint8Array(samples.buffer));
  return Promise.resolve(() => Promise.resolve(player.kill()));
};

/** The time of the computer when a person hears second `at` of the recording. `heard` are the marks of the reference there,
 * each `every` seconds, and `starts` is what the reference printed. */
function clock(heard: readonly number[], starts: readonly [number, number][], every: number): (at: number) => number {
  return (at) => {
    const near = heard.reduce(
      (best, mark, i) => (Math.abs(mark - at) < Math.abs((heard[best] ?? 0) - at) ? i : best),
      0,
    );
    // The first mark comes at second 3.
    const second = 3 + near * every + at - (heard[near] ?? NaN);
    const told = starts.filter(([one]) => Math.abs(one - second - 0.1) < 0.25).map(([, start]) => start);
    return (told.toSorted((a, b) => a - b)[told.length >> 1] ?? NaN) + second;
  };
}

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- reference.py prints it
const startsOf = (bytes: Buffer): [number, number][] => JSON.parse(bytes.toString()) as [number, number][];
const inMs = (values: readonly number[]): string => values.map((value) => (1000 * value).toFixed(0)).join(" ");

/** The two references against each other: each difference is of the sound server or of the recorder. */
async function references(): Promise<void> {
  const record = recorder();
  const first = reference(72, 3000, 1.5 * RATE);
  await wait(2_000);
  const second = reference(66, 1000, RATE);
  const [a, b] = await Promise.all([first.bytes, second.bytes]);
  const sound = await record.stop();
  const [high, low] = [marks(sound, 3000), marks(sound, 1000)];
  const [one, other] = [clock(high, startsOf(a), 1.5), clock(low, startsOf(b), 1)];
  console.log(`two references, ms from one to the other at each second: ${inMs(low.map((at) => other(at) - one(at)))}`);
  const spaces = low.slice(1).map((at, i) => at - (low[i] ?? 0) - 1);
  console.log(`  the recorder: ms lost or added in each second: ${inMs(spaces)}`);
}

/** The picture against the sound in `browser`. */
async function picture(name: string, type: typeof chromium): Promise<void> {
  const browser = await type.launch({ ignoreDefaultArgs: ["--mute-audio"] });
  const page = await browser.newPage();
  await page.goto(`${PAGE}?sound=marks`);
  await page.locator("body[data-ready]").waitFor();
  const record = recorder();
  const truth = reference(60, 3000, 1.5 * RATE);
  // The delay that the server tells is right after ten seconds.
  await wait(12_000);
  const now = (): number => Date.now() / 1000;
  const phases: { name: string; at: number }[] = [];
  const phase = async (what: string, run: () => Promise<unknown>, ms: number): Promise<void> => {
    phases.push({ name: what, at: now() });
    await run();
    await wait(ms);
  };
  await phase("start", () => page.getByRole("button").click(), 8_500);
  await phase(
    "seek",
    () =>
      page.evaluate(() => {
        window.bench.play(40.5);
      }),
    8_500,
  );
  await phase(
    "pause",
    () =>
      page.evaluate(() => {
        window.bench.pause();
      }),
    1_000,
  );
  await phase(
    "play",
    () =>
      page.evaluate(() => {
        window.bench.play(49.3);
      }),
    8_500,
  );
  await phase(
    "another sound, 10 s later",
    () =>
      page.evaluate(() => {
        window.bench.change(10);
      }),
    8_500,
  );
  const { frames } = await page.evaluate(() => ({ frames: window.bench.frames }));
  const starts = startsOf(await truth.bytes);
  const sound = await record.stop();
  await browser.close();
  const time = clock(marks(sound, 3000), starts, 1.5);
  console.log(
    `${name} ${browser.version()}: ms that the picture is before the sound (+) or after it (-), at each second`,
  );
  for (const [i, { name: what, at: from }] of phases.entries()) {
    const to = phases[i + 1]?.at ?? now();
    const differences = marks(sound, 1000).flatMap((mark) => {
      const at = time(mark);
      // The sound before the change can still be on its way.
      if (at < from + 0.2 || at >= to) return [];
      const next = frames.findIndex(([frame]) => frame >= at);
      const [before, after] = [frames[next - 1], frames[next]];
      if (!before || !after || after[0] - before[0] > 0.1) return [];
      const place = before[1] + ((after[1] - before[1]) * (at - before[0])) / (after[0] - before[0]);
      return [place - Math.round(place)];
    });
    if (what !== "pause") console.log(`  ${what}: ${inMs(differences)}`);
  }
}

if (mode === "load") {
  console.log(`${String(availableParallelism())} processors, ${loops} busy loops for each, with the weight ${weight}`);
  const control = await underLoad("an audio worklet in Firefox", inFirefox(""));
  await underLoad("the page in Firefox", inFirefox("?sound=tone"));
  await underLoad("the page in Firefox", inFirefox("?sound=tone"));
  await underLoad("a native player", native);
  if (control === 0) throw new Error("the audio worklet has no gap: this load proves nothing");
} else if (mode === "sync") {
  await references();
  await picture("Firefox", firefox);
  await picture("Chromium", chromium);
  await picture("WebKit", webkit);
} else throw new Error("give the file of the sounds, and load or sync");
server.close();
