// `pnpm bench:stress [<case>...]`: the stress bench. It runs `aula preview` on the cases of
// stress-cases.ts, each at its sizes and lengths, one command and one project for each point, and
// judges each case (stress-verdict.ts). It runs every point also after a failure, and exits with 1
// when a case failed. It writes a Markdown table to stdout and to $GITHUB_STEP_SUMMARY, and the data to
// `.cache/stress/stress.json` and `.cache/stress/stress.md`. The workflow
// `.github/workflows/stress.yml` runs it by hand only. It reads the memory of the command from
// `/proc`, so it runs only on Linux.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { PROGRAM } from "../aula-cli/scripts/program-file.ts";
import { BASELINE, CASES, type StressCase } from "./stress-cases.ts";
import { writeStress } from "./stress-project.ts";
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
const OUT = path.join(root, ".cache/stress");
/** The longest time of one point. */
const TIMEOUT_SECONDS = 180;

/** The case named `name`. */
const caseNamed = (name: string): StressCase => {
  const found = CASES.find((one) => one.name === name);
  if (found == null) throw new Error(`no stress case ${name}: the cases are ${CASES.map((c) => c.name).join(", ")}`);
  return found;
};

/** A command that ran: its outcome, its peak memory in bytes and its seconds. */
interface Measured {
  readonly outcome: Outcome;
  readonly memory: number;
  readonly seconds: number;
}

/** The expectations of `c` for the verdict. */
const expectedOf = (c: StressCase) => ({
  sizes: c.sizes,
  lengths: c.lengths,
  order: c.order,
  limit: c.limit?.message,
  above: c.limit == null ? undefined : { n: c.limit.n, t: c.limit.t },
});

/** The peak memory of the process `pid` so far, in bytes: 0 when it has none (it ended). */
const peakMemory = (pid: number): number => {
  const status = readFileSync(`/proc/${String(pid)}/status`, "utf8");
  return Number(/^VmHWM:\s+(\d+) kB$/m.exec(status)?.[1] ?? 0) * 1024;
};

/** Runs `aula preview` on the case `c` at `place`. */
async function measure(c: StressCase, place: Place): Promise<Measured> {
  await using folder = await fs.mkdtempDisposable(path.join(os.tmpdir(), "aula-stress-"));
  const count = c.chapters === true ? place.n : 1;
  await writeStress(
    folder.path,
    Array.from({ length: count }, () => ({ name: c.name, place })),
  );
  const start = performance.now();
  const child = spawn(PROGRAM, ["preview", "out", "--video", "stress"], {
    cwd: folder.path,
    stdio: ["ignore", "pipe", "pipe"],
    timeout: TIMEOUT_SECONDS * 1000,
    killSignal: "SIGKILL",
  });
  let output = "";
  child.stdout.setEncoding("utf8").on("data", (text: string) => (output += text));
  child.stderr.setEncoding("utf8").on("data", (text: string) => (output += text));
  let memory = 0;
  // The process keeps its peak, so only the growth of the last 20 ms can be lost.
  const timer = setInterval(() => {
    if (child.pid != null && child.exitCode == null) memory = Math.max(memory, peakMemory(child.pid));
  }, 20);
  await once(child, "close");
  clearInterval(timer);
  const seconds = (performance.now() - start) / 1000;
  return { outcome: outcomeOf(child.exitCode, child.signalCode, seconds, output), memory, seconds };
}

/** The outcome of a command that ended with `code` or `signal` after `seconds`. */
function outcomeOf(
  code: number | null | undefined,
  signal: string | null | undefined,
  seconds: number,
  output: string,
): Outcome {
  if (code === 0) return { kind: "ok" };
  if (signal === "SIGKILL" && seconds >= TIMEOUT_SECONDS) return { kind: "timeout" };
  const error = /error\[[^\]]+\]: .*/.exec(output)?.[0];
  if (code === 1 && error != null) return { kind: "diagnostic", message: error };
  return { kind: "exit", message: `${signal ?? `exit code ${String(code)}`}: ${lastLines(output)}` };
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
function table(baseline: Measured, results: readonly CaseResult[]): string {
  const lines = [
    `The memory and the time of \`aula preview\` are above \`${BASELINE}\` (${mib(baseline.memory)}, ${seconds(baseline.seconds)}). Budgets: ${mib(BUDGET.memory)}, ${String(BUDGET.seconds)} s.`,
    "",
    "| Case | n | t | Result | Memory | Time |",
    "| --- | --- | --- | --- | --- | --- |",
  ];
  for (const r of results) {
    for (const p of r.points) {
      const failure = pointFailure(p, expectedOf(caseNamed(r.name)));
      const result = `${p.above ? "above limit: " : ""}${describe(p.outcome)}${failure == null ? "" : " **FAIL**"}`;
      lines.push(
        `| ${r.name} | ${String(p.n)} | ${String(p.t)} | ${result.replaceAll("|", "\\|").replaceAll("\n", " ")} | ${cell(p.memory, mib)} | ${cell(p.seconds, seconds)} |`,
      );
    }
  }
  lines.push("", "| Case | Memory order n / t | Time order n / t | Verdict |", "| --- | --- | --- | --- |");
  for (const r of results) {
    const v = r.verdict;
    const both = (key: "memory" | "seconds"): string => `${order(v.n[key])} / ${order(v.t?.[key])}`;
    const pass = v.causes.length === 0 ? "pass" : `**FAIL**: ${v.causes.join("; ").replaceAll("|", "\\|")}`;
    lines.push(`| ${r.name} | ${both("memory")} | ${both("seconds")} | ${pass} |`);
  }
  return `${lines.join("\n")}\n`;
}

/** Runs the cases named `names` (all with none), and writes the table and the data. */
async function run(names: readonly string[]): Promise<boolean> {
  const cases = names.length === 0 ? CASES.filter((c) => c.name !== BASELINE) : names.map(caseNamed);
  console.log(BASELINE);
  const baseline = await measure(caseNamed(BASELINE), { n: 1, t: 0, above: false });
  if (baseline.outcome.kind !== "ok") throw new Error(`the baseline point failed: ${describe(baseline.outcome)}`);
  const results: CaseResult[] = [];
  for (const c of cases) {
    const points: Point[] = [];
    for (const place of pointsOf(expectedOf(c))) {
      const measured = await measure(c, place);
      const p: Point = {
        ...place,
        outcome: measured.outcome,
        memory: Math.max(0, measured.memory - baseline.memory),
        seconds: Math.max(0, measured.seconds - baseline.seconds),
      };
      points.push(p);
      console.log(`${c.name} (${String(p.n)}, ${String(p.t)})${p.above ? " above" : ""}: ${describe(p.outcome)}`);
    }
    results.push({ name: c.name, points, verdict: verdict(points, expectedOf(c)) });
  }
  const markdown = table(baseline, results);
  await fs.mkdir(OUT, { recursive: true });
  await fs.writeFile(path.join(OUT, "stress.md"), markdown);
  await fs.writeFile(path.join(OUT, "stress.json"), `${JSON.stringify({ baseline, cases: results }, null, 2)}\n`);
  console.log(`\n${markdown}`);
  const summary = process.env["GITHUB_STEP_SUMMARY"];
  if (summary != null) await fs.appendFile(summary, `## Stress\n\n${markdown}`);
  return results.every((r) => r.verdict.causes.length === 0);
}

process.exitCode = (await run(process.argv.slice(2))) ? 0 : 1;
