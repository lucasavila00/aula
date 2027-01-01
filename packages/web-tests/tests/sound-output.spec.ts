import { fileURLToPath } from "node:url";

import type { FromOutput, SoundOutput } from "@beff/aula-voice/prepared";
import { speechPiece } from "@beff/aula-voice/test";
import { expect, type Page } from "@playwright/test";
import { build } from "rolldown";

import { siteServer } from "../site-server.ts";
import { test } from "../test.ts";

// The sound output of @beff/aula-voice in a page with nothing else, on the real audio element of each browser. Each piece of the
// sound is the same sentence.

declare global {
  interface Window {
    output: SoundOutput;
    /** The messages of the output. */
    told: FromOutput[];
    /** The errors of the output. */
    failures: string[];
    /** Sends the pieces from `first` to before `end`, with all the sound up to there. */
    give(
      generation: number,
      first: number,
      end: number,
      how: { last?: boolean | null | undefined; drop?: number[] | null | undefined },
    ): Promise<void>;
    /** The bytes of each piece, as long as something holds them. */
    bytes: WeakRef<Uint8Array>[];
    audio: HTMLAudioElement;
    /** The URLs that the page made and did not free. */
    urls: number;
  }
}

/** The page. `first` is its script before the output: a change of the browser. */
const html = (length: number, first: string): string => `<!DOCTYPE html>
<button>Start</button>
<script type="module">
  window.told = [];
  window.failures = [];
  window.bytes = [];
  window.urls = 0;
  addEventListener("unhandledrejection", (event) => window.failures.push(String(event.reason)));
  addEventListener("error", (event) => window.failures.push(String(event.error)));
  const { createObjectURL, revokeObjectURL } = URL;
  URL.createObjectURL = (source) => (window.urls++, createObjectURL.call(URL, source));
  URL.revokeObjectURL = (url) => (window.urls--, revokeObjectURL.call(URL, url));
  window.Audio = class extends Audio {
    constructor() {
      super();
      window.audio = this;
    }
  };
  ${first}
  const { soundOutput } = await import("/output.js");
  window.output = soundOutput(window);
  window.output.listen((message) => window.told.push(message));
  const look = () => (window.output.check(), requestAnimationFrame(look));
  requestAnimationFrame(look);
  window.give = async (generation, first, end, { last = false, drop = [] }) => {
    const pieces = [];
    for (let index = first; index < end; index++) {
      const start = index * ${String(length)};
      const bytes = new Uint8Array(await (await fetch("/piece/" + start)).arrayBuffer());
      window.bytes[index] = new WeakRef(bytes);
      pieces.push({ index, start, length: ${String(length)}, bytes });
    }
    window.output.send({ kind: "audio", generation, pieces, drop, limit: end * ${String(length)}, last });
  };
  document.querySelector("button").onclick = () => void window.output.resume();
  document.body.dataset.ready = "";
</script>`;

/** The speech of a piece, and the script of the output. */
const made = test.extend<object, { sound: Awaited<ReturnType<typeof speechPiece>>; script: string }>({
  sound: [
    // oxlint-disable-next-line no-empty-pattern -- Playwright reads the fixtures that a fixture uses from its first argument
    async ({}, use) => {
      await use(await speechPiece("A bank keeps a part of each deposit."));
    },
    { scope: "worker" },
  ],
  script: [
    // oxlint-disable-next-line no-empty-pattern -- as above
    async ({}, use) => {
      const input = fileURLToPath(import.meta.resolve("@beff/aula-voice/prepared"));
      const { output } = await build({ input, platform: "browser", write: false, output: { codeSplitting: false } });
      await use(output[0].code);
    },
    { scope: "worker" },
  ],
});

/** The seconds to wait for the sound: a play that never comes fails fast. */
const WAIT = { timeout: 10_000 };

const outputTest = made.extend<{ first: string; open: number }>({
  first: ["", { option: true }],
  /** The samples of a piece, when the page is open. */
  open: async ({ page, sound, script, first }, give) => {
    await using site = await siteServer(".", (path, response) => {
      const start = /^\/piece\/(\d+)$/.exec(path)?.[1];
      const [type, body] =
        start != null
          ? ["application/octet-stream", sound.bytes(Number(start))]
          : path === "/output.js"
            ? ["text/javascript", script]
            : ["text/html", html(sound.length, first)];
      response.setHeader("Content-Type", type);
      response.end(body);
      return true;
    });
    await page.goto(site.url);
    await expect(page.locator("body")).toHaveAttribute("data-ready", "");
    await give(sound.length);
  },
});

/** Sends a play from `at` (samples), or a pause. */
const play = (page: Page, id: number, at: number): Promise<void> =>
  page.evaluate(
    (command) => {
      window.output.send({ kind: "play", ...command });
    },
    { id, at: Math.round(at) },
  );
const pause = (page: Page, id: number): Promise<void> =>
  page.evaluate((command) => {
    window.output.send({ kind: "pause", id: command });
  }, id);

/** The place of the output now: that of its last message, and of the element in its region. */
const place = (page: Page) =>
  page.evaluate(() => {
    const last = window.told.findLast((message) => message.kind === "segment");
    return {
      id: last?.id,
      moving: last?.moving ?? false,
      at: last?.at ?? 0,
      element: (window.audio.currentTime % 100_000) * 48_000,
      paused: window.audio.paused,
    };
  });

/** Waits until command `id` plays, and checks that it goes on from `from` (samples) for some time. */
async function plays(page: Page, id: number, from: number): Promise<void> {
  await expect.poll(() => place(page), WAIT).toMatchObject({ id, moving: true, paused: false });
  const before = await place(page);
  expect(Math.abs(before.at - from)).toBeLessThan(0.3 * 48_000);
  await expect.poll(async () => (await place(page)).element, WAIT).toBeGreaterThan(before.element + 0.4 * 48_000);
  expect(await place(page)).toMatchObject({ id, moving: true, paused: false });
}

/** Waits for the message that the sound of command `id` came to its limit, and gives its place. */
async function stalls(page: Page, id: number): Promise<number | null | undefined> {
  const stall = () =>
    page.evaluate((command) => window.told.findLast((one) => one.kind === "stalled" && one.id === command), id);
  await expect.poll(stall, WAIT).toBeTruthy();
  const message = await stall();
  return message?.kind === "stalled" ? message.at : null;
}

outputTest("a play that the page sends when the browser lets it play goes on", async ({ page, open }) => {
  await page.evaluate(() => window.give(1, 0, 3, {}));
  await page.evaluate((at) => {
    window.output.changed(() => {
      window.output.send({ kind: "play", id: 1, at });
    });
  }, open);
  await page.getByRole("button").click();
  await plays(page, 1, open);
});

outputTest(
  "a click that only starts the sound plays no speech, and the page frees the URL of it",
  async ({ page, open }) => {
    expect(open).toBeGreaterThan(0);
    await page.evaluate(() => window.give(1, 0, 3, {}));
    await expect.poll(() => page.evaluate(() => window.audio.buffered.length), WAIT).toBe(2);
    await page.evaluate(() => {
      window.audio.addEventListener("play", () => {
        if (window.audio.currentTime >= 1) window.failures.push("speech");
      });
    });
    await page.getByRole("button").click();
    await expect.poll(() => page.evaluate(() => window.output.running()), WAIT).toBe(true);
    await expect.poll(async () => (await place(page)).paused, WAIT).toBe(true);
    expect(await page.evaluate(() => [window.failures, window.urls])).toEqual([[], 0]);
    await play(page, 1, 0);
    await plays(page, 1, 0);
  },
);

outputTest("seeks, and a pause, go while a play waits for its sound", async ({ page, open }) => {
  await page.evaluate(() => window.give(1, 0, 1, {}));
  await page.getByRole("button").click();
  await play(page, 1, 0);
  expect(await stalls(page, 1)).toBe(open);
  const messages = await page.evaluate(() => window.told.length);
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.told.length)).toBe(messages);
  // The sound goes on alone with the next piece.
  await page.evaluate(() => window.give(1, 1, 2, {}));
  await plays(page, 1, open);
  await expect.poll(() => stalls(page, 1), WAIT).toBe(2 * open);
  const end = (await place(page)).element;
  await pause(page, 2);
  // No sound is there: the play of the element waits.
  await play(page, 3, end);
  await page.waitForTimeout(200);
  await play(page, 4, 0.5 * 48_000);
  await play(page, 5, 0.25 * 48_000);
  await plays(page, 5, 0.25 * 48_000);

  await stalls(page, 5);
  await pause(page, 6);
  await play(page, 7, (await place(page)).element);
  await page.waitForTimeout(200);
  await pause(page, 8);
  await page.evaluate(() => window.give(1, 2, 3, {}));
  await page.waitForTimeout(500);
  expect(await place(page)).toMatchObject({ id: 8, moving: false, paused: true });
  await play(page, 9, open);
  await plays(page, 9, open);
});

outputTest(
  "after the end: the sound plays again, goes on with a late piece, and a second text plays",
  async ({ page, open }) => {
    await page.evaluate(() => window.give(1, 0, 1, { last: true }));
    await page.getByRole("button").click();
    await play(page, 1, 0);
    expect(await stalls(page, 1)).toBe(open);
    await play(page, 2, 0.5 * 48_000);
    await plays(page, 2, 0.5 * 48_000);
    expect(await stalls(page, 2)).toBe(open);

    // The page wants sound, so the late piece plays with no new command.
    await page.evaluate(() => window.give(1, 1, 2, { last: true }));
    await plays(page, 2, open);
    await expect.poll(() => stalls(page, 2), WAIT).toBe(2 * open);

    await page.evaluate(() => window.give(2, 0, 2, { last: true }));
    await play(page, 3, 0);
    await plays(page, 3, 0);
    // A text after the end, many times: its first piece and its play come together.
    for (let generation = 3; generation < 9; generation++) {
      const id = 10 * generation;
      await play(page, id, 2 * open - 0.4 * 48_000);
      expect(await stalls(page, id)).toBe(2 * open);
      await pause(page, id + 1);
      await page.evaluate(
        async ([text, command]) => {
          await window.give(text, 0, 2, { last: true });
          window.output.send({ kind: "play", id: command, at: 0 });
        },
        [generation, id + 2] as const,
      );
      await expect.poll(() => place(page), WAIT).toMatchObject({ id: id + 2, moving: true });
    }
    // A play from the end tells it at once.
    await play(page, 4, 2 * open);
    expect(await stalls(page, 4)).toBe(2 * open);
  },
);

outputTest("a seek that the page did not make goes back to the sound", async ({ page, open }) => {
  await page.evaluate(() => window.give(1, 0, 3, {}));
  await page.getByRole("button").click();
  await play(page, 1, 0);
  await plays(page, 1, 0);
  await page.evaluate(() => {
    window.audio.currentTime += 5_000;
  });
  await page.waitForTimeout(500);
  const back = await place(page);
  expect(back.element).toBeLessThan(3 * open);
  await expect.poll(async () => (await place(page)).element, WAIT).toBeGreaterThan(back.element + 0.4 * 48_000);
  // The same while it is paused.
  await pause(page, 2);
  const { element } = await place(page);
  await page.evaluate(() => {
    window.audio.currentTime += 5_000;
  });
  await expect.poll(async () => Math.abs((await place(page)).element - element), WAIT).toBeLessThan(0.3 * 48_000);
  expect(await place(page)).toMatchObject({ moving: false, paused: true });
});

outputTest("the page holds no piece that it dropped, when the element has it no more", async ({ page, open }) => {
  const count = Math.ceil((50 * 48_000) / open);
  await page.evaluate((end) => window.give(1, 0, end, {}), count);
  await page.getByRole("button").click();
  await play(page, 1, 0);
  await plays(page, 1, 0);
  const left = async (): Promise<number> => {
    await page.requestGC();
    return page.evaluate(() => window.bytes.slice(0, 5).filter((one) => one.deref() != null).length);
  };
  expect(await left()).toBe(5);
  await page.evaluate((end) => window.give(1, end, end, { drop: [0, 1, 2, 3, 4] }), count);
  // The element still has them: they are near.
  await play(page, 2, 45 * 48_000);
  await plays(page, 2, 45 * 48_000);
  await expect.poll(() => page.evaluate(() => window.audio.buffered.start(0) % 100_000), WAIT).toBeGreaterThan(20);
  await expect.poll(left, WAIT).toBe(0);
});

for (const [name, first] of [
  ["a browser with no MediaSource", "window.MediaSource = window.ManagedMediaSource = undefined;"],
  [
    "a browser that does not take the sound",
    'for (const Source of [window.MediaSource, window.ManagedMediaSource]) if (Source) Source.prototype.addSourceBuffer = () => { throw new Error("no FLAC"); };',
  ],
  ["a play that fails", 'window.Audio.prototype.play = () => Promise.reject(new Error("no device"));'],
] as const)
  outputTest.describe(name, () => {
    outputTest.use({ first });
    outputTest("is an error of the output", async ({ page, open }) => {
      expect(open).toBeGreaterThan(0);
      await page.getByRole("button").click();
      const failures = () => page.evaluate(() => window.failures);
      // Nothing takes the error in this page, so it goes to the page.
      await expect.poll(failures, WAIT).toHaveLength(1);
      await play(page, 1, 0);
      await page.waitForTimeout(200);
      expect(await failures()).toHaveLength(1);
      expect((await failures())[0]).toMatch(/no MediaSource|no FLAC|no device/);
    });
  });
