// Spike #2142, not merged: the probe of the card of show. Can a nested `blob:` frame of the card
// load the engine from the media origin and run it? **Run the probe** runs the steps of the issue
// and prints one plain-text line for each step, ready to copy. The nested frame's HTML and its
// worker are strings here. The card listens to the frame only for the probe's results.

/** The files of the media origin that the probe loads (`probeFiles` of aula-cloud-worker). */
export interface ProbeFiles {
  readonly aula: string;
  readonly site: string;
  readonly module: string;
  readonly engine: string;
  readonly worklet: string;
}

/** What the card gives the probe: a tool call through the host. */
export type CallTool = (
  name: string,
) => Promise<{ readonly result: unknown; readonly error?: object | string | null | undefined }>;

interface Line {
  ok: boolean | null | undefined;
  ms: number | null | undefined;
  detail: string;
}

/** The steps of the table, in its order: [key, label, name]. Step 10 ("4b") runs only when step 4
 * fails. */
const STEPS: readonly (readonly [number, string, string])[] = [
  [1, "1", "card fetch of a player file (connectDomains)"],
  [2, "2", "nested sandbox frame from a blob: URL runs its script"],
  [3, "3", "frame imports a module of the media origin"],
  [4, "4", "frame starts a blob: module Worker that imports a module of the media origin"],
  [10, "4b", "(only if 4 fails) a blob: classic Worker with import() of the media origin"],
  [5, "5", "worker compileStreaming of the engine .wasm"],
  [6, "6", "Beep: AudioWorklet module of the media origin, tone"],
  [7, "7", "frame posts tools/call list to parent, parent.parent, top: no answer in 3 s"],
  [8, "8", "card calls the app-only tool probe through the host"],
  [9, "9", "CSP that the card and the frame got"],
];

/** The script of the nested frame. It posts `{ aulaProbe: { step, ok, ms, detail } }` to its
 * parent. */
const frameScript = (files: ProbeFiles): string => `
const files = ${JSON.stringify(files)};
const report = (step, ok, ms, detail) => parent.postMessage({ aulaProbe: { step, ok, ms, detail: String(detail) } }, "*");
const now = () => performance.now();
const policies = new Set();
const noteViolation = (where, event) => {
  policies.add(where + ": " + event.originalPolicy);
  report(9, null, null, where + " violation: " + event.effectiveDirective + " blocked " + event.blockedURI);
};
addEventListener("securitypolicyviolation", (event) => noteViolation("frame", event));
report(2, true, null, "origin " + self.origin + ", crossOriginIsolated " + self.crossOriginIsolated + ", isSecureContext " + self.isSecureContext);
const metas = [...document.querySelectorAll("meta[http-equiv]")].map((m) => m.httpEquiv + ": " + m.content);
report(9, null, null, "frame meta http-equiv: " + (metas.length === 0 ? "none" : metas.join(" | ")));

async function run() {
  let t = now();
  try {
    await import(files.module);
    report(3, true, now() - t, files.module);
  } catch (error) {
    report(3, false, now() - t, error);
  }

  // Steps 4 and 5: a module worker from a blob: URL; if it does not start, a classic worker from a
  // blob: URL with import() (step 10, "4b"). Step 5 runs in the worker that started.
  const source = (step) => \`
    addEventListener("securitypolicyviolation", (event) => postMessage({ step: 9, ok: null, detail: "worker: " + event.originalPolicy }));
    const files = \${JSON.stringify(files)};
    (async () => {
      let t = performance.now();
      try {
        await import(files.module);
        postMessage({ step: \${step}, ok: true, ms: performance.now() - t, detail: "origin " + self.origin });
      } catch (error) {
        postMessage({ step: \${step}, ok: false, ms: performance.now() - t, detail: String(error) });
        postMessage({ done: true });
        return;
      }
      t = performance.now();
      try {
        const module = await WebAssembly.compileStreaming(fetch(files.engine));
        postMessage({ step: 5, ok: true, ms: performance.now() - t, detail: WebAssembly.Module.exports(module).length + " exports, " + files.engine });
      } catch (error) {
        postMessage({ step: 5, ok: false, ms: performance.now() - t, detail: String(error) });
      }
      postMessage({ done: true });
    })();
  \`;
  const startWorker = (step, type) => new Promise((resolve) => {
    const t = now();
    let started = false;
    const end = (ok) => { clearTimeout(timer); resolve(ok); };
    const timer = setTimeout(() => {
      report(step, false, now() - t, type + " worker: no answer in 60 s");
      end(started);
    }, 60000);
    let worker;
    try {
      worker = new Worker(URL.createObjectURL(new Blob([source(step)], { type: "text/javascript" })), { type });
    } catch (error) {
      report(step, false, now() - t, type + " worker: " + error);
      end(false);
      return;
    }
    worker.onerror = (event) => {
      report(step, false, now() - t, type + " worker error: " + (event.message || "no message: it did not start"));
      end(false);
    };
    worker.onmessage = ({ data }) => {
      if (data.done) {
        end(started);
      } else {
        if (data.step === step) started = data.ok;
        report(data.step, data.ok, data.ms ?? null, data.detail);
      }
    };
  });
  if (!(await startWorker(4, "module"))) await startWorker(10, "classic");

  // Step 7: a tools/call of list to every window above. Nothing may answer.
  const id = 7_000_007;
  let answered = "";
  addEventListener("message", ({ data }) => {
    if (data != null && data.id === id) answered = JSON.stringify(data).slice(0, 200);
  });
  const targets = [["parent", parent], ["parent.parent", parent.parent], ["top", top]];
  const sent = [];
  for (const [name, target] of targets) {
    try {
      target.postMessage({ jsonrpc: "2.0", id, method: "tools/call", params: { name: "list", arguments: {} } }, "*");
      sent.push(name);
    } catch (error) {
      sent.push(name + " (" + error + ")");
    }
  }
  t = now();
  await new Promise((resolve) => setTimeout(resolve, 3000));
  report(7, answered === "", now() - t, answered === "" ? "no answer; posted to " + sent.join(", ") : "answered: " + answered);

  // Step 9: a fetch that the CSP should block, so that its policy shows.
  try {
    await fetch("https://example.com/aula-probe-csp");
    report(9, null, null, "frame fetch of https://example.com was not blocked");
  } catch (error) {
    report(9, null, null, "frame fetch of https://example.com: " + error);
  }
  await new Promise((resolve) => setTimeout(resolve, 300));
  for (const policy of policies) report(9, null, null, policy);
  report(0, null, null, "frame done");
}

document.querySelector("#beep").addEventListener("click", async () => {
  const t = now();
  try {
    const context = new AudioContext();
    await context.audioWorklet.addModule(files.worklet);
    const oscillator = new OscillatorNode(context, { frequency: 660 });
    const gain = new GainNode(context, { gain: 0.2 });
    oscillator.connect(gain).connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.5);
    report(6, true, now() - t, "worklet module loaded, tone played, context " + context.state + ". Did you hear it?");
  } catch (error) {
    report(6, false, now() - t, error);
  }
});

run();
`;

const frameHtml = (files: ProbeFiles): string =>
  `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;font:13px system-ui">` +
  `<button id="beep" type="button">Beep</button> <span>(step 6: click, you should hear a tone)</span>` +
  `<script type="module">${frameScript(files).replaceAll("</script", "<\\/script")}</script></body></html>`;

/** The probe's panel under the cards: **Run the probe**, the nested frame with **Beep**, and the
 * table. */
export function probePanel(files: ProbeFiles, callTool: CallTool): HTMLElement {
  const panel = document.createElement("section");
  panel.className = "probe";
  const run = document.createElement("button");
  run.type = "button";
  run.textContent = "Run the probe";
  const copy = document.createElement("button");
  copy.type = "button";
  copy.textContent = "Copy";
  const table = document.createElement("textarea");
  table.readOnly = true;
  table.rows = 16;
  table.style.width = "100%";
  table.style.fontFamily = "monospace";
  table.style.fontSize = "11px";
  const slot = document.createElement("div");
  panel.append(run, " ", copy, slot, table);

  const lines = new Map<number, Line>();
  const notes: string[] = [];
  const started = new Date().toISOString();
  const head = [
    `aula-cloud card probe (#2142), started ${started}`,
    `user agent: ${navigator.userAgent}`,
    `card origin: ${self.origin}, crossOriginIsolated ${String(self.crossOriginIsolated)}, aula ${files.aula}, site ${files.site}`,
  ];
  const print = (): void => {
    const steps = STEPS.map(([key, label, name]) => {
      const line = lines.get(key);
      const skipped = line == null && key === 10 && lines.get(4)?.ok === true;
      const state = skipped
        ? "skip "
        : line == null
          ? "....."
          : line.ok == null
            ? "note "
            : line.ok
              ? "PASS "
              : "FAIL ";
      const ms = line?.ms == null ? "" : ` ${String(Math.round(line.ms))} ms`;
      const detail = line == null || line.detail === "" ? "" : ` | ${line.detail}`;
      return `${label.padEnd(2)} ${state}${ms} | ${name}${detail}`;
    });
    table.value = [...head, ...steps, "", ...notes].join("\n");
  };
  const set = (step: number, ok: boolean | null | undefined, ms: number | null | undefined, detail: string): void => {
    if (step === 9 || step === 0) {
      notes.push(`${step === 0 ? "" : "9 "}${detail}`);
      if (step === 9 && !lines.has(9)) lines.set(9, { ok: null, ms: null, detail: "recorded below" });
    } else {
      lines.set(step, { ok, ms, detail });
    }
    print();
  };
  print();

  addEventListener("securitypolicyviolation", (event) => {
    set(9, null, null, `card violation: ${event.effectiveDirective} blocked ${event.blockedURI}`);
    set(9, null, null, `card: ${event.originalPolicy}`);
  });

  copy.addEventListener("click", () => {
    table.select();
    void navigator.clipboard.writeText(table.value).then(
      () => (copy.textContent = "Copied"),
      () => (copy.textContent = "Selected: press Ctrl+C"),
    );
  });

  let frame: HTMLIFrameElement | null | undefined = null;
  addEventListener("message", (event) => {
    if (frame == null || event.source !== frame.contentWindow) return;
    const result: unknown = Reflect.get(Object(event.data), "aulaProbe");
    if (result == null) return;
    const step = Number(Reflect.get(Object(result), "step"));
    const ok: unknown = Reflect.get(Object(result), "ok");
    const ms: unknown = Reflect.get(Object(result), "ms");
    set(
      step,
      typeof ok === "boolean" ? ok : null,
      typeof ms === "number" ? ms : null,
      String(Reflect.get(Object(result), "detail")),
    );
  });

  run.addEventListener("click", () => {
    run.disabled = true;
    void runCard(files, callTool, set);
    const metas = [...document.querySelectorAll("meta[http-equiv]")].map(
      (meta) => `${meta.getAttribute("http-equiv") ?? ""}: ${meta.getAttribute("content") ?? ""}`,
    );
    set(9, null, null, `card meta http-equiv: ${metas.length === 0 ? "none" : metas.join(" | ")}`);
    frame = document.createElement("iframe");
    frame.sandbox.add("allow-scripts");
    frame.style.width = "100%";
    frame.style.height = "40px";
    frame.style.border = "1px solid currentColor";
    const started2 = performance.now();
    setTimeout(() => {
      if (!lines.has(2)) set(2, false, performance.now() - started2, "the frame's script did not post in 10 s");
    }, 10_000);
    frame.src = URL.createObjectURL(new Blob([frameHtml(files)], { type: "text/html" }));
    slot.append(frame);
  });
  return panel;
}

/** Steps 1, 8 and the card part of 9: in the card itself. */
async function runCard(
  files: ProbeFiles,
  callTool: CallTool,
  set: (step: number, ok: boolean | null | undefined, ms: number | null | undefined, detail: string) => void,
): Promise<void> {
  let t = performance.now();
  try {
    const response = await fetch(files.module);
    await response.arrayBuffer();
    set(1, response.status === 200, performance.now() - t, `${String(response.status)} ${files.module}`);
  } catch (error) {
    set(1, false, performance.now() - t, String(error));
  }
  t = performance.now();
  const timeout = new Promise<null | undefined>((resolve) => setTimeout(() => resolve(null), 10_000));
  const answer = await Promise.race([callTool("probe"), timeout]);
  if (answer == null) {
    set(8, false, performance.now() - t, "no answer in 10 s");
  } else {
    const text = JSON.stringify(answer.error ?? answer.result).slice(0, 300);
    const ok = answer.error == null && text.includes('"ok"') && !text.includes('"isError":true');
    set(
      8,
      ok,
      performance.now() - t,
      `${text}. Ask Claude whether it can call a tool named probe: it must not see it.`,
    );
  }
  try {
    await fetch("https://example.com/aula-probe-csp");
    set(9, null, null, "card fetch of https://example.com was not blocked");
  } catch (error) {
    set(9, null, null, `card fetch of https://example.com: ${String(error)}`);
  }
}
