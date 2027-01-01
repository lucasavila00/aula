import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { Locator, Page } from "@playwright/test";
import type { VideoTimes } from "aula-contract";

import { BUFFER } from "@beff/aula-player/playback";
import { openPlaylist, playlistItems } from "../test.ts";
import { expect, test } from "@playwright/test";
import { fakeVoice } from "../fake-voice.ts";
import { pageDataIn } from "../site-names.ts";
import { FIXTURES_SITE } from "../sites.ts";

// The seek bar shows the ready parts of the video and the part that the build makes now (#1025),
// on the site of the fixtures, with a slow fake voice that the test controls: it holds each
// speech until the test answers it.
//
// - Playback starts when the ready part passes the position by the buffer of the start rule, and
//   the ready fill grows with each sentence: the intro alone is longer than the buffer.
// - A seek into a ready part plays with no wait; a seek outside one waits, with the indicator and
//   the stripes of the part that is being made.
// - The tooltip of the bar and the text of the slider give the state in words.

declare global {
  interface Window {
    /** Resolves when the test lets the voice speak one sentence. */
    speechGate(): Promise<void>;
    /** What the seek bar showed at each animation frame, while the test records it. */
    barLog: { fill: number; ahead: number; playback: string }[];
    /** Set to stop the record of `barLog`. */
    barStop: boolean;
    /** The texts of the loading indicator, with the position, since the test started to watch it. */
    sawBusy: string[];
    /** The farthest end of a ready part that the bar showed: the voice spoke nothing after it. */
    farthest: number;
  }
}

test.describe.configure({ mode: "serial" });

const VIDEO = "Bank Funding and Solvency";

/** A fake voice that gives each speech when `window.speechGate` resolves. Playwright serializes it into the page: it uses
 * nothing from this module. */
function gatedVoice(): void {
  window.testVoice = async (length) => {
    await window.speechGate();
    return new Float32Array(length);
  };
}

let page: Page;
/** The speeches that the voice holds; with `speakAll`, it holds none. */
const held: (() => void)[] = [];
let speakAll = false;

/** Answers every held speech, and from now on each speech at once. */
const speakFreely = (): void => {
  speakAll = true;
  for (const answer of held.splice(0)) answer();
};

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  await page.exposeFunction("speechGate", async () => {
    if (speakAll) return;
    const { promise, resolve } = Promise.withResolvers<void>();
    held.push(resolve);
    await promise;
  });
  await fakeVoice(page, gatedVoice, 0);
  await page.goto("/bank-funding-and-solvency/");
});

test.afterAll(async () => {
  speakFreely();
  // A failed beforeAll opened no page.
  await page?.close();
});

/** A part of the video in seconds. */
interface Span {
  start: number;
  end: number;
}

/** The parts that the bar keeps in `data-span` of `selector`, in seconds ("start-end", apart with
 * a space). Playwright serializes it into the page: it uses nothing from this module. */
function spans(selector: string): { start: number; end: number }[] {
  const text = document.querySelector(selector)?.getAttribute("data-span") ?? "";
  return text
    .split(" ")
    .filter((part) => part !== "")
    .map((part) => {
      const [start = 0, end = 0] = part.split("-").map(Number);
      return { start, end };
    });
}

/** What the seek bar shows: the ready parts, the part that is being made (or null), the length
 * and the position. */
const bar = async (): Promise<{
  parts: Span[];
  making: Span | null | undefined;
  duration: number;
  position: number;
}> => {
  const [parts, making, seek] = await Promise.all([
    page.evaluate(spans, ".bar .ready"),
    page.evaluate(spans, ".bar .making"),
    page.evaluate(() => {
      const input = document.querySelector<HTMLInputElement>(".seek");
      if (!input) throw new Error("no seek bar");
      return { duration: Number(input.max), position: Number(input.value) };
    }),
  ]);
  return { parts, making: making[0], ...seek };
};

/** The ready parts once the sound is made and the bar shows its last state: two reads of the bar,
 * 500 ms apart, are the same. */
const settled = async (): Promise<Awaited<ReturnType<typeof bar>>> => {
  await expect(main()).toHaveAttribute("data-working", "false", { timeout: 60_000 });
  let last = "";
  await expect
    .poll(
      async () => {
        const now = JSON.stringify((await bar()).parts);
        const same = now === last;
        last = now;
        return same;
      },
      { timeout: 30_000, intervals: [500] },
    )
    .toBe(true);
  return bar();
};

/** Where the ready part from `at` ends: `at` when it is not in a ready part. */
const readyFrom = (parts: Span[], at: number): number =>
  parts.find((part) => part.start <= at + 1e-6 && at < part.end)?.end ?? at;

/** The second where each chapter of the video starts, and a second in its first word, from the times of the site. */
const chapterTimes = (): { start: number; word: number }[] => {
  const [mix] = Object.values(pageDataIn(join(FIXTURES_SITE, "bank-funding-and-solvency")).videos);
  const [times = ""] = Object.values(mix?.times ?? {});
  const { chapters }: VideoTimes = JSON.parse(readFileSync(join(FIXTURES_SITE, "aula-mix", times), "utf8"));
  let end = 0;
  return chapters.map(({ samples, cues }) => {
    const start = end;
    end += samples;
    // A cue starts 0.15 s before its first sound.
    return { start: start / 48_000, word: (cues[1]?.start ?? start) / 48_000 + 0.2 };
  });
};

/** The first word of a chapter after the farthest place that was ever ready: the voice spoke none
 * of its sentences, so a seek there waits for the voice. The card before it is silent, so it is ready with no
 * voice. The last such chapter with `last`, else the first. */
const fresh = async (last: boolean): Promise<number> => {
  const farthest = await page.evaluate(() => window.farthest);
  const chapters = chapterTimes();
  const after = chapters.filter(({ start }) => start > farthest + 0.5);
  const found = last ? after.at(-1) : after[0];
  if (found == null) throw new Error(`no chapter after ${String(farthest)} s: ${JSON.stringify(chapters)}`);
  return found.word;
};

/** Seeks to `seconds`, as the viewer does when they let go of the seek bar. */
const seek = async (seconds: number): Promise<void> => {
  await page.evaluate((to) => {
    const element = document.querySelector<HTMLInputElement>(".seek");
    if (!element) throw new Error("no seek bar");
    element.value = String(to);
    element.dispatchEvent(new Event("change", { bubbles: true }));
  }, seconds);
};

/** Moves the pointer over the seek bar at video second `seconds`. */
const hover = async (seconds: number, duration: number): Promise<void> => {
  const box = await page.locator("main .seek").boundingBox();
  if (!box) throw new Error("the seek bar has no box");
  await page.mouse.move(box.x + (seconds / duration) * box.width, box.y + box.height / 2);
};

const main = (): Locator => page.locator("main");
const indicator = (): Locator => page.locator("main .player .busy");
const tip = (): Locator => page.locator("main .track .tip");
const slider = (): Locator => page.getByRole("slider", { name: "Seek" });

test("a slow voice: playback starts when the ready fill passes the position by the buffer, and the fill grows as the voice speaks", async () => {
  await openPlaylist(page);
  const video = playlistItems(page).filter({ hasText: VIDEO });
  await expect(video).toBeVisible({ timeout: 60_000 });
  // The splash can be there still: the click goes under it.
  await video.evaluate((element) => {
    element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, composed: true }));
  });
  // The farthest end of a ready part, at each animation frame, for the whole page.
  await page.evaluate(() => {
    window.farthest = 0;
    const farthest = (): void => {
      const text = document.querySelector(".bar .ready")?.getAttribute("data-span") ?? "";
      for (const part of text.split(" ")) {
        window.farthest = Math.max(window.farthest, Number(part.split("-")[1] ?? 0));
      }
      requestAnimationFrame(farthest);
    };
    farthest();
  });
  // The record of the bar at each animation frame, until the test stops it.
  await page.evaluate(() => {
    window.barLog = [];
    window.barStop = false;
    const record = (): void => {
      const position = Number(document.querySelector<HTMLInputElement>(".seek")?.value ?? 0);
      const text = document.querySelector(".bar .ready")?.getAttribute("data-span") ?? "";
      let fill = 0;
      let ahead = 0;
      for (const part of text.split(" ").filter((each) => each !== "")) {
        const [start = 0, end = 0] = part.split("-").map(Number);
        fill += end - start;
        if (start <= position + 1e-6 && position < end) ahead = end - position;
      }
      window.barLog.push({ fill, ahead, playback: document.querySelector("main")?.dataset["playback"] ?? "" });
      if (!window.barStop) requestAnimationFrame(record);
    };
    record();
  });
  // No sentence is spoken: the player waits, and the bar shows the part that is being made.
  await expect(indicator()).toHaveText(/…/, { timeout: 60_000 });
  await expect(page.locator("main .bar .making")).toHaveAttribute("data-span", /^[\d.]+-[\d.]+$/, {
    timeout: 60_000,
  });
  // The voice speaks one sentence at a time, until the sound starts.
  await expect
    .poll(
      async () => {
        held.shift()?.();
        return main().getAttribute("data-playback");
      },
      { timeout: 30_000, intervals: [300] },
    )
    .toBe("playing");
  speakFreely();
  // The voice goes on: the fill grows after the start.
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const start = window.barLog.find((frame) => frame.playback === "playing")?.fill ?? 0;
          return (window.barLog.at(-1)?.fill ?? 0) > start;
        }),
      { timeout: 30_000 },
    )
    .toBe(true);
  await page.evaluate(() => {
    window.barStop = true;
  });
  const log = await page.evaluate(() => window.barLog);
  const waited = log.filter((frame) => frame.playback === "starting");
  expect(waited.length, "the player waited for the voice").toBeGreaterThan(0);
  expect(waited.every((frame) => frame.ahead < BUFFER)).toBe(true);
  const first = log.find((frame) => frame.playback === "playing");
  expect(first?.ahead, "the ready part passes the position by the buffer when playback starts").toBeGreaterThanOrEqual(
    BUFFER - 0.01,
  );
});

test("a seek into a ready part plays with no wait; a seek outside a ready part waits, with the indicator and the part that is being made, in words", async () => {
  const { parts, position, duration } = await settled();
  // A place in a ready part away from the position, with 5 s of ready sound after it: the test
  // ends before playback comes to the end of the part.
  const into = [...parts.map((part) => part.start + 0.1), position + 3].find(
    (at) => Math.abs(at - position) > 1 && readyFrom(parts, at) - at > Math.max(BUFFER, 5),
  );
  if (into == null) throw new Error(`no ready part to seek into: ${JSON.stringify(parts)}`);
  await page.evaluate(() => {
    window.sawBusy = [];
    const look = (): void => {
      const text = document.querySelector("main .busy")?.textContent ?? "";
      const at = document.querySelector<HTMLInputElement>(".seek")?.value ?? "";
      if (text !== "") window.sawBusy.push(`${text} at ${at} s`);
    };
    new MutationObserver(look).observe(document.querySelector("main") ?? document, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  });
  await seek(into);
  await expect.poll(async () => (await bar()).position, { timeout: 10_000 }).toBeGreaterThan(into + 0.3);
  await expect(main()).toHaveAttribute("data-playback", "playing");
  expect(await page.evaluate(() => window.sawBusy), `the indicator showed on a seek to ${String(into)} s`).toEqual([]);

  // A chapter that the voice did not speak: the tooltip says that it is not made yet.
  speakAll = false;
  const out = await fresh(false);
  expect(readyFrom((await bar()).parts, out), "the chapter is not ready").toBe(out);
  await hover(out + 0.5, duration);
  await expect(tip()).toHaveText(/^\d+:\d\d · .+ · Not ready yet$/);
  // A seek there waits: the indicator shows, the stripes are on the part that is being made, the
  // tooltip there names the step, and the slider text says that nothing is ready.
  await seek(out);
  await expect(indicator()).toHaveText(/…/);
  await expect(slider()).toHaveAttribute("aria-valuetext", /, not ready$/);
  await expect.poll(async () => (await bar()).making, { timeout: 10_000 }).not.toBeNull();
  const making = (await bar()).making;
  expect(making?.start).toBeLessThanOrEqual(out + 0.01);
  expect(making?.end).toBeGreaterThan(out);
  await expect
    .poll(
      async () => {
        const now = (await bar()).making;
        if (now) await hover((now.start + now.end) / 2, duration);
        return tip().textContent();
      },
      { timeout: 10_000 },
    )
    .toMatch(/^\d+:\d\d · .+ · (Loading|Preparing) .+…/);
  speakFreely();
  await expect(indicator()).toBeEmpty({ timeout: 30_000 });
  await expect.poll(async () => (await bar()).position, { timeout: 10_000 }).toBeGreaterThan(out + 0.3);
});
