import { Session } from "node:inspector/promises";
import { PerformanceObserver } from "node:perf_hooks";
import { existsSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { Capabilities } from "@beff/diy";
import { AulaChapter, AulaThumbnail, AulaVideo, m, paragraph, readChapter, renderChapter, say, show, videoRun } from "@beff/aula";
import { estimateNarration, getEngine } from "aula-engine";
import { test } from "vitest";
import { texts } from "../../aula-video/src/chapters.ts";
import { loadFixtures } from "../../aula-project/test/bundled-repository.ts";
import { pageEngine } from "aula-engine/test";
import { lazy, resolvedVideo } from "../../aula/test/test-inputs.ts";

const tested = await pageEngine();
const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const capabilities = Capabilities.create<any>({ ...tested, fs: { ...fs, existsSync, readFileSync, realpathSync, statSync } } as any);
const E: any = getEngine(tested as any).engine;
let steps = 0;
const cases: Record<string, (s: m.Scene) => void> = {
  arrow: (s) => {
    const a = m.Square().scale(0.5).shift([-3, -2, 0]);
    const b = m.Square().scale(0.5).shift([1, 2, 0]);
    s.add(a, b, m.alwaysRedraw(() => (steps++, m.Arrow(a.getRight(), b.getLeft()))));
    s.play(a.animate.shift([0, 4, 0]), b.animate.shift([0, -4, 0]), { runTime: 4 });
  },
  label: (s) => {
    const a = m.Dot([-3, 0, 0]);
    const l = m.Text("label");
    l.addUpdater((x) => (steps++, x.nextTo(a, m.UP)));
    s.add(a, l);
    s.play(a.animate.shift([4, 1, 0]), { runTime: 4 });
  },
  brace: (s) => {
    const a = m.Square().shift([-3, 0, 0]);
    s.add(a, m.alwaysRedraw(() => (steps++, m.Brace(a, m.DOWN))));
    s.play(a.animate.shift([4, 1, 0]), { runTime: 4 });
  },
  curve: (s) => {
    const k = m.ValueTracker(1);
    const axes = m.Axes({ xRange: [0, 6, 1], yRange: [-1, 1, 1], xLength: 6, yLength: 2 });
    s.add(m.alwaysRedraw(() => (steps++, axes.plot((x) => Math.sin(k.getValue() * x), { xRange: [0, 6, 0.05] }))));
    s.play(k.animate.setValue(3), { runTime: 4 });
  },
  number: (s) => {
    const k = m.ValueTracker(1);
    s.add(m.alwaysRedraw(() => (steps++, m.DecimalNumber(k.getValue()))));
    s.play(k.animate.setValue(37), { runTime: 4 });
  },
};
test("redraw", { timeout: 900_000 }, async () => {
  await using _run = await videoRun(await pageEngine());
  const out: string[] = [];
  const cpu = (f: () => any): [any, number] => {
    const a = process.threadCpuUsage(); const r = f(); const b = process.threadCpuUsage(a);
    return [r, (b.user + b.system) / 1000];
  };
  const timeline = () => [paragraph({}, {}), say`A shape moves.`, show`nothing``50%`(() => undefined)];
  const runs: Record<string, () => any> = {};
  for (const [name, card] of Object.entries(cases)) {
    const project = await resolvedVideo(AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }), id: "move", music: false, title: say`Move`, theme: { picture: { card } },
      chapters: [lazy(AulaChapter({ id: "move", heading: say`Move`, metaphor: "a move", camera: "off", timeline }))],
    } as any));
    const narration = estimateNarration(tested, project, [readChapter(project, 1, {}).value!], 1);
    runs[name] = () => renderChapter(project, 1, { narration });
  }
  const loaded = await loadFixtures(capabilities, path.join(ROOT, "fixtures"));
  const bank = loaded.projects.find((p) => p.id === "bank-funding-and-solvency")!;
  const read = texts(bank, loaded.host);
  for (const i of [2, 3]) {
    const narration = estimateNarration(tested, bank, read, i);
    runs[`bank${String(i)}`] = () => renderChapter(bank, i, { host: loaded.host, narration });
  }
  const only = process.env["ONLY"]?.split(",");
  const n = Number(process.env["N"] ?? 5);
  for (const [name, run] of Object.entries(runs)) {
    if (only != null && !only.includes(name)) continue;
    for (let i = 0; i < 3; i++) run();
    const times: number[] = [];
    let gcs = 0, gcMs = 0;
    const observer = new PerformanceObserver((l) => l.getEntries().forEach((e) => { gcs++; gcMs += e.duration; }));
    observer.observe({ entryTypes: ["gc"] });
    let session: any;
    if (process.env["PROF"]) { session = new Session(); session.connect(); await session.post("Profiler.enable"); await session.post("Profiler.setSamplingInterval", { interval: 100 }); await session.post("Profiler.start"); }
    if (process.env["HEAP"]) { session = new Session(); session.connect(); await session.post("HeapProfiler.enable"); await session.post("HeapProfiler.startSampling", { samplingInterval: 4096, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true }); }
    let r: any; steps = 0;
    for (let i = 0; i < n; i++) { const [x, t] = cpu(run); r = x; times.push(t); }
    if (process.env["PROF"]) writeFileSync(`${process.env["PROF"]}-${name}.prof`, JSON.stringify((await session.post("Profiler.stop")).profile));
    if (process.env["HEAP"]) writeFileSync(`${process.env["HEAP"]}-${name}.heap`, JSON.stringify((await session.post("HeapProfiler.stopSampling")).profile));
    await new Promise((f) => setTimeout(f, 20)); observer.disconnect();
    times.sort((a, b) => a - b);
    const bytes = r.value.scene.bytes;
    out.push([name, `min ${times[0]!.toFixed(1)} ms`, `median ${times[n >> 1]!.toFixed(1)} ms`, `gc ${(gcs / n).toFixed(1)}x ${(gcMs / n).toFixed(1)} ms`, `steps ${steps / n}`, createHash("sha256").update(bytes).digest("hex").slice(0, 12)].join("\t"));
    if (process.env["COUNT"]) {
      const count = E.arange; const counter = () => count(-1234567, 0, 1) as number[];
      const by = new Map<string, [number, number, number, number]>(); let inside = 0; let depth = 0;
      const undo: (() => void)[] = [];
      const patch = (o: any, k: string, label: string) => {
        const f = o[k]; if (typeof f !== "function") return;
        const w = function (this: any, ...a: any[]) {
          const c0 = counter(); const t0 = performance.now(); depth++;
          try { return new.target ? Reflect.construct(f, a) : f.apply(this, a); }
          finally { depth--; const t = performance.now() - t0; const c1 = counter(); const e = by.get(label) ?? [0, 0, 0, 0]; e[0]++; e[1] += c1[0]! - c0[0]!; e[2] += c1[1]! - c0[1]!; e[3] += t; by.set(label, e); }
        };
        try { o[k] = w; undo.push(() => (o[k] = f)); } catch { /* frozen */ }
      };
      for (const k of Object.getOwnPropertyNames(E.Mobject.prototype)) if (k !== "constructor") patch(E.Mobject.prototype, k, `Mobject.${k}`);
      for (const k of Object.getOwnPropertyNames(E.Tracker.prototype)) if (k !== "constructor") patch(E.Tracker.prototype, k, `Tracker.${k}`);
      for (const k of Object.keys(E)) if (!/^[A-Z]/.test(k)) patch(E, k, k);
      const c0 = counter(); steps = 0; run(); const c1 = counter(); undo.forEach((f) => f());
      out.push(`  engine allocations ${c1[0]! - c0[0]!}, bytes ${c1[1]! - c0[1]!}, steps ${steps}`);
      for (const [k, v] of [...by].sort((a, b) => b[1][0] - a[1][0]).slice(0, 24)) out.push(`  ${k}\tcalls ${v[0]}\tallocs ${v[1]}\tbytes ${v[2]}\tms ${v[3].toFixed(1)}`);
    }
  }
  writeFileSync(process.env["OUT"]!, out.join("\n") + "\n");
});
