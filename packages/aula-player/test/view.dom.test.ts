import { useSelector } from "@tanstack/react-store";
import { createStore } from "@tanstack/store";
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test } from "vitest";

import { type CaptionBlock, captionAt } from "aula-engine";
import type { Either } from "aula-contract/either";
import { library, playlistOf, playlistListing, video } from "./fixtures/listing.ts";
import { openPage, showSync, type TestPage } from "./fixtures/page.ts";
import type { WaitReason } from "../src/playback.ts";
import type { Clip, Moment, Transcribed } from "../src/player.ts";
import { commit } from "../src/pages/mount.tsx";
import { focusPlayer, type Page } from "../src/view.ts";

// The render of the page from the state of the player (#1049): `Page.render(moment)` at each
// animation frame, and the title and the chapters, on the whole page in happy-dom: the
// player island and the side column that React renders beside it (#1281).

let open: TestPage;
let page: Page;
beforeEach(async () => {
  open = await openPage("intro/", {}, undefined, [], "en");
  page = open.page;
});
afterEach(() => {
  open.root.unmount();
});

/** An element of the page; a missing one fails the test. */
const query = (selector: string): HTMLElement => {
  const found = document.querySelector<HTMLElement>(selector);
  if (!found) throw new Error(`the page has no ${selector}`);
  return found;
};
/** The list of the chapters, the text of the transcript and the errors, in the side column. */
const chapterList = (): HTMLElement => query(".chapters");
const transcriptText = (): HTMLElement => query("#panel-transcript");

/** A moment of a video of 40 s at 3 s that plays, with no wait; `with` changes its fields. */
const moment = (changes: Partial<Moment>): Moment => ({
  now: 3,
  duration: 40,
  playback: "playing",
  center: "controls",
  caption: null,
  waiting: false,
  loading: false,
  wait: null,
  chapter: 0,
  ready: [{ start: 0, end: 10 }],
  readyEnd: 10,
  making: null,
  ...changes,
});

/** A moment that shows the indicator for `wait`, at chapter `chapter`. */
const waiting = (wait: WaitReason, chapter: number): Moment => moment({ waiting: true, loading: true, wait, chapter });

/** The four chapters of the video: the title card and chapters 1 to 3, 10 s each. */
const CHAPTERS = [
  { title: "Title", start: 0 },
  { title: "One", start: 10 },
  { title: "Two", start: 20 },
  { title: "Three", start: 30 },
];

const busy = (): string => page.busy.textContent;
/** The index of each chapter button with the spinner (`aria-busy`). */
const rings = (): number[] =>
  [...chapterList().querySelectorAll("button")].flatMap((button, index) =>
    button.getAttribute("aria-busy") === "true" ? [index] : [],
  );

test("a wait: the indicator names its step and the chapter has the ring; the sound starts: neither", () => {
  showSync(() => {
    page.chapters(CHAPTERS, 40);
  });
  showSync(() => {
    page.render(waiting({ kind: "sound", chapter: 1 }, 1));
  });
  expect(busy()).toBe("Preparing the sound of chapter 1…");
  expect(rings()).toEqual([1]);
  showSync(() => {
    page.render(moment({ chapter: 1 }));
  });
  expect(busy()).toBe("");
  expect(rings()).toEqual([]);
});

test("the play button, the time, the seek bar and the playback state follow the moment", () => {
  showSync(() => {
    page.render(moment({ playback: "starting", now: 0 }));
  });
  expect(page.main.getAttribute("data-playback")).toBe("starting");
  expect(page.playButton.getAttribute("aria-label")).toBe("Pause");
  showSync(() => {
    page.render(moment({}));
  });
  expect(page.playButton.getAttribute("aria-label")).toBe("Pause");
  expect(page.time.textContent).toBe("0:03 / 0:40");
  expect(page.seekBar.max).toBe("40");
  expect(page.seekBar.value).toBe("3");
  expect(page.seekBar.getAttribute("aria-valuetext")).toBe("0:03 of 0:40, ready to 0:10");
  showSync(() => {
    page.render(moment({ playback: "paused", now: 15, readyEnd: 15 }));
  });
  expect(page.main.getAttribute("data-playback")).toBe("paused");
  expect(page.playButton.getAttribute("aria-label")).toBe("Play");
  expect(page.seekBar.getAttribute("aria-valuetext")).toBe("0:15 of 0:40, not ready");
  showSync(() => {
    page.render(moment({ playback: "ended", now: 40, readyEnd: 40 }));
  });
  expect(page.playButton.getAttribute("aria-label")).toBe("Watch again");
});

test("the label of the seek bar names the place under the pointer: its chapter, and ready, the step of the part that is made, or not made", () => {
  showSync(() => {
    page.chapters(CHAPTERS, 40);
  });
  showSync(() => {
    page.render(moment({ making: { start: 25, end: 35, wait: { kind: "picture", chapter: 3 } } }));
  });
  expect(page.tip.hidden).toBe(true);
  page.hoverAt(0.125);
  expect(page.tip.hidden).toBe(false);
  expect(page.tip.textContent).toBe("0:05 · Title · Ready");
  page.hoverAt(0.75);
  expect(page.tip.textContent).toBe("0:30 · Three · Loading chapter 3…");
  page.hoverAt(0.95);
  expect(page.tip.textContent).toBe("0:38 · Three · Not ready yet");
  // The pointer leaves the bar.
  page.hoverAt(null);
  expect(page.tip.hidden).toBe(true);
});

/** The texts of the parts of each row of `list`: its number, its title and its start. */
const rowParts = (list: Element): string[][] =>
  [...list.querySelectorAll(".row")].map((row) =>
    [".number", ".title", ".at"].flatMap((part) => {
      const found = row.querySelector(part);
      return found ? [found.textContent] : [];
    }),
  );

test("the chapters: a row for each, with its number (0 on the title card), its title and its start, a tick for each but the first, and a click gives its start", () => {
  const clicked: number[] = [];
  page.onChapter = (start) => clicked.push(start);
  showSync(() => {
    page.chapters([...CHAPTERS.slice(0, 3), { title: "Three", start: 35 }], 40);
  });
  expect(rowParts(chapterList())).toEqual([
    ["0", "Title", "0:00"],
    ["1", "One", "0:10"],
    ["2", "Two", "0:20"],
    ["3", "Three", "0:35"],
  ]);
  showSync(() => {
    page.chapters(CHAPTERS, 40);
  });
  const buttons = [...chapterList().querySelectorAll("button")];
  expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual([
    "0. 0:00 Title",
    "1. 0:10 One",
    "2. 0:20 Two",
    "3. 0:30 Three",
  ]);
  // The current row keeps its number.
  showSync(() => {
    page.render(moment({ chapter: 2 }));
  });
  expect(buttons[2]?.getAttribute("aria-current")).toBe("true");
  expect(buttons[2]?.querySelector(".number")?.textContent).toBe("2");
  expect([...page.ticks.querySelectorAll("span")].map((tick) => tick.style.left)).toEqual(["25%", "50%", "75%"]);
  showSync(() => {
    buttons[2]?.click();
  });
  expect(clicked).toEqual([20]);
});

test("new starts and a new length keep the buttons of the chapters: the focused row keeps the focus, and a click gives its new start", () => {
  const clicked: number[] = [];
  page.onChapter = (start) => clicked.push(start);
  showSync(() => {
    page.chapters(CHAPTERS, 40);
  });
  const buttons = [...chapterList().querySelectorAll("button")];
  const row = buttons[2];
  showSync(() => {
    row?.focus();
  });
  expect(document.activeElement).toBe(row);
  // The build gives new starts and a new length, then one chapter less.
  showSync(() => {
    page.chapters([...CHAPTERS.slice(0, 2), { title: "Two", start: 22 }, { title: "Three", start: 33 }], 45);
  });
  expect([...chapterList().querySelectorAll("button")]).toEqual(buttons);
  expect(document.activeElement).toBe(row);
  expect(rowParts(chapterList()).slice(2)).toEqual([
    ["2", "Two", "0:22"],
    ["3", "Three", "0:33"],
  ]);
  showSync(() => {
    row?.click();
  });
  expect(clicked).toEqual([22]);
  showSync(() => {
    page.chapters(CHAPTERS.slice(0, 3), 45);
  });
  expect([...chapterList().querySelectorAll("button")]).toEqual(buttons.slice(0, 3));
  expect(chapterList().querySelectorAll("li")).toHaveLength(3);
  expect(document.activeElement).toBe(row);
});

/** The time of video second `seconds` (at a rate of 1000). */
const videoTime = (seconds: number) => ({ sample: seconds * 1000, seconds });

/** A caption block from `start` to `end` with `lines`, and the start of each word. */
const block = (start: number, end: number, lines: string[], starts: number[]): CaptionBlock => {
  const words = lines.join(" ").split(" ");
  return {
    start: videoTime(start),
    end: videoTime(end),
    from: start * 60,
    to: end * 60,
    lines,
    shape: new Int32Array(),
    words: words.map((text, i) => ({ text, start: videoTime(starts[i] ?? start) })),
  };
};

/** Three caption blocks in video seconds, with the start of each word. */
const BLOCKS: CaptionBlock[] = [
  block(0, 1.5, ["The title."], [0, 0.5]),
  block(2, 4, ["First line", "second line."], [2, 2.5, 3, 3.5]),
  block(64, 66, ["Later."], [64]),
];

/** The text of each element with `aria-current="true"` in `root`. */
const marked = (root: ParentNode, selector: string): string[] =>
  [...root.querySelectorAll(`${selector}[aria-current="true"]`)].map((element) => element.textContent);

/** A chapter of the transcript that starts at `start`, with `blocks`. */
const timed = (title: string, start: number, blocks: CaptionBlock[]): Transcribed => ({
  title,
  start,
  blocks,
});

/** The transcript of two chapters: the first two blocks, then the last one. */
const TRANSCRIPT: Transcribed[] = [timed("Title", 0, BLOCKS.slice(0, 2)), timed("Six", 60, BLOCKS.slice(2))];

/** The moment at `now` of a video of 70 s, with the caption there as the player finds it
 * (`captionAt`) in the chapters of `transcript`. */
const playing = (now: number, transcript: readonly Transcribed[]): Moment => {
  const chapter = transcript.findIndex((c) => captionAt(c.blocks, now) != null);
  const at = chapter < 0 ? null : captionAt(transcript[chapter]?.blocks ?? [], now);
  return moment({ now, duration: 70, caption: at && { chapter, ...at } });
};

test("the transcript is text: for each chapter its title as a heading, then a paragraph for each caption block that starts with its time; the block at the position is the current one", () => {
  showSync(() => {
    page.transcript(TRANSCRIPT);
  });
  const text = transcriptText();
  const parts = [...text.querySelectorAll("h2, p")].map((part) =>
    part.tagName === "H2"
      ? `# ${part.textContent}`
      : `${part.querySelector("button.at")?.textContent ?? "no time"} | ${part.querySelector(".text")?.textContent ?? ""}`,
  );
  expect(parts).toEqual(["# Title", "0:00 | The title.", "0:02 | First line second line.", "# Six", "1:04 | Later."]);
  expect([...text.querySelectorAll("button.at")].map((at) => at.getAttribute("aria-label"))).toEqual([
    "Play from 0:00",
    "Play from 0:02",
    "Play from 1:04",
  ]);
  // The words are text, not buttons: the time is the one button of a block.
  expect(text.querySelectorAll("button")).toHaveLength(3);
  showSync(() => {
    page.render(playing(3, TRANSCRIPT));
  });
  expect(marked(text, "p")).toEqual(["0:02First line second line."]);
  // Between two blocks no caption shows, and no block is current.
  showSync(() => {
    page.render(playing(1.8, TRANSCRIPT));
  });
  expect(marked(text, "p")).toEqual([]);
  showSync(() => {
    page.render(playing(65, TRANSCRIPT));
  });
  expect(marked(text, "p")).toEqual(["1:04Later."]);
  // The same chapters again keep their text and the current block.
  showSync(() => {
    page.transcript(TRANSCRIPT.map((c) => ({ ...c, blocks: c.blocks.map((b) => ({ ...b, words: [...b.words] })) })));
  });
  expect(marked(text, "p")).toEqual(["1:04Later."]);
  showSync(() => {
    page.clear();
  });
  expect(text.textContent).toBe("");
});

test("the transcript marks the word at the position: the last one that starts at or before it, in the current block; a click on the time of a block gives its start, and the text is not a control", () => {
  const clicked: number[] = [];
  page.onChapter = (start) => clicked.push(start);
  showSync(() => {
    page.transcript(TRANSCRIPT);
  });
  const text = transcriptText();
  showSync(() => {
    page.render(playing(2, TRANSCRIPT));
  });
  expect(marked(text, ".word")).toEqual(["First"]);
  showSync(() => {
    page.render(playing(3.2, TRANSCRIPT));
  });
  expect(marked(text, ".word")).toEqual(["second"]);
  showSync(() => {
    page.render(playing(3.9, TRANSCRIPT));
  });
  expect(marked(text, ".word")).toEqual(["line."]);
  // The next block: only its word is marked.
  showSync(() => {
    page.render(playing(0.7, TRANSCRIPT));
  });
  expect(marked(text, ".word")).toEqual(["title."]);
  // Between two blocks no word is marked.
  showSync(() => {
    page.render(playing(1.8, TRANSCRIPT));
  });
  expect(marked(text, ".word")).toEqual([]);
  const words = [...text.querySelectorAll<HTMLElement>(".word")];
  expect(words.map((word) => word.textContent)).toEqual([
    "The",
    "title.",
    "First",
    "line",
    "second",
    "line.",
    "Later.",
  ]);
  // The time of a block is its control. A word and the text are text: a click there gives nothing.
  showSync(() => {
    words[4]?.click();
  });
  showSync(() => {
    text.querySelectorAll<HTMLElement>("button.at")[2]?.click();
  });
  showSync(() => {
    text.querySelectorAll<HTMLElement>(".text")[1]?.click();
  });
  expect(clicked).toEqual([64]);
});

test("a new chapter keeps the rows of the chapters: the focused button keeps the focus, and the marks stay right", () => {
  const [title, six] = TRANSCRIPT;
  if (!title || !six) throw new Error("view.dom.test: the transcript has two chapters");
  showSync(() => {
    page.transcript([six]);
  });
  const text = transcriptText();
  showSync(() => {
    page.render(playing(65, [six]));
  });
  const button = text.querySelector<HTMLElement>("button.at");
  showSync(() => {
    button?.focus();
  });
  expect(document.activeElement).toBe(button);
  // The chapter before it is drawn: its rows come first, and the row of "Six" stays.
  showSync(() => {
    page.transcript([title, six]);
  });
  expect(document.activeElement).toBe(button);
  expect([...text.querySelectorAll("h2")].map((heading) => heading.textContent)).toEqual(["Title", "Six"]);
  expect(text.querySelectorAll("button.at")[2]).toBe(button);
  showSync(() => {
    page.render(playing(3.2, TRANSCRIPT));
  });
  expect(marked(text, "p")).toEqual(["0:02First line second line."]);
  expect(marked(text, ".word")).toEqual(["second"]);
  showSync(() => {
    page.render(playing(65, TRANSCRIPT));
  });
  expect(marked(text, ".word")).toEqual(["Later."]);
});

/** `b` one second later. */
const later = <T extends Pick<CaptionBlock, "start" | "end" | "words">>(b: T): T => ({
  ...b,
  start: videoTime(b.start.seconds + 1),
  end: videoTime(b.end.seconds + 1),
  words: b.words.map((w) => ({ ...w, start: videoTime((w.start?.seconds ?? 0) + 1) })),
});

test("another voice gives other times to the same text: the rows stay, and the focus too", () => {
  const clicked: number[] = [];
  page.onChapter = (start) => clicked.push(start);
  showSync(() => {
    page.transcript(TRANSCRIPT);
  });
  const text = transcriptText();
  const rows = (): HTMLElement[] => [...text.querySelectorAll<HTMLElement>("p")];
  const lines = (): string[] =>
    [...text.querySelectorAll("h2, p")].map((part) => {
      if (part.tagName === "H2") return `# ${part.textContent}`;
      const at = part.querySelector<HTMLElement>("button.at");
      const time = at && !at.hidden ? at.textContent : "no time";
      return `${time} | ${part.querySelector(".text")?.textContent ?? ""}`;
    });
  const before = rows();
  expect(lines()).toEqual(["# Title", "0:00 | The title.", "0:02 | First line second line.", "# Six", "1:04 | Later."]);
  showSync(() => {
    page.render(playing(3.2, TRANSCRIPT));
  });
  expect(marked(text, ".word")).toEqual(["second"]);
  // New times of the same text: the same rows, and the focused button keeps the focus.
  const button = text.querySelectorAll<HTMLElement>("button.at")[1];
  showSync(() => {
    button?.focus();
  });
  expect(document.activeElement).toBe(button);
  const [title, six] = TRANSCRIPT;
  if (!title || !six) throw new Error("view.dom.test: the transcript has two chapters");
  showSync(() => {
    page.transcript([{ ...title, blocks: title.blocks.map(later) }, six]);
  });
  expect(document.activeElement).toBe(button);
  expect(rows().every((row, i) => row === before[i])).toBe(true);
  expect(lines()[2]).toBe("0:03 | First line second line.");
  expect(clicked).toEqual([]);
});

/** Loads chapter 1 with a video clip for each of `paths`. */
const loadClips = (...paths: string[]): void => {
  page.add(
    1,
    { scene: 1, width: 854, height: 480, background: "#000000" },
    { outlines: new Int32Array(), blocks: [] },
    paths.map((path) => ({
      kind: "video",
      path,
      file: `saved/${path}`,
      start: { sample: 0, seconds: 0 },
      end: { sample: 48_000, seconds: 1 },
    })),
  );
};

/** The first clip of chapter 1 at offset 0, paused, unless `changes` say otherwise. */
const aClip = (changes: Partial<Clip>): Clip => ({
  chapter: 1,
  place: 0,
  offset: 0,
  playing: false,
  speed: 1,
  ...changes,
});

/** A moment at `now` of a video of 70 s whose caption is the second block. */

test("a clip stops above the notice band (#1319), with or without a notice: its box has the size of the picture, and 5% of it is below the clip", () => {
  for (const notice of [null, "Confidential — do not share"]) {
    page.notice(notice);
    page.clipUrls(() => clipUrl("blob:clip"));
    loadClips("clips/a.mp4");
    page.embed(aClip({}));
    const box = page.stage.querySelector(".embed")?.firstElementChild;
    expect(box?.tagName).toBe("DIV");
    expect(box?.getAttribute("style")).toMatch(/padding-bottom: ?calc\(.* \* 0\.05\)/);
    expect(box?.firstElementChild?.tagName).toBe("VIDEO");
  }
  page.embed(null);
  page.notice(null);
});

test("clear empties the stage, the chapters and the indicator of the video before", () => {
  showSync(() => {
    page.chapters(CHAPTERS, 40);
  });
  showSync(() => {
    page.render(waiting({ kind: "picture", chapter: 2 }, 2));
  });
  page.clipUrls(() => clipUrl("blob:clip"));
  loadClips("clips/a.mp4");
  page.embed(aClip({}));
  expect(page.stage.querySelector(".embed")).not.toBeNull();
  showSync(() => {
    page.clear();
  });
  expect([...page.stage.children]).toEqual([page.canvas, page.captionCanvas, page.captionText, page.waits]);
  expect(page.canvas.hidden).toBe(true);
  expect(page.canvas.hasAttribute("data-index")).toBe(false);
  expect(chapterList().children).toHaveLength(0);
  expect(page.ticks.children).toHaveLength(0);
  expect(busy()).toBe("");
  expect(query(".error").hidden).toBe(true);
});

/** Lets the promises of a clip settle (its bytes, then its `play()`): a fixed number of microtask
 * turns, as the other DOM tests flush. No waiting on a clock: each turn is a real step of those
 * promises, and the assertions after it read the state they leave. */
const flushClip = async (): Promise<void> => {
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
};

/** The URL of a clip file of the tests. */
const clipUrl = (url: string): Promise<Either<unknown, string>> => Promise.resolve({ _tag: "Right", right: url });

/** An error with the `name` a browser gives a rejected `play()`. */
const namedError = (name: string, message: string): Error => Object.assign(new Error(message), { name });

/** The media element of the clip that shows; a clip with no media element fails the test. */
const clipMedia = (): HTMLMediaElement => {
  const media = page.stage.querySelector<HTMLMediaElement>(".embed video");
  if (!media) throw new Error("the clip has no video element");
  return media;
};

/** The held `paused` and `currentTime` of a clip's media element, and its `pause()` count: plain
 * variables the test's fake `play()` drives, with `readyState` 1 so `embed` asks it to play.
 * happy-dom loads no media, so its element never leaves `readyState` 0 on its own. */
const stubMedia = (media: HTMLMediaElement): { paused: boolean; currentTime: number; pauses: number } => {
  const held = { paused: true, currentTime: 0, pauses: 0 };
  Object.defineProperty(media, "readyState", { configurable: true, get: () => 1 });
  Object.defineProperty(media, "paused", { configurable: true, get: () => held.paused });
  Object.defineProperty(media, "currentTime", {
    configurable: true,
    get: () => held.currentTime,
    set: (value: number) => {
      held.currentTime = value;
    },
  });
  Object.defineProperty(media, "pause", {
    configurable: true,
    value: () => {
      held.pauses += 1;
      held.paused = true;
    },
  });
  return held;
};

/** The error the side column shows, or null. */
const shownError = (): string | null | undefined => page.side.state.error;

test("the clips of a chapter load with it, hidden; the one of the position shows, and they go with the chapter", async () => {
  page.clipUrls((name) => clipUrl(`blob:${name}`));
  loadClips("clips/a.mp4", "clips/b.mp4");
  await flushClip();
  const clips = [...page.stage.querySelectorAll<HTMLElement>(".embed")];
  expect(clips.map((clip) => clip.querySelector("video")?.src)).toEqual([
    "blob:saved/clips/a.mp4",
    "blob:saved/clips/b.mp4",
  ]);
  const hidden = (): boolean[] => clips.map((clip) => clip.hidden === true);
  expect(hidden()).toEqual([true, true]);
  page.embed(aClip({ place: 1 }));
  expect(hidden()).toEqual([true, false]);
  page.embed(aClip({}));
  expect(hidden()).toEqual([false, true]);
  // They are below the canvas. At its end a clip stays there: the next picture of the canvas covers it.
  expect([...page.stage.children].slice(0, 3)).toEqual([...clips, page.canvas]);
  page.embed(null);
  expect(hidden()).toEqual([false, true]);
  // No chapter shows, so no picture covers it.
  page.show(1, 0, 0, "world");
  page.show(null, 0, 0, "world");
  expect(hidden()).toEqual([true, true]);
  page.remove(1);
  expect(page.stage.querySelector(".embed")).toBeNull();
});

test("a clip whose file does not load shows an error naming its path in the project, never a silent poster", async () => {
  page.clipUrls(() => Promise.resolve({ _tag: "Left", left: new Error("HTTP 404") }));
  loadClips("clips/missing.mp4");
  showSync(() => {
    page.embed(aClip({}));
  });
  await flushClip();
  expect(shownError()).toBe("The embed clip clips/missing.mp4 could not be played: HTTP 404");
  // The same clip again on the next frame shows nothing new, and the error is the visible one.
  showSync(() => {
    page.embed(aClip({}));
  });
  expect(query(".error").hidden).toBe(false);
  expect(query(".error").textContent).toContain("clips/missing.mp4");
});

test("a clip whose play() keeps rejecting surfaces once with its reason, and embed asks play() no more for it", async () => {
  page.clipUrls(() => clipUrl("blob:clip"));
  loadClips("clips/a.mp4");
  showSync(() => {
    page.embed(aClip({ playing: true }));
  });
  const media = clipMedia();
  const held = stubMedia(media);
  let plays = 0;
  Object.defineProperty(media, "play", {
    configurable: true,
    value: () => {
      plays += 1;
      return Promise.reject(namedError("NotSupportedError", "The format is not supported"));
    },
  });
  await flushClip();
  showSync(() => {
    page.embed(aClip({ playing: true }));
  });
  await flushClip();
  const message = "The embed clip clips/a.mp4 could not be played: NotSupportedError: The format is not supported";
  expect(plays).toBe(1);
  expect(shownError()).toBe(message);
  // The next frames ask no more, and a media `error` event for the same clip shows nothing again.
  showSync(() => {
    page.embed(aClip({ playing: true }));
    media.dispatchEvent(new Event("error"));
  });
  await flushClip();
  showSync(() => {
    page.embed(aClip({ playing: true }));
  });
  expect(plays).toBe(1);
  expect(held.paused).toBe(true);
  expect(shownError()).toBe(message);
  expect(query(".error").hidden).toBe(false);
  expect(query(".error").textContent).toContain("clips/a.mp4");
});

test("a play() aborted by our own pause or seek shows no error, and the next playing frame asks again", async () => {
  page.clipUrls(() => clipUrl("blob:clip"));
  loadClips("clips/a.mp4");
  showSync(() => {
    page.embed(aClip({ playing: true }));
  });
  const media = clipMedia();
  const held = stubMedia(media);
  let plays = 0;
  const pending: { reject: (error: unknown) => void }[] = [];
  Object.defineProperty(media, "play", {
    configurable: true,
    value: () => {
      plays += 1;
      held.paused = false;
      return new Promise<void>((_resolve, reject) => {
        pending.push({ reject });
      });
    },
  });
  await flushClip();
  // Playing asks once; our pause on the next frame interrupts that pending play.
  showSync(() => {
    page.embed(aClip({ playing: true }));
  });
  expect(plays).toBe(1);
  showSync(() => {
    page.embed(aClip({ playing: false }));
  });
  expect(held.pauses).toBe(1);
  pending.at(-1)?.reject(namedError("AbortError", "The play() request was interrupted by a call to pause()"));
  await flushClip();
  expect(shownError()).toBeNull();
  // Playing again asks again; our seek to a later offset interrupts that pending play instead.
  showSync(() => {
    page.embed(aClip({ playing: true }));
  });
  expect(plays).toBe(2);
  showSync(() => {
    page.embed(aClip({ playing: true, offset: 2 }));
  });
  expect(held.currentTime).toBe(2);
  pending.at(-1)?.reject(namedError("AbortError", "The play() request was interrupted"));
  await flushClip();
  expect(shownError()).toBeNull();
  expect(query(".error").hidden).toBe(true);
  // An abort with no pause or seek of ours since that play either: this page is the element's sole
  // author, so an aborted play is its own interruption however it arrived, and nothing shows.
  // (As after a rejected play in a browser, the media is paused again.)
  held.paused = true;
  showSync(() => {
    page.embed(aClip({ playing: true, offset: 2 }));
  });
  expect(plays).toBe(3);
  pending.at(-1)?.reject(namedError("AbortError", "The play() request was interrupted"));
  await flushClip();
  expect(shownError()).toBeNull();
  // And the next playing frame asks again (the media is paused again after the rejection).
  held.paused = true;
  showSync(() => {
    page.embed(aClip({ playing: true, offset: 2 }));
  });
  expect(plays).toBe(4);
});

test("a media error event surfaces once, naming the clip, and embed asks play() no more for it", async () => {
  page.clipUrls(() => clipUrl("blob:clip"));
  loadClips("clips/a.mp4");
  showSync(() => {
    page.embed(aClip({}));
  });
  const media = clipMedia();
  let plays = 0;
  Object.defineProperty(media, "play", {
    configurable: true,
    value: () => {
      plays += 1;
      return Promise.resolve();
    },
  });
  await flushClip();
  expect(shownError()).toBeNull();
  showSync(() => {
    media.dispatchEvent(new Event("error"));
  });
  const message = "The embed clip clips/a.mp4 could not be played: the browser could not load it";
  expect(shownError()).toBe(message);
  expect(query(".error").hidden).toBe(false);
  expect(query(".error").textContent).toContain("clips/a.mp4");
  // A second error event shows nothing again, and a playing frame asks no play of the failed clip.
  stubMedia(media);
  showSync(() => {
    media.dispatchEvent(new Event("error"));
    page.embed(aClip({ playing: true }));
  });
  await flushClip();
  expect(plays).toBe(0);
  expect(shownError()).toBe(message);
});

/** The tab of `name`. */
const tab = (name: string): HTMLElement => {
  const found = [...document.querySelectorAll<HTMLElement>(".tabs [role=tab]")].find((one) => one.textContent === name);
  if (!found) throw new Error(`the page has no tab ${name}`);
  return found;
};

/** The names of the tabs that show, and the name of the selected one. */
const tabs = (): { shown: string[]; selected: string | undefined | null } => {
  const all = [...document.querySelectorAll<HTMLElement>(".tabs [role=tab]")];
  return {
    shown: all.filter((one) => !one.hidden).map((one) => one.textContent),
    selected: all.find((one) => one.getAttribute("aria-selected") === "true")?.textContent,
  };
};

/** For each panel, Chapters and Transcript: true when it is hidden. */
const panels = (): HTMLElement["hidden"][] =>
  ["chapters", "transcript"].map((id) => document.getElementById(`panel-${id}`)?.hidden ?? true);

/** A library of two playlists: Basics (intro, rates) and Money (banks, intro-2). */
const LIBRARY = library("Fixtures", [
  playlistOf("basics", "Basics", [video("intro", "Intro"), video("rates", "Rates", { chapters: 1 })]),
  playlistOf("money", "Money", [video("banks", "Banks", { chapters: 5 }), video("intro-2", "Intro")]),
]);

/** A root playlist of one video. */
const ONLY = playlistListing("Only", [video("only", "Only")]);

test("the title block names the chosen video, with no number, and no list of the other videos; the tabs have no counts", () => {
  showSync(() => {
    page.videos(LIBRARY);
  });
  showSync(() => {
    page.pick("intro-2");
  });
  expect(query(".video-title").textContent).toBe("Intro");
  expect(tabs().shown).toEqual(["Chapters", "Transcript"]);
  expect(query(".side").textContent).not.toContain("Banks");
  showSync(() => {
    page.videos(ONLY);
  });
  showSync(() => {
    page.pick("only");
  });
  expect(query(".video-title").textContent).toBe("Only");
});

/** The tabs of the view switch of the title block: the name of each, its URL and its mark. */
const views = (): { name: string; href: string | null | undefined; current: string | null | undefined }[] =>
  [...document.querySelectorAll(".title-block .views [role=tab]")].map((a) => ({
    name: a.textContent,
    href: a.getAttribute("href"),
    current: a.getAttribute("aria-current"),
  }));

test("the view switch: under the title, above the tabs, a link for each view of the chosen video, and a button for the Markdown", () => {
  showSync(() => {
    const listing = playlistListing("Course", [video("intro", "Intro"), video("rates", "Rates")]);
    page.videos(listing);
  });
  showSync(() => {
    page.pick("intro");
  });
  const order = [...document.querySelectorAll('.side [role="tablist"]')];
  expect(order.map((one) => one.getAttribute("aria-label"))).toEqual(["Views", "Lists"]);
  // Each href resolved against the URL of this page (the player of intro). The
  // Markdown has no page of its own, so its tab is a button with no URL.
  const at = "https://host.example/site/intro/";
  expect(
    views().map((view) => {
      const url = view.href == null ? null : new URL(view.href, at);
      return { ...view, href: url == null ? null : url.href.slice(url.origin.length) };
    }),
  ).toEqual([
    { name: "Video", href: "/site/intro/", current: "page" },
    { name: "Article", href: "/site/intro/article/", current: null },
    { name: "Slides", href: "/site/intro/slides/", current: null },
    { name: "Markdown", href: null, current: null },
  ]);
});

/** The index of each marked chapter row. */
const current = (): number[] =>
  [...chapterList().querySelectorAll("button")].flatMap((button, index) =>
    button.getAttribute("aria-current") === "true" ? [index] : [],
  );

test("the chapter at the position is the current one", () => {
  showSync(() => {
    page.chapters(CHAPTERS, 40);
  });
  showSync(() => {
    page.render(moment({ chapter: 1 }));
  });
  expect(current()).toEqual([1]);
  showSync(() => {
    page.render(moment({ chapter: 3, now: 31 }));
  });
  expect(current()).toEqual([3]);
});

test("the controls hide while the video plays, and show when it does not; the center buttons hide while the indicator shows", () => {
  showSync(() => {
    page.pick("intro");
  });
  expect(page.ui.state.chosen).toBe(true);
  showSync(() => {
    page.render(moment({}));
  });
  expect(page.ui.state.controls.playing).toBe(true);
  expect(page.box.getAttribute("data-controls")).toBe("hidden");
  expect(page.centerPlay.getAttribute("aria-label")).toBe("Pause");
  showSync(() => {
    page.render(waiting({ kind: "picture", chapter: 0 }, 0));
  });
  expect(page.box.getAttribute("data-controls")).toBe("shown");
  expect(page.box.getAttribute("data-loading")).toBe("true");
  showSync(() => {
    page.render(moment({ playback: "paused" }));
  });
  expect(page.box.getAttribute("data-controls")).toBe("shown");
  expect(page.box.hasAttribute("data-loading")).toBe(false);
  expect(page.centerPlay.getAttribute("aria-label")).toBe("Play");
});

test("the tabs: Chapters at the start; a click selects a tab and shows only its panel; the tab stays after a change of video", () => {
  showSync(() => {
    page.videos(LIBRARY);
  });
  showSync(() => {
    page.pick("intro");
  });
  expect(tabs().selected).toBe("Chapters");
  expect(panels()).toEqual([false, true]);
  showSync(() => {
    tab("Transcript").click();
  });
  expect(tabs().selected).toBe("Transcript");
  expect(panels()).toEqual([true, false]);
  showSync(() => {
    page.pick("rates");
  });
  showSync(() => {
    page.clear();
  });
  showSync(() => {
    page.videos(LIBRARY);
  });
  expect(tabs().selected).toBe("Transcript");
});

/** A React root in a new element of the page that renders `render(visible)` of the store `store`:
 * a change of the store is a render that React has not committed yet. */
const pending = (render: (visible: boolean) => ReturnType<typeof createElement>) => {
  const store = createStore(false);
  const box = document.createElement("div");
  document.body.append(box);
  const root = createRoot(box);
  function Shown() {
    return render(useSelector(store, (value) => value));
  }
  flushSync(() => {
    root.render(createElement(Shown));
  });
  return { box, store, root };
};

test("the shell moves the focus in the player after React commits the new state (#1554): the element of each target, and an error for a missing one", () => {
  const { box, store, root } = pending((visible) =>
    createElement(
      "div",
      null,
      createElement("button", { type: "button", className: "settings-button" }),
      visible ? createElement("button", { type: "button", "data-item": "speed" }) : null,
      visible
        ? createElement(
            "div",
            { className: "context-menu" },
            createElement("button", { type: "button", role: "menuitem", "data-item": "info" }),
          )
        : null,
    ),
  );
  // The state changes, and the shell moves the focus in the same event, before React renders.
  store.setState(() => true);
  focusPlayer(box, "speed", commit);
  expect(document.activeElement?.getAttribute("data-item")).toBe("speed");
  focusPlayer(box, "context", commit);
  expect(document.activeElement?.getAttribute("data-item")).toBe("info");
  focusPlayer(box, "settings", commit);
  expect(document.activeElement?.className).toBe("settings-button");
  store.setState(() => false);
  expect(() => {
    focusPlayer(box, "speed", commit);
  }).toThrow("the page has no element for the focus target speed");
  root.unmount();
});
