// `pnpm bench:stress [<case>...]`: the stress bench. It runs the cases of stress-cases.ts in the
// WebAssembly engine, each at its sizes and lengths, one Node process for each point, and judges
// each case (stress-verdict.ts). It runs every point also after a failure, and exits with 1 when a
// case failed. It writes a Markdown table to stdout and to $GITHUB_STEP_SUMMARY, and the data to
// `.cache/stress/stress.json` and `.cache/stress/stress.md`. The workflow
// `.github/workflows/stress.yml` runs it by hand only.
//
//   node stress.ts point <case|baseline> <n> <t> [above]
//       one point, in this process: one JSON line on stdout. A failure that is not a
//       diagnostic stops the process: the runner reads its exit and its stderr.
import { spawn } from "node:child_process";
import * as fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { videoRun } from "@beff/aula";
import { Capabilities } from "@beff/diy";
import { engineClient, initG2p, Lazy, type EngineCapability, type TexCapability } from "aula-engine";
import { compileEngine } from "aula-engine/capability";
import { requireTex } from "aula-engine/node";
import { render } from "../aula-cli/src/generated/aula-render.js";
import { type Built, CASES, type StressCase, baseline, caseNamed, draw } from "./stress-cases.ts";
import {
  BUDGET,
  type Outcome,
  type Place,
  type Point,
  type Verdict,
  describe,
  mib,
  pointFailure,
  pointsOf,
  verdict,
} from "./stress-verdict.ts";

const root = fileURLToPath(new URL("../..", import.meta.url));
const SELF = fileURLToPath(import.meta.url);
const OUT = path.join(root, ".cache/stress");
/** The longest time of one point. */
const TIMEOUT_SECONDS = 180;

/** What a point process writes: its outcome and measures (the engine memory not yet less the
 * baseline). */
interface Measured {
  readonly outcome: Outcome;
  readonly memory?: number | null | undefined;
  readonly scene?: number | null | undefined;
  readonly seconds?: number | null | undefined;
  readonly stills?: number | null | undefined;
  readonly rss?: number | null | undefined;
}

/** A wasm trap or a stack overflow, from the text of an error. */
const TRAP =
  /wasm trap|RuntimeError|memory access out of bounds|unreachable|cannot enter component instance|call stack|out of memory/i;

/** The outcome of the error diagnostic `message` with code `code`. */
function outcomeOf(code: string, message: string): Outcome {
  if (code === "unreachable" || code === "range-error" || TRAP.test(message)) return { kind: "trap", message };
  return { kind: "diagnostic", message };
}

/** The expectations of `c` for the verdict. */
const expectedOf = (c: StressCase) => ({
  sizes: c.sizes,
  lengths: c.lengths,
  order: c.order,
  sceneBudget: c.sceneBudget,
  limit: c.limit?.message,
  above: c.limit == null ? undefined : { n: c.limit.n, t: c.limit.t },
});

/** Runs one point in this process and writes its JSON line. */
async function point(name: string, n: number, t: number, above: boolean): Promise<void> {
  const engine = await engineClient(await compileEngine((url) => fs.readFile(url)));
  await initG2p(engine);
  const c = caseNamed(name);
  let stills = 0;
  await using lazies = Lazy.scope();
  await using opened = await videoRun(
    Capabilities.create<EngineCapability | TexCapability>({
      getEngine: () => Promise.resolve(engine),
      tex: { sync: lazies.sync(requireTex) },
    }),
  );
  let built: Built;
  if (name === "baseline") built = baseline();
  else if (c == null) throw new Error(`no stress case ${name}`);
  else built = above && c.limit?.build != null ? c.limit.build(n, t) : c.build(n, t);
  const drawn = draw(
    engine,
    built,
    t,
    () => performance.now(),
    (scene) => {
      const start = performance.now();
      const player = render.Player.load(scene);
      const last = Math.max(player.frames() - 1, 0);
      for (const frame of [0, Math.floor(last / 2), last]) {
        using still = player.still(frame, true, 0);
        still.png();
      }
      stills += (performance.now() - start) / 1000;
    },
  );
  const outcome: Outcome =
    drawn.error == null ? { kind: "ok" } : outcomeOf(drawn.error.code ?? "", drawn.error.message);
  const measured: Measured = {
    outcome,
    memory: engine.memoryBytes(),
    scene: Math.max(0, ...drawn.scenes),
    seconds: drawn.seconds,
    stills,
    rss: process.resourceUsage().maxRSS * 1024,
  };
  process.stdout.write(`${JSON.stringify(measured)}\n`);
}

/** Runs one point in a new Node process: its measures, or the failure of the process. */
function spawnPoint(name: string, place: Place): Promise<Measured> {
  const args = [SELF, "point", name, String(place.n), String(place.t), ...(place.above ? ["above"] : [])];
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, { cwd: root, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    child.stdout.setEncoding("utf8").on("data", (d: string) => (stdout += d));
    child.stderr.setEncoding("utf8").on("data", (d: string) => (stderr += d));
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, TIMEOUT_SECONDS * 1000);
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      if (timedOut) return resolve({ outcome: { kind: "timeout" } });
      const line = stdout.trim().split("\n").at(-1) ?? "";
      if (code === 0 && line.startsWith("{")) {
        // This script wrote the line in the child: it is read as its type.
        const measured: Measured = JSON.parse(line);
        return resolve(measured);
      }
      const message =
        stderr
          .trim()
          .split("\n")
          .find((l) => TRAP.test(l)) ?? lastLines(stderr);
      const kind = TRAP.test(stderr) ? "trap" : "exit";
      const why = signal == null ? `exit code ${String(code)}` : `signal ${signal}`;
      resolve({ outcome: { kind, message: kind === "trap" ? message : `${why}: ${message}` } });
    });
  });
}

/** The last 2 lines of `text`, on one line. */
const lastLines = (text: string): string => text.trim().split("\n").slice(-2).join(" / ").slice(0, 300);

/** A case and its measured points and verdict. */
interface CaseResult {
  readonly name: string;
  readonly points: readonly Point[];
  readonly verdict: Verdict;
}

const cell = (value: number | undefined | null, format: (v: number) => string): string =>
  value == null ? "-" : format(value);
const seconds = (s: number): string => `${s.toFixed(2)} s`;
const order = (o: { value: number; judged: boolean } | undefined | null): string =>
  o == null ? "-" : `${o.value.toFixed(2)}${o.judged ? "" : " (small)"}`;

/** The Markdown table of the run. */
function table(baselineBytes: number, results: readonly CaseResult[]): string {
  const lines = [
    `Engine memory is above \`baseline\` (${mib(baselineBytes)}). Budgets: engine memory ${mib(BUDGET.memory)}, renderChapter ${String(BUDGET.seconds)} s, scene bytes for each case.`,
    "",
    "| Case | n | t | Result | Engine memory | Scene bytes | renderChapter | Stills | Process memory |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
  ];
  for (const r of results) {
    const c = caseNamed(r.name);
    for (const p of r.points) {
      const failure = c == null ? undefined : pointFailure(p, expectedOf(c));
      const result = `${p.above ? "above limit: " : ""}${describe(p.outcome)}${failure == null ? "" : " **FAIL**"}`;
      lines.push(
        `| ${r.name} | ${String(p.n)} | ${String(p.t)} | ${result.replaceAll("|", "\\|").replaceAll("\n", " ")} | ${cell(p.memory, mib)} | ${cell(p.scene, mib)} | ${cell(p.seconds, seconds)} | ${cell(p.stills, seconds)} | ${cell(p.rss, mib)} |`,
      );
    }
  }
  lines.push(
    "",
    "| Case | Memory order n / t | Scene order n / t | Time order n / t | Verdict |",
    "| --- | --- | --- | --- | --- |",
  );
  for (const r of results) {
    const v = r.verdict;
    const both = (key: "memory" | "scene" | "seconds"): string => `${order(v.n[key])} / ${order(v.t?.[key])}`;
    const pass = v.causes.length === 0 ? "pass" : `**FAIL**: ${v.causes.join("; ").replaceAll("|", "\\|")}`;
    lines.push(`| ${r.name} | ${both("memory")} | ${both("scene")} | ${both("seconds")} | ${pass} |`);
  }
  return `${lines.join("\n")}\n`;
}

/** Runs the cases named `names` (all with none), and writes the table and the data. */
async function run(names: readonly string[]): Promise<boolean> {
  const unknown = names.filter((name) => caseNamed(name) == null);
  if (unknown.length > 0) {
    throw new Error(`no stress case ${unknown.join(", ")}: the cases are ${CASES.map((c) => c.name).join(", ")}`);
  }
  const cases = names.length === 0 ? CASES : CASES.filter((c) => names.includes(c.name));
  console.log("baseline");
  const base = await spawnPoint("baseline", { n: 0, t: 0, above: false });
  if (base.outcome.kind !== "ok") throw new Error(`the baseline point failed: ${describe(base.outcome)}`);
  const baselineBytes = base.memory ?? 0;
  const results: CaseResult[] = [];
  for (const c of cases) {
    const points: Point[] = [];
    for (const place of pointsOf(expectedOf(c))) {
      const measured = await spawnPoint(c.name, place);
      const p: Point = {
        ...place,
        ...measured,
        ...(measured.memory == null ? {} : { memory: Math.max(0, measured.memory - baselineBytes) }),
      };
      points.push(p);
      console.log(`${c.name} (${String(p.n)}, ${String(p.t)})${p.above ? " above" : ""}: ${describe(p.outcome)}`);
    }
    results.push({ name: c.name, points, verdict: verdict(points, expectedOf(c)) });
  }
  const markdown = table(baselineBytes, results);
  await fs.mkdir(OUT, { recursive: true });
  await fs.writeFile(path.join(OUT, "stress.md"), markdown);
  await fs.writeFile(
    path.join(OUT, "stress.json"),
    `${JSON.stringify({ baseline: baselineBytes, cases: results }, null, 2)}\n`,
  );
  console.log(`\n${markdown}`);
  const summary = process.env["GITHUB_STEP_SUMMARY"];
  if (summary != null) await fs.appendFile(summary, `## Stress\n\n${markdown}`);
  return results.every((r) => r.verdict.causes.length === 0);
}

const [first, ...rest] = process.argv.slice(2);
if (first === "point") {
  const [name, n, t, above] = rest;
  if (name == null || n == null || t == null) {
    throw new Error("usage: stress.ts point <case> <n> <t> [above]");
  }
  await point(name, Number(n), Number(t), above === "above");
} else {
  const passed = await run(first == null ? [] : [first, ...rest]);
  process.exitCode = passed ? 0 : 1;
}
