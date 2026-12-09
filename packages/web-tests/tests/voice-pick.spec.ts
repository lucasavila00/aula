import { expect, test } from "../test.ts";
import { fakeNarrator } from "../narrator-swap.ts";
import { VOICES } from "../../aula-narration/src/voices.ts";

// A pick of a voice while the video plays is one wait (#934), on the isolated page of `aula web
// examples`, with the real narrators. The download of the voice and the start of its model are
// slow: the test holds each one. From the pick to the first sound of the new voice, the indicator
// shows with no gap, names each step with the name of the voice, and the position does not move.

declare global {
  interface Window {
    /** Resolves when the test lets the narrator take the requests of the picked voice. */
    modelGate(): Promise<void>;
    /** What the page shows at each animation frame from the start of the record. */
    record: { busy: string; playback: string; at: number }[];
  }
}

const TITLE = "Another Voice";
const PICKED = "phonon/hugh";

/** A relay from the build to the page's narrator. It holds the requests of phonon/hugh (the start
 * of its model, from the view of the page) until `window.modelGate` resolves, and each request
 * after them, in order. Playwright serializes it into the page: it uses nothing from this module. */
function slowModel(): void {
  const voice = "phonon/hugh";
  window.aulaNarrator = (port, real) => {
    let held: unknown[] | null = null;
    port.addEventListener("message", ({ data }: MessageEvent<{ voice: string }>) => {
      if (held) {
        held.push(data);
        return;
      }
      if (data.voice !== voice) {
        // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a MessagePort
        real.postMessage(data);
        return;
      }
      const queue: unknown[] = [data];
      held = queue;
      void window.modelGate().then(() => {
        held = null;
        // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a MessagePort
        for (const message of queue) real.postMessage(message);
      });
    });
    // The answers go back as copies: the samples of a speech can be in shared memory, which a
    // message cannot transfer (Firefox).
    real.addEventListener("message", ({ data }: MessageEvent<unknown>) => {
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a MessagePort
      port.postMessage(data);
    });
    port.start();
    real.start();
  };
}

/** Records what the page shows at each animation frame: the text of the indicator, the playback
 * state and the position (the value of the seek bar). */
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
  await page.getByRole("button", { name: "Settings" }).click();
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
  const seek = page.getByRole("slider", { name: "Seek" });
  await expect.poll(async () => Number(await seek.inputValue()), { timeout: 30_000 }).toBeGreaterThan(0.5);
  await page.evaluate(startRecord);
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("menuitem", { name: /^Narrator/ }).click();
  await page
    .getByRole("dialog", { name: "Narrator" })
    .getByRole("button", { name: "Hugh (male)", exact: true })
    .click();
  const busy = page.locator("main .player .busy");
  await expect(busy).toHaveText(/^Loading the voice Hugh… \d+%$/);
  download.resolve();
  await expect(busy).toHaveText("Starting the voice Hugh…", { timeout: 60_000 });
  model.resolve();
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
  const at = wait[0]?.at ?? 0;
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
        : /^Drawing (the title card|chapter \d+)…$/.test(text)
          ? "draw"
          : text.startsWith("Making the narration…")
            ? "speech"
            : text,
  );
  expect(kinds.filter((kind, i, all) => all[i - 1] !== kind).slice(0, 2)).toEqual(["download", "start"]);
  for (const kind of kinds) expect(["download", "start", "draw", "speech"]).toContain(kind);
  expect(steps.some((text) => text.includes("100%") || text.includes("phonon/"))).toBe(false);
  // The position did not move during the wait, and the viewer still wanted playback.
  for (const f of wait) {
    expect(f.at).toBeCloseTo(at, 1);
    expect(f.playback).toBe("playing");
  }
  // The files of the voice came from the site root, not from the path of the video.
  expect(asked).toEqual([`/aula-assets/${modelFile?.path ?? ""}`]);
});
