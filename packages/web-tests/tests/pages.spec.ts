import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";

import { EXAMPLES } from "../examples.ts";

// The GitHub Pages build, served as static files. The page lists the real videos of projects/,
// project zips that the build makes with `aula bundle`, and opens one as any zip: it narrates and
// plays it. A zip opens also with the file button and from a link (`?src=`, after one click).
// Then the viewer opens a folder of projects and the page builds and plays its videos by itself.
// The folder is this repository's examples, with the kit, copied into the origin private file
// system (the folder picker returns it). The page narrates with tiny-voca by default. The test
// puts one fake in place of both narrator workers (tiny-voca's, and Kokoro's on WebGPU, which it
// lists because the test gives a fake WebGPU adapter): CI downloads no model. Like the real
// tiny-voca worker, it posts its steps as statuses (the download, the start, then ready) from
// when the page makes it, then answers with silence and even word times, or with an error that
// stops the app.
declare global {
  interface Window {
    /** The fake narrator of the tests: the word times and the number of silent samples, or the
     * error of a failed speech. */
    fakeNarrator(text: string): Promise<{ words: unknown[]; samples: number } | { error: string }>;
    /** Called after each step of the fake narrator's start: it waits while the test holds it. */
    fakeStep(): Promise<void>;
    /** The page's audio, as a browser stops it in the background. */
    fakeAudio: FakeAudio;
  }
}

/** The controls of the page's audio contexts. The test hides and shows the page. While the page
 * is hidden, the system interrupts each context: its state is "interrupted" and its clock stops.
 * The interruption ends later, when the test calls `end`, and the context is then "suspended":
 * nothing starts it again. While a context is interrupted, `resume()` stays pending until the
 * context runs (WebKit, `mode` "pending") or rejects (Chromium, `mode` "reject"). */
interface FakeAudio {
  mode: "pending" | "reject";
  /** While set, `resume()` rejects with this message: the browser does not start the sound. */
  failure: string | null;
  hide(): void;
  show(): void;
  /** Ends the interruption of each context. */
  end(): void;
  /** Suspends each context, with no interruption. */
  suspend(): Promise<void>;
}

/** The steps of the fake narrator's start, as the tiny-voca worker posts them. */
const STEPS = [
  "downloading the narrator, 0 of 29 MB",
  "downloading the narrator, 12 of 29 MB",
  "downloading the narrator, 29 of 29 MB",
  "starting the narrator, 1 of 2: ONNX Runtime and the model",
  "starting the narrator, 2 of 2: the phonemizer",
];

test.describe.configure({ mode: "serial" });

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const [first] = EXAMPLES;
if (!first) throw new Error("no example project");
let page: Page;

/** The texts the page asked the fake narrator to speak. */
const spoken: string[] = [];

/** A text that the fake narrator holds until the test releases it: a slow narrator. */
let held: { text: string; released: Promise<void>; release: () => void } | null = null;
const hold = (text: string): void => {
  const { promise, resolve } = Promise.withResolvers<void>();
  held = { text, released: promise, release: resolve };
};

/** While set, the fake narrator holds every text until the test releases it. */
let gate: { released: Promise<void>; release: () => void } | null = null;

/** A hold that the test releases. */
const holding = (): { released: Promise<void>; release: () => void } => {
  const { promise, resolve } = Promise.withResolvers<void>();
  return { released: promise, release: resolve };
};

/** While set, the fake narrator waits after the step of its start that it posted last. */
let step: { released: Promise<void>; release: () => void } | null = null;

/** While set, the fake narrator fails each speech with this error. */
let failure: string | null = null;

/** A real video of projects/: the Pages build ships its zip. */
const VIDEO = { name: "from-chapter-module-to-video", title: "From Chapter Module to Video" };

/** A zip of a short example, made with `aula bundle` before the tests. */
const ZIP = join(mkdtempSync(join(tmpdir(), "aula-pages-")), "equity-formula.zip");

/** The files of `folder` (followed through links), as paths from the repository root. */
function files(folder: string, keep: (path: string) => boolean, as = folder): { path: string; text: string }[] {
  const real = realpathSync(join(ROOT, folder));
  return readdirSync(real).flatMap((name) => {
    if (name === "node_modules" || name.startsWith(".")) return [];
    const full = join(real, name);
    const path = join(as, name);
    if (statSync(full).isDirectory()) return files(relative(ROOT, full), keep, path);
    return keep(path) ? [{ path, text: readFileSync(full, "utf8") }] : [];
  });
}

/** The folder the page opens: the examples of this repository (each folder with `index.ts`), and
 * in `node_modules` the kit and the framework package that the kit imports. */
const EXAMPLES_FOLDER = [
  ...files("examples", (p) => !p.endsWith(".test.ts") && /\.(ts|js|json)$/.test(p), ""),
  ...files(
    "packages/example-kit",
    (p) => !p.endsWith(".test.ts") && /\.(ts|js|json)$/.test(p),
    "node_modules/example-kit",
  ),
  ...files(
    "packages/aula-method",
    (p) => p.endsWith("/package.json") || (/\/src\/[^/]+\.ts$/.test(p) && !p.endsWith(".test.ts")),
    "node_modules/@beff/aula-method",
  ),
];

test.beforeAll(async ({ browser }) => {
  execFileSync("node", [join(ROOT, "packages/aula-cli-src/src/cli.ts"), "bundle", "examples/equity-formula", ZIP], {
    cwd: ROOT,
  });
  page = await browser.newPage();
  await page.exposeFunction("fakeNarrator", async (text: string) => {
    if (held?.text === text) await held.released;
    if (gate) await gate.released;
    if (failure !== null) return { error: failure };
    spoken.push(text);
    const words = [...text.matchAll(/\S+/g)].map((m, i) => ({
      text: m[0],
      char: m.index,
      start: i * 0.3,
      end: i * 0.3 + 0.25,
    }));
    return { words, samples: Math.round(24_000 * 0.3 * Math.max(1, words.length)) };
  });
  await page.exposeFunction("fakeStep", async () => {
    await step?.released;
  });
  await page.addInitScript((steps: string[]) => {
    // The narrators' workers (Vite's assets/worker-<hash>.js and
    // assets/tiny-voca-worker-<hash>.js) are a fake that calls `fakeNarrator`; the build worker
    // is real. As the real narrator worker, the fake gets a port to the build worker from the
    // page: the requests come on it, and the fake posts its steps and answers there.
    class FakeNarrator extends EventTarget {
      port: MessagePort | null = null;
      /** The messages before the port. */
      early: unknown[] = [];
      // The steps of the real worker's start, from when the page makes it, each one until the
      // test releases it.
      started = (async () => {
        await Promise.resolve();
        for (const shown of steps) {
          this.post({ kind: "status", text: shown });
          await window.fakeStep();
        }
        this.post({ kind: "status", text: "" });
      })();
      post(data: unknown, transfer: Transferable[] = []): void {
        if (this.port) this.port.postMessage(data, transfer);
        else this.early.push(data);
      }
      postMessage({ port }: { port: MessagePort }): void {
        this.port = port;
        port.addEventListener("message", (event: MessageEvent<{ id: number; text: string }>) => {
          this.speak(event.data);
        });
        port.start();
        for (const data of this.early.splice(0)) port.postMessage(data);
      }
      speak({ id, text }: { id: number; text: string }): void {
        void this.started.then(async () => {
          const answer = await window.fakeNarrator(text);
          if ("error" in answer) {
            this.post({ kind: "error", message: answer.error, stack: "" });
            return;
          }
          const samples = new Float32Array(answer.samples);
          this.post({ kind: "speech", id, samples, sampleRate: 24_000, words: answer.words }, [samples.buffer]);
        });
      }
      terminate(): void {
        // The real worker stops: nothing to stop in the fake.
      }
    }
    Object.defineProperty(window, "Worker", {
      value: new Proxy(Worker, {
        construct: (real, args: [URL | string, WorkerOptions?]) =>
          /\/assets\/(?:tiny-voca-)?worker-[^/]*\.js$/.test(String(args[0]))
            ? new FakeNarrator()
            : Reflect.construct(real, args),
      }),
    });
    // A WebGPU adapter, so the page lists Kokoro on WebGPU (the fake worker above).
    Object.defineProperty(navigator, "gpu", { value: { requestAdapter: () => Promise.resolve({}) } });
    Object.defineProperty(window, "showDirectoryPicker", {
      value: async () => (await navigator.storage.getDirectory()).getDirectoryHandle("examples"),
    });
  }, STEPS);
  await page.addInitScript(() => {
    // Each audio context of the page, as a browser stops it in the background (FakeAudio).
    const contexts: Interruptible[] = [];
    let hidden = false;
    class Interruptible extends AudioContext {
      interrupted = false;
      constructor(options?: AudioContextOptions) {
        super(options);
        contexts.push(this);
      }
      override resume(): Promise<void> {
        const { failure: refused, mode } = window.fakeAudio;
        if (refused !== null) return Promise.reject(new DOMException(refused, "NotAllowedError"));
        if (!this.interrupted) return super.resume();
        if (mode === "reject") {
          return Promise.reject(new DOMException("Cannot resume an interrupted AudioContext.", "InvalidStateError"));
        }
        return new Promise((resolve) => {
          const running = (): void => {
            if (this.state !== "running") return;
            this.removeEventListener("statechange", running);
            resolve();
          };
          this.addEventListener("statechange", running);
        });
      }
    }
    // The state is "interrupted" while the context is interrupted.
    Object.defineProperty(Interruptible.prototype, "state", {
      get(this: Interruptible): unknown {
        return this.interrupted ? "interrupted" : Reflect.get(BaseAudioContext.prototype, "state", this);
      },
    });
    Object.defineProperty(document, "visibilityState", { get: () => (hidden ? "hidden" : "visible") });
    Object.defineProperty(document, "hidden", { get: () => hidden });
    Object.defineProperty(window, "AudioContext", { value: Interruptible });
    window.fakeAudio = {
      mode: "pending",
      failure: null,
      hide: () => {
        hidden = true;
        document.dispatchEvent(new Event("visibilitychange"));
        for (const context of contexts) {
          context.interrupted = true;
          void context.suspend();
        }
      },
      show: () => {
        hidden = false;
        document.dispatchEvent(new Event("visibilitychange"));
      },
      end: () => {
        for (const context of contexts) {
          if (!context.interrupted) continue;
          context.interrupted = false;
          context.dispatchEvent(new Event("statechange"));
        }
      },
      suspend: async () => {
        for (const context of contexts) await context.suspend();
      },
    };
  });
  // The narrator starts to load when the page opens: it waits at its first step until the first
  // test releases it.
  step = holding();
  await page.goto("/");
  await page.evaluate(async (folderFiles) => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle("examples", { create: true });
    for (const { path, text } of folderFiles) {
      const parts = path.split("/");
      const name = parts.pop() ?? "";
      let folder = root;
      for (const part of parts) folder = await folder.getDirectoryHandle(part, { create: true });
      const writable = await (await folder.getFileHandle(name, { create: true })).createWritable();
      await writable.write(text);
      await writable.close();
    }
  }, EXAMPLES_FOLDER);
});

test.afterAll(async () => {
  await page.close();
});

/** The list of videos in the sidebar. */
const videos = () => page.getByRole("list", { name: "Videos" }).getByRole("button");

test("the page lists the real videos; one click opens a video's zip, narrates it and plays it", async () => {
  await expect(videos().filter({ hasText: VIDEO.title })).toHaveCount(1);
  const own = page.getByRole("region", { name: "Your own video" });
  await expect(own.getByRole("button", { name: "Open a folder" })).toBeVisible();
  await expect(own.getByRole("button", { name: "Open a .zip file" })).toBeVisible();
  // The default narrator started to load when the page opened, before the click: the setting
  // shows its first step.
  const setting = page.getByRole("radiogroup", { name: "Narrator" });
  await expect(setting.locator("label", { hasText: "tiny-voca (male) in this browser" })).toContainText(
    "Downloading the narrator, 0 of 29 MB",
  );
  // A slow narrator: it waits after each step of its start, and before its first speech. The
  // status line names each step inside the build's step, then the cue.
  gate = holding();
  await videos().filter({ hasText: VIDEO.title }).click();
  const status = page.locator(".statusbar");
  for (const text of STEPS) {
    const literal = text.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&");
    await expect(status).toHaveText(new RegExp(`^Narrating chapter 1 of \\d+: ${literal}$`), { timeout: 60_000 });
    // The next step: a new hold, then the release of this one.
    const before = step;
    step = holding();
    before?.release();
  }
  step?.release();
  step = null;
  await expect(status).toHaveText(/^Narrating chapter 1 of \d+: cue 1 of 1$/);
  gate.release();
  gate = null;
  // The opened zip's video is the same entry of the list, highlighted: it shows one time.
  await expect(videos().filter({ hasText: VIDEO.title })).toHaveCount(1);
  await expect(page.locator("nav ul button.on")).toHaveText(VIDEO.title);
  await expect(page.locator("main")).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  const position = () => page.getByRole("slider", { name: "Seek" }).inputValue().then(Number);
  await expect.poll(position, { timeout: 10_000 }).toBeGreaterThan(1);
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 3 * 60_000 });
  await expect(page.getByRole("alert")).toBeHidden();
  expect(spoken).not.toEqual([]);
});

test("the narrator setting: tiny-voca (male) by default, ready after its first speech, then the others", async () => {
  const setting = page.getByRole("radiogroup", { name: "Narrator" });
  await expect(setting.getByRole("radio")).toHaveCount(3);
  await expect(setting.getByRole("radio", { name: /^tiny-voca \(female\) in this browser/ })).toBeVisible();
  await expect(setting.getByRole("radio", { name: /^Kokoro in this browser/ })).toBeVisible();
  const male = setting.getByRole("radio", { name: /^tiny-voca \(male\) in this browser/ });
  await expect(male).toBeChecked();
  await expect(setting.locator("label", { hasText: "tiny-voca (male) in this browser" })).toContainText("Ready.");
  await expect(page.locator("nav .narrator .note")).toBeHidden();
});

test("a zip made by aula bundle opens with the file button, and plays to its end", async () => {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Open a .zip file" }).click();
  await (await chooser).setFiles(ZIP);
  await expect(page.locator("nav ul button.on")).toHaveText("Equity Formula");
  await expect(videos().filter({ hasText: VIDEO.title })).toHaveCount(1);
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  await expect(page.locator("main")).toHaveAttribute("data-playback", "ended", { timeout: 60_000 });
  await expect(page.getByRole("alert")).toBeHidden();
  await expect(page.locator(".stage svg path").first()).toBeAttached();
});

test("opening a folder lists its projects in place of the zip, each video one time", async () => {
  await page.getByRole("button", { name: "Open a folder" }).click();
  for (const example of EXAMPLES) {
    await expect(page.locator("nav ul button", { hasText: example.title }).first()).toBeVisible();
  }
  await expect(page.locator("nav ul button", { hasText: "Bank Funding and Solvency" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Open another folder \(now examples\)/ })).toBeVisible();
  // The real videos stay in the list: each shows one time.
  await expect(videos().filter({ hasText: VIDEO.title })).toHaveCount(1);
});

test("one click plays a video in the page while it narrates, waits at the narrated end, and plays to its end", async () => {
  // A slow narrator: the last paragraph of chapter 1 waits until the test releases it.
  const last = "So equity is the gap between them.";
  hold(last);
  await page.locator("nav ul button", { hasText: first.title }).first().click();
  const main = page.locator("main");
  const position = () => page.getByRole("slider", { name: "Seek" }).inputValue().then(Number);
  const chapter = page.getByRole("list", { name: "Chapters" }).getByRole("button").nth(1);
  // Playback starts and goes into chapter 1 before chapter 1 is fully narrated.
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await expect(page.locator(".stage > div[data-index]")).not.toHaveCount(0);
  await expect.poll(position, { timeout: 30_000 }).toBeGreaterThan(4);
  await expect(chapter).toHaveClass(/pending/);
  expect(spoken).not.toContain(last);
  // It waits at the narrated end, like a video that buffers.
  await expect(main).toHaveAttribute("data-playback", "waiting", { timeout: 30_000 });
  const waited = await position();
  expect(spoken).not.toContain(last);
  held?.release();
  // It continues once the rest is narrated.
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 30_000 });
  await expect.poll(position, { timeout: 10_000 }).toBeGreaterThan(waited + 1);
  await expect(chapter).not.toHaveClass(/pending/);
  held = null;
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  await expect(main).toHaveAttribute("data-playback", "ended", { timeout: 60_000 });
  await expect(page.getByRole("alert")).toBeHidden();
  expect(spoken).toContain(last);
});

test("a chapter with m.MathTex builds and plays in the page", async () => {
  await page.locator("nav ul button", { hasText: "Equity Formula" }).click();
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  await expect(page.getByRole("alert")).toBeHidden();
  await expect(page.locator(".chapters button.pending")).toHaveCount(0);
  await expect(page.locator(".stage svg path").first()).toBeAttached();
});

test("an edit in the folder: the page builds the changed chapter again", async () => {
  await page.locator("nav ul button", { hasText: first.title }).first().click();
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  const chapters = page.getByRole("list", { name: "Chapters" }).getByRole("button");
  await page.evaluate(async () => {
    let folder = await (await navigator.storage.getDirectory()).getDirectoryHandle("examples");
    folder = await folder.getDirectoryHandle("two-columns");
    const handle = await folder.getFileHandle("a-bank-in-two-columns.ts");
    const text = await (await handle.getFile()).text();
    const writable = await handle.createWritable();
    await writable.write(text.replace('heading: "A bank in two columns"', 'heading: "A bank in two columns, edited"'));
    await writable.close();
  });
  await expect(chapters.nth(1)).toContainText("edited", { timeout: 30_000 });
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  await expect(page.getByRole("alert")).toBeHidden();
});

/** Plays the first example, pauses it, hides the page (the system interrupts the audio), shows
 * it, and clicks play while the audio is still interrupted. When the interruption ends, the
 * clock must run again and the position must move on (#394). */
const playAfterTheBackground = async (mode: FakeAudio["mode"]): Promise<void> => {
  await page.evaluate((chosen) => {
    window.fakeAudio.mode = chosen;
  }, mode);
  await page.locator("nav ul button", { hasText: first.title }).first().click();
  const main = page.locator("main");
  const play = page.locator("main button.play");
  const position = () => page.getByRole("slider", { name: "Seek" }).inputValue().then(Number);
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await expect.poll(position, { timeout: 10_000 }).toBeGreaterThan(1);
  await play.click();
  await expect(main).toHaveAttribute("data-playback", "paused");
  const paused = await position();
  await page.evaluate(() => {
    window.fakeAudio.hide();
  });
  await page.evaluate(() => {
    window.fakeAudio.show();
  });
  await play.click();
  // The clock does not run during the interruption: playback waits for it.
  await expect(main).toHaveAttribute("data-playback", "waiting");
  await page.evaluate(() => {
    window.fakeAudio.end();
  });
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 10_000 });
  await expect.poll(position, { timeout: 10_000 }).toBeGreaterThan(paused + 1);
  await expect(page.getByRole("alert")).toBeHidden();
  await play.click();
  await expect(main).toHaveAttribute("data-playback", "paused");
};

test("after a pause and the background, play starts the sound again (resume() pending while interrupted)", async () => {
  await playAfterTheBackground("pending");
});

test("after a pause and the background, play starts the sound again (resume() rejected while interrupted)", async () => {
  await playAfterTheBackground("reject");
});

test("an error in the narrator worker stops the app with the error screen", async () => {
  failure = "the GPU device was lost";
  await page.locator("nav ul button", { hasText: first.title }).first().click();
  // A heading that the store does not have: the page asks the narrator for it.
  await page.evaluate(async () => {
    let folder = await (await navigator.storage.getDirectory()).getDirectoryHandle("examples");
    folder = await folder.getDirectoryHandle("two-columns");
    const handle = await folder.getFileHandle("a-bank-in-two-columns.ts");
    const text = await (await handle.getFile()).text();
    const writable = await handle.createWritable();
    await writable.write(
      text.replace(/heading: "A bank in two columns[^"]*"/, 'heading: "A bank in two columns, failed"'),
    );
    await writable.close();
  });
  const screen = page.getByRole("alert");
  await expect(screen).toContainText("The app stopped because of an error.", { timeout: 30_000 });
  await expect(screen).toContainText("the narrator stopped: the GPU device was lost");
  await expect(screen.getByRole("button", { name: "Reload" })).toBeVisible();
  // The error screen is the whole page: no player, no list.
  await expect(page.locator("main")).toHaveCount(0);
  await expect(page.locator("nav")).toHaveCount(0);
  failure = null;
});

test("an error thrown in a build step stops the app with the error screen and its place", async ({ browser }) => {
  // A page of its own, where the store of narrated cues in the build worker fails: the build
  // reads the store before it narrates a cue. So the narrator speaks no cue. The narrator starts
  // when the page opens: here its worker is a fake that does nothing, so that CI downloads no
  // model.
  const other = await browser.newPage();
  await other.addInitScript(() => {
    class IdleNarrator extends EventTarget {
      postMessage(): void {
        // The test asks for no speech.
      }
      terminate(): void {
        // Nothing to stop.
      }
    }
    Object.defineProperty(window, "Worker", {
      value: new Proxy(Worker, {
        construct: (real, args: [URL | string, WorkerOptions?]) =>
          /\/assets\/(?:tiny-voca-)?worker-[^/]*\.js$/.test(String(args[0]))
            ? new IdleNarrator()
            : Reflect.construct(real, args),
      }),
    });
  });
  const started = other.waitForEvent("worker", (worker) => worker.url().endsWith("/assets/build-worker.js"));
  await other.goto("/");
  // The store keys each cue by its SHA-256: with no digest, the build worker's code throws.
  await (
    await started
  ).evaluate(() => {
    Object.defineProperty(crypto.subtle, "digest", { value: undefined });
  });
  await other.getByRole("list", { name: "Videos" }).getByRole("button", { name: VIDEO.title }).click();
  const screen = other.getByRole("alert");
  await expect(screen).toContainText("The app stopped because of an error.", { timeout: 60_000 });
  await expect(screen).toContainText("crypto.subtle.digest is not a function");
  await expect(screen.locator(".place")).toHaveText(/^at \S+:\d+:\d+$/);
  await expect(screen.locator(".stack")).toContainText(/assets\/\S+\.js:\d+:\d+/);
  await expect(other.locator("main")).toHaveCount(0);
  // The button loads the page again: the app is back.
  await screen.getByRole("button", { name: "Reload" }).click();
  await expect(other.getByRole("list", { name: "Videos" }).getByRole("button", { name: VIDEO.title })).toBeVisible();
  await other.close();
});

test("a sound that does not start stops the app with the error screen", async () => {
  // The app stopped in the test before: load the page again and open the folder.
  await page.reload();
  await page.getByRole("button", { name: "Open a folder" }).click();
  await page.locator("nav ul button", { hasText: first.title }).first().click();
  const main = page.locator("main");
  const play = page.locator("main button.play");
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  await play.click();
  await expect(main).toHaveAttribute("data-playback", "paused");
  await page.evaluate(async () => {
    window.fakeAudio.failure = "the audio device is gone";
    await window.fakeAudio.suspend();
  });
  await play.click();
  const screen = page.getByRole("alert");
  await expect(screen).toContainText("The app stopped because of an error.");
  await expect(screen).toContainText("The sound could not start: the audio device is gone");
  await expect(page.locator("main")).toHaveCount(0);
});

test("a link with ?src= names the host, and opens its zip after one click", async () => {
  await page.goto(`/?src=videos/${VIDEO.name}.zip`);
  const open = page.getByRole("button", { name: "Open the video from 127.0.0.1:8766" });
  await expect(open).toBeVisible();
  await expect(page.locator("nav ul button.on")).toHaveCount(0);
  await open.click();
  await expect(page.locator("nav ul button.on")).toHaveText(VIDEO.title);
  await expect(videos().filter({ hasText: VIDEO.title })).toHaveCount(1);
  await expect(page.locator("main")).toHaveAttribute("data-build", "done", { timeout: 3 * 60_000 });
  await expect(page.getByRole("alert")).toBeHidden();
});
