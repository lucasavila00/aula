import { expect, test } from "../test.ts";
import { fakeNarrator } from "../narrator-swap.ts";
import { indicatorOnStage } from "../on-stage.ts";
import { VOICES } from "../../aula-narration/src/voices.ts";
import { press } from "../controls.ts";

// A pick of a voice while the video plays is one wait (#934), on the isolated page of `aula web
// examples`, with the real narrators. The download of the voice and the start of its model are
// slow: the test holds each one, and the speech of the cues of the chapter after the first one.
// From the pick to the first sound of the new voice, the indicator shows with no gap, names each
// step with the name of the voice, and the position does not move. While the start of the model
// waits, the picture of the old voice stays and the indicator is on the stage.

declare global {
  interface Window {
    /** Resolves when the test lets the narrator take the first request of the picked voice. */
    modelGate(): Promise<void>;
    /** Resolves when the test lets the narrator take the other requests of the picked voice. */
    speechGate(): Promise<void>;
    /** What the page shows at each animation frame from the start of the record. */
    record: { busy: string; playback: string; at: number; duration: number }[];
  }
}

const TITLE = "Another Voice";
const PICKED = "phonon/hugh";

/** A relay from the build to the page's narrator. It holds the first request of phonon/hugh (the
 * start of its model, from the view of the page) until `window.modelGate` resolves, and its other
 * requests until `window.speechGate` resolves. Playwright serializes it into the page: it uses
 * nothing from this module. */
function slowModel(): void {
  const voice = "phonon/hugh";
  window.aulaNarrator = (port, real) => {
    let asked = 0;
    port.addEventListener("message", ({ data }: MessageEvent<{ voice: string }>) => {
      const gate = data.voice !== voice ? Promise.resolve() : asked++ === 0 ? window.modelGate() : window.speechGate();
      void gate.then(() => {
        // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a MessagePort
        real.postMessage(data);
      });
    });
    real.addEventListener("message", ({ data }: MessageEvent<{ kind: string; samples?: Float32Array }>) => {
      port.postMessage(data, data.kind === "speech" && data.samples ? [data.samples.buffer] : []);
    });
    port.start();
    real.start();
  };
}

/** Records what the page shows at each animation frame: the text of the indicator, the playback
 * state, the position (the value of the seek bar) and the length of the video (its maximum). */
function startRecord(): void {
  window.record = [];
  const busy = document.querySelector("main .player .busy");
  const main = document.querySelector("main");
  const seek = document.querySelector<HTMLInputElement>('main .player input[aria-label="Seek"]');
  const frame = (): void => {
    window.record.push({
      busy: busy?.textContent ?? "",
      playback: main?.getAttribute("data-playback") ?? "",
      at: Number(seek?.value ?? 0),
      duration: Number(seek?.max ?? 0),
    });
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

test("a pick of a Phonon voice on the page of a video is one wait that names each step, and the video does not move", async ({
  page,
}) => {
  test.setTimeout(4 * 60_000);
  const model = Promise.withResolvers<void>();
  await page.exposeFunction("modelGate", () => model.promise);
  const speech = Promise.withResolvers<void>();
  await page.exposeFunction("speechGate", () => speech.promise);
  await fakeNarrator(page, slowModel);
  // The download of the biggest file of the voice waits for the test.
  const [modelFile] = VOICES[PICKED].files.toSorted((a, b) => b.bytes - a.bytes);
  const download = Promise.withResolvers<void>();
  const asked: string[] = [];
  await page.route(`**/${modelFile?.path ?? ""}`, async (route) => {
    asked.push(new URL(route.request().url()).pathname);
    await download.promise;
    await route.fallback();
  });
  await page.goto("/");
  // aula-voice first, so that the video plays before the pick.
  await press(page.getByRole("button", { name: "Settings" }));
  await page.getByRole("menuitem", { name: /^Narrator/ }).click();
  await page
    .getByRole("dialog", { name: "Narrator" })
    .getByRole("button", { name: "aula-voice (female)", exact: true })
    .click();
  // A click on the video puts its URL in the history: the page is at /voice-phonon/ from now.
  await page.getByRole("button", { name: TITLE }).click();
  await expect(page).toHaveURL(/\/voice-phonon\/$/);
  const main = page.locator("main");
  await expect(main).toHaveAttribute("data-playback", "playing", { timeout: 60_000 });
  // The build of aula-voice is complete before the pick. Else the old voice can wait for the speech
  // or the drawing of chapter 1 before the pick, and that wait is not part of the wait of the pick.
  await expect(main).toHaveAttribute("data-build", "done", { timeout: 60_000 });
  const seek = page.getByRole("slider", { name: "Seek" });
  await expect.poll(async () => Number(await seek.inputValue()), { timeout: 30_000 }).toBeGreaterThan(0.5);
  const canvas = page.locator("main .player .stage canvas");
  await expect(canvas).toBeVisible();
  await page.evaluate(startRecord);
  await press(page.getByRole("button", { name: "Settings" }));
  await page.getByRole("menuitem", { name: /^Narrator/ }).click();
  await page
    .getByRole("dialog", { name: "Narrator" })
    .getByRole("button", { name: "Hugh (male)", exact: true })
    .click();
  const busy = page.locator("main .player .busy");
  await expect(busy).toHaveText(/^Loading the voice Hugh… \d+%$/);
  download.resolve();
  await expect(busy).toHaveText("Starting the voice Hugh…", { timeout: 60_000 });
  await test.step("a change of voice while it plays: the picture stays, and the indicator on the stage says that the voice starts", async () => {
    await expect(page.locator(".build-tag .playing-voice")).toHaveText(`voice ${PICKED}`, { timeout: 60_000 });
    await expect(busy).toHaveText("Starting the voice Hugh…");
    await indicatorOnStage(page);
    await expect(canvas).toBeVisible();
  });
  model.resolve();
  // The drawing of the chapter after the title card waits for the speech of each of its cues:
  // the indicator says so, with the count of the cues that have it.
  await expect(busy).toHaveText(/^Making the speech of chapter 1… \d+\/\d+ cues?$/, { timeout: 60_000 });
  speech.resolve();
  await expect(page.locator(".build-tag .playing-voice")).toHaveText(`voice ${PICKED}`, { timeout: 60_000 });
  // The new voice plays: the position moves on from the place of the pick.
  const picked = (await page.evaluate(() => window.record)).find((f) => f.busy !== "")?.at ?? 0;
  await expect.poll(async () => Number(await seek.inputValue()), { timeout: 2 * 60_000 }).toBeGreaterThan(picked + 0.5);
  await expect(busy).toBeEmpty();
  const frames = await page.evaluate(() => window.record);
  // The frames from the pick to the first sound of the new voice: the indicator shows on each
  // one, with no gap. After the pick, the first empty indicator is the end of the wait.
  const start = frames.findIndex((f) => f.busy !== "");
  const end = frames.findIndex((f, i) => i > start && f.busy === "");
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  const wait = frames.slice(start, end);
  // No wait after it: each later frame has an empty indicator. The texts of a later wait, if any,
  // with the position, say which step it was.
  const later = frames.slice(end).filter((f) => f.busy !== "");
  expect(later.map((f) => `${f.busy} at ${f.at.toFixed(2)}`).filter((t, i, all) => all[i - 1] !== t)).toEqual([]);
  // The steps, in order, each one its own text: the download, the start, then the drawing and the
  // speech. No text names the id of the voice, and none says 100%.
  const steps = wait.map((f) => f.busy).filter((text, i, all) => all[i - 1] !== text);
  const kinds = steps.map((text) =>
    /^Loading the voice Hugh… \d+%$/.test(text)
      ? "download"
      : text === "Starting the voice Hugh…"
        ? "start"
        : /^Making the speech of (the title card|chapter \d+)… \d+\/\d+ cues?$/.test(text)
          ? "speak"
          : /^Drawing (the title card|chapter \d+)…$/.test(text)
            ? "draw"
            : text.startsWith("Making the narration…")
              ? "speech"
              : text,
  );
  expect(kinds.filter((kind, i, all) => all[i - 1] !== kind).slice(0, 2)).toEqual(["download", "start"]);
  for (const kind of kinds) expect(["download", "start", "speak", "draw", "speech"]).toContain(kind);
  expect(steps.some((text) => text.includes("100%") || text.includes("phonon/"))).toBe(false);
  // The position did not move during the wait, and the viewer still wanted playback. When the
  // new voice draws a chapter before the position with another length, the timeline moves: the
  // position keeps its place in its chapter, and the length of the video changes with it. So
  // between two frames with the same length, the position is the same.
  for (const [i, f] of wait.entries()) {
    const before = wait[i - 1];
    if (before?.duration === f.duration) expect(f.at).toBe(before.at);
    expect(f.playback).toBe("playing");
  }
  // The files of the voice came from the site root, not from the path of the video.
  expect(asked).toEqual([`/aula-assets/${modelFile?.path ?? ""}`]);
});
