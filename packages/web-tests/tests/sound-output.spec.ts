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
    /** The number of changes that added sound to the element. */
    appends: number;
    /** True when the browser plays only in a click from now on. */
    refuses: boolean;
    /** True when a pause comes late from now on ("a browser that pauses late"). */
    pausesLate?: boolean | null | undefined;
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
  window.appends = 0;
  window.refuses = false;
  const { appendBuffer } = SourceBuffer.prototype;
  SourceBuffer.prototype.appendBuffer = function (bytes) {
    window.appends++;
    appendBuffer.call(this, bytes);
  };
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
    play() {
      if (window.refuses && !window.clicks) return Promise.reject(new DOMException("no click", "NotAllowedError"));
      window.refuses = false;
      return super.play();
    }
  };
  ${first}
  const { soundOutput } = await import("/output.js");
  window.output = soundOutput(window);
  window.output.listen((message) => window.told.push(message));
  // As often as a page that speaks a text does (page-voice.ts).
  setInterval(() => window.output.check(), 250);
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
  document.querySelector("button").onclick = () => {
    window.clicks = true;
    window.output.resume();
    window.clicks = false;
  };
  document.body.dataset.ready = "";
</script>`;

/** The speech of a piece, and the script of the output. */
const made = test.extend<object, { sound: Awaited<ReturnType<typeof speechPiece>>; script: string }>({
  sound: [
    // oxlint-disable-next-line no-empty-pattern -- Playwright reads the fixtures that a fixture uses from its first argument
    async ({}, use) => {
      await use(await speechPiece("A bank keeps."));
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

/** Waits until command `id` plays from about `from` (samples) and went on for 0.4 seconds. Each look reads all of it at the
 * same time, and the looks are close: a short sound can end soon after. */
async function plays(page: Page, id: number, from: number): Promise<void> {
  const state = async () => {
    const { at, element, ...now } = await place(page);
    return { ...now, isNear: Math.abs(at - from) < 0.5 * 48_000, wentOn: element - at > 0.4 * 48_000 };
  };
  await expect
    .poll(state, { ...WAIT, intervals: [50] })
    .toEqual({ id, moving: true, paused: false, isNear: true, wentOn: true });
}

/** A place so near to the end `end` of the sound that the test soon comes to it. */
const nearEnd = (end: number): number => end - 0.3 * 48_000;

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
  await play(page, 1, nearEnd(open));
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
  // No sound is there: the play waits for the next piece.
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
    await play(page, 1, nearEnd(open));
    expect(await stalls(page, 1)).toBe(open);
    await play(page, 2, 0.25 * 48_000);
    await plays(page, 2, 0.25 * 48_000);
    expect(await stalls(page, 2)).toBe(open);

    // The page wants sound, so the late piece plays with no new command.
    await page.evaluate(() => window.give(1, 1, 2, { last: true }));
    await plays(page, 2, open);
    await expect.poll(() => stalls(page, 2), WAIT).toBe(2 * open);

    await page.evaluate(() => window.give(2, 0, 2, { last: true }));
    await play(page, 3, 0);
    await plays(page, 3, 0);
    // A text after the end, many times: its first piece and its play come together.
    for (let generation = 3; generation < 6; generation++) {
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

outputTest("a piece that comes after the end plays from its start, each time", async ({ page, open }) => {
  // The silence after the end is no sound of the page: no `moved` comes from there. The time of the element can go on a
  // little before this reads it.
  await page.evaluate((length) => {
    window.output.listen(({ kind }) => {
      const late = (window.audio.currentTime % 100_000) - (window.bytes.length * length) / 48_000;
      if (kind === "moved" && late > 0.02) window.failures.push(`moved ${String(late)} s after the end`);
    });
  }, open);
  await page.getByRole("button").click();
  for (let id = 1; id < 4; id++) {
    await pause(page, 10 + id);
    await page.evaluate(() => {
      window.bytes = [];
    });
    await page.evaluate((text) => window.give(text, 0, 1, { last: true }), id);
    // So near to the end that the page can look at the sound for the first time after it.
    await play(page, id, open - 0.1 * 48_000);
    expect(await stalls(page, id)).toBe(open);
    await page.evaluate((text) => window.give(text, 1, 2, { last: true }), id);
    await plays(page, id, open);
    const starts = await page.evaluate(
      ([command, end]) =>
        window.told.flatMap((one) =>
          one.kind === "segment" && one.id === command && !one.moving && one.at >= end ? [one.at] : [],
        ),
      [id, open] as const,
    );
    expect(new Set(starts)).toEqual(new Set([open]));
  }
  await expect.poll(() => stalls(page, 3), WAIT).toBe(2 * open);
  expect(await page.evaluate(() => window.failures)).toEqual([]);
});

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

outputTest(
  "the page holds no piece that it dropped, when the element has it no more",
  { tag: "@chromium" },
  async ({ page, open }) => {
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
    await expect
      .poll(() => page.evaluate(() => window.audio.buffered.start(window.audio.buffered.length - 1) % 100_000), WAIT)
      .toBeGreaterThan(20);
    await expect.poll(left, WAIT).toBe(0);
  },
);

outputTest("a second sound waits for a late piece, and goes on with it", async ({ page, open }) => {
  await page.evaluate(() => window.give(1, 0, 1, { last: true }));
  await page.getByRole("button").click();
  await play(page, 1, nearEnd(open));
  expect(await stalls(page, 1)).toBe(open);
  await pause(page, 2);
  // The length of the sound that the element knows is now that of its pieces.
  for (const generation of [2, 3]) {
    await page.evaluate((text) => window.give(text, 0, 1, {}), generation);
    await play(page, 10 * generation, nearEnd(open));
    expect(await stalls(page, 10 * generation)).toBe(open);
    await page.evaluate((text) => window.give(text, 1, 2, { last: true }), generation);
    await plays(page, 10 * generation, open);
    await expect.poll(() => stalls(page, 10 * generation), WAIT).toBe(2 * open);
    expect(await page.evaluate(() => window.told.filter(({ kind }) => kind === "stopped"))).toEqual([]);
  }
});

outputTest("a last piece that is too short to hear ends the sound", { tag: "@chromium" }, async ({ page, open }) => {
  await page.evaluate(() => window.give(1, 0, 1, {}));
  await page.getByRole("button").click();
  await play(page, 1, nearEnd(open));
  expect(await stalls(page, 1)).toBe(open);
  await page.evaluate((start) => {
    const piece = { index: 1, start, length: 400, bytes: new Uint8Array() };
    window.output.send({ kind: "audio", generation: 1, pieces: [piece], drop: [], limit: start + 400, last: true });
  }, open);
  await expect.poll(() => stalls(page, 1), WAIT).toBe(open + 400);
});

outputTest(
  "the element gets the pieces that follow each other in one change",
  { tag: "@chromium" },
  async ({ page, open }) => {
    const count = Math.ceil((40 * 48_000) / open);
    await page.evaluate((end) => window.give(1, 0, end, {}), count);
    await page.getByRole("button").click();
    await play(page, 1, 0);
    await plays(page, 1, 0);
    const ahead = () => page.evaluate(() => window.audio.buffered.end(window.audio.buffered.length - 1) % 100_000);
    await expect.poll(ahead, WAIT).toBeGreaterThan(29);
    // The silence of the start, the first pieces, and those that came near since then.
    expect(await page.evaluate(() => window.appends)).toBeLessThan(5);
  },
);

outputTest(
  "after a refusal, one click is enough, also with no sound at the place",
  { tag: "@chromium" },
  async ({ page, open }) => {
    await page.evaluate(() => window.give(1, 0, 1, {}));
    await page.getByRole("button").click();
    await play(page, 1, 0);
    await plays(page, 1, 0);
    await pause(page, 2);
    await page.evaluate(() => {
      window.refuses = true;
    });
    await play(page, 3, 0);
    const running = () => page.evaluate(() => window.output.running());
    await expect.poll(running, WAIT).toBe(false);
    // A place so far that the element loses the sound where it is.
    await play(page, 4, 30.5 * open);
    await expect.poll(() => page.evaluate(() => window.audio.buffered.length), WAIT).toBeLessThan(2);
    await page.waitForTimeout(300);
    expect(await running()).toBe(false);
    await page.getByRole("button").click();
    await expect.poll(running, WAIT).toBe(true);
    await page.evaluate(() => window.give(1, 30, 32, {}));
    await plays(page, 4, 30.5 * open);
  },
);

// When a play comes soon after a pause, WebKit sometimes does its pause late, after the play. This browser always does.
outputTest.describe("a browser that pauses late", () => {
  outputTest.use({
    first: `
      const { pause, play } = window.Audio.prototype;
      let paused = -Infinity;
      window.Audio.prototype.pause = function () {
        if (!this.paused) paused = performance.now();
        pause.call(this);
      };
      window.Audio.prototype.play = function () {
        const isSoon = window.pausesLate && performance.now() - paused < 100;
        const answer = play.call(this);
        if (isSoon) answer.then(() => pause.call(this), () => undefined);
        return answer;
      };`,
  });
  outputTest(
    "plays from a new place: the output does not pause for it",
    { tag: "@chromium" },
    async ({ page, open }) => {
      await page.evaluate(() => window.give(1, 0, 1, {}));
      await page.getByRole("button").click();
      await play(page, 1, 0);
      await plays(page, 1, 0);
      await pause(page, 2);
      await page.waitForTimeout(200);
      await page.evaluate(() => {
        window.pausesLate = true;
      });
      // Near the end, where more sound must come first.
      await play(page, 3, open - 0.05 * 48_000);
      await page.waitForTimeout(200);
      await play(page, 4, 0.25 * 48_000);
      await plays(page, 4, 0.25 * 48_000);
      // While the element starts.
      await pause(page, 5);
      await page.waitForTimeout(200);
      await page.evaluate(() => {
        const again = () => {
          window.output.send({ kind: "play", id: 7, at: 0.25 * 48_000 });
        };
        window.audio.addEventListener("play", again, { once: true });
        window.output.send({ kind: "play", id: 6, at: 0 });
      });
      await plays(page, 7, 0.25 * 48_000);
      expect(await page.evaluate(() => window.told.filter(({ kind }) => kind === "stopped"))).toEqual([]);
    },
  );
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
    outputTest("is an error of the output", { tag: "@chromium" }, async ({ page, open }) => {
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
