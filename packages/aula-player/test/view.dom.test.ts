import { useSelector } from "@tanstack/react-store";
import { createStore } from "@tanstack/store";
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test } from "vitest";

import type { Subtitle } from "aula-voice";
import type { Video } from "aula-site";
import { openPage, shown, type TestPage } from "./fixtures/page.ts";
import type { Wait } from "../src/playback.ts";
import type { Clip, Moment, Transcribed } from "../src/player.ts";
import { focusPlayer, focusSide, type Page } from "../src/view.ts";

// The render of the page from the state of the player (#1049): `Page.render(moment)` at each
// animation frame, and the list of videos and the chapters, on the whole page in happy-dom: the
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
const chapterList = (): HTMLElement => query("ol.chapters");
const transcriptText = (): HTMLElement => query("#panel-transcript");

/** A moment of a video of 40 s at 3 s that plays, with no wait; `with` changes its fields. */
const moment = (changes: Partial<Moment>): Moment => ({
  now: 3,
  duration: 40,
  playback: "playing",
  caption: null,
  waiting: false,
  loading: false,
  wait: null,
  error: null,
  chapter: 0,
  ready: [{ start: 0, end: 10 }],
  readyEnd: 10,
  making: null,
  ...changes,
});

/** A moment that shows the indicator for `wait`, at chapter `chapter`. */
const waiting = (wait: Wait, chapter: number): Moment => moment({ waiting: true, loading: true, wait, chapter });

/** The four chapters of the video: the title card and chapters 1 to 3, 10 s each. */
const CHAPTERS = [
  { title: "Title", start: 0 },
  { title: "One", start: 10 },
  { title: "Two", start: 20 },
  { title: "Three", start: 30 },
];

const busy = (): string => page.busy.textContent;
/** The index of each chapter button with the ring (`aria-busy`). */
const rings = (): number[] =>
  [...chapterList().querySelectorAll("button")].flatMap((button, index) =>
    button.getAttribute("aria-busy") === "true" ? [index] : [],
  );

test("the indicator names each step that the player waits for, and the ring is on its chapter", () => {
  shown(() => {
    page.chapters(CHAPTERS, 40);
  });
  const texts: [Wait, number, string][] = [
    [{ kind: "build" }, 0, "Building the video…"],
    [{ kind: "music", done: 2, total: 5 }, 0, "Loading music… 2/5"],
    [{ kind: "speak", chapter: 0, done: 0, total: 3 }, 0, "Making the speech of the title card… 0/3 cues"],
    [{ kind: "speak", chapter: 2, done: 0, total: 4 }, 2, "Making the speech of chapter 2… 0/4 cues"],
    [{ kind: "speak", chapter: 3, done: 0, total: 1 }, 3, "Making the speech of chapter 3… 0/1 cue"],
    [{ kind: "draw", chapter: 0 }, 0, "Drawing the title card…"],
    [{ kind: "draw", chapter: 1 }, 1, "Drawing chapter 1…"],
    [{ kind: "speech", done: 2, total: 5 }, 0, "Making the narration… 2/5 sentences"],
  ];
  for (const [wait, chapter, text] of texts) {
    // The player is at chapter 0; a wait that names a chapter puts the ring there.
    shown(() => {
      page.render(waiting(wait, 0));
    });
    expect(busy()).toBe(text);
    expect(page.busy.getAttribute("data-wait")).toBe(wait.kind);
    expect(rings()).toEqual([chapter]);
    expect(page.voiceCancel.hidden).toBe(true);
  }
});

test("the load of a voice: its name and its share, then its start, each with Cancel; no text names the id of the voice", () => {
  shown(() => {
    page.chapters(CHAPTERS, 40);
  });
  shown(() => {
    page.render(waiting({ kind: "voice", voice: "phonon/hugh", received: 999, total: 1000 }, 1));
  });
  expect(busy()).toBe("Loading the voice Hugh… 99%");
  expect(page.voiceCancel.hidden).toBe(false);
  expect(rings()).toEqual([1]);
  shown(() => {
    page.render(waiting({ kind: "voice", voice: "phonon/hugh", received: 0, total: 0 }, 1));
  });
  expect(busy()).toBe("Loading the voice Hugh… 0%");
  shown(() => {
    page.render(waiting({ kind: "start", voice: "phonon/hugh" }, 1));
  });
  expect(busy()).toBe("Starting the voice Hugh…");
  expect(page.voiceCancel.hidden).toBe(false);
  expect(busy()).not.toContain("phonon/");
  // The sound starts: no indicator, no Cancel, no ring.
  shown(() => {
    page.render(moment({ chapter: 1 }));
  });
  expect(busy()).toBe("");
  expect(page.voiceCancel.hidden).toBe(true);
  expect(rings()).toEqual([]);
});

test("a wait shorter than the delay, a pause and the sound show no indicator and no ring", () => {
  shown(() => {
    page.chapters(CHAPTERS, 40);
  });
  shown(() => {
    page.render(moment({ waiting: true, loading: false, wait: { kind: "draw", chapter: 2 }, chapter: 2 }));
  });
  expect(busy()).toBe("");
  expect(page.busy.hasAttribute("data-wait")).toBe(false);
  expect(rings()).toEqual([]);
  shown(() => {
    page.render(waiting({ kind: "draw", chapter: 2 }, 2));
  });
  expect(busy()).toBe("Drawing chapter 2…");
  expect(rings()).toEqual([2]);
  shown(() => {
    page.render(moment({ playback: "paused", chapter: 2 }));
  });
  expect(busy()).toBe("");
  expect(rings()).toEqual([]);
});

test("a failed build shows its error in the indicator, with no Cancel", () => {
  shown(() => {
    page.chapters(CHAPTERS, 40);
  });
  shown(() => {
    page.render(moment({ error: "The video could not be built.", chapter: 1 }));
  });
  expect(busy()).toBe("The video could not be built.");
  expect(page.busy.getAttribute("data-wait")).toBe("failed");
  expect(page.voiceCancel.hidden).toBe(true);
});

test("the play button, the time, the seek bar and the playback state follow the moment", () => {
  shown(() => {
    page.render(moment({ playback: "starting", now: 0 }));
  });
  expect(page.main.getAttribute("data-playback")).toBe("starting");
  expect(page.playButton.getAttribute("aria-label")).toBe("Pause");
  shown(() => {
    page.render(moment({}));
  });
  expect(page.playButton.getAttribute("aria-label")).toBe("Pause");
  expect(page.time.textContent).toBe("0:03 / 0:40");
  expect(page.seekBar.max).toBe("40");
  expect(page.seekBar.value).toBe("3");
  expect(page.seekBar.getAttribute("aria-valuetext")).toBe("0:03 of 0:40, ready to 0:10");
  shown(() => {
    page.render(moment({ playback: "paused", now: 15, readyEnd: 15 }));
  });
  expect(page.main.getAttribute("data-playback")).toBe("paused");
  expect(page.playButton.getAttribute("aria-label")).toBe("Play");
  expect(page.seekBar.getAttribute("aria-valuetext")).toBe("0:15 of 0:40, not ready");
  shown(() => {
    page.render(moment({ playback: "ended", now: 40, readyEnd: 40 }));
  });
  expect(page.playButton.getAttribute("aria-label")).toBe("Play");
});

test("the label of the seek bar names the place under the pointer: its chapter, and ready, the step of the part that is made, or not made", () => {
  shown(() => {
    page.chapters(CHAPTERS, 40);
  });
  shown(() => {
    page.render(moment({ making: { start: 25, end: 35, wait: { kind: "draw", chapter: 3 } } }));
  });
  expect(page.tip.hidden).toBe(true);
  page.hoverAt(0.125);
  expect(page.tip.hidden).toBe(false);
  expect(page.tip.textContent).toBe("0:05 · Title · Ready");
  page.hoverAt(0.75);
  expect(page.tip.textContent).toBe("0:30 · Three · Drawing chapter 3…");
  page.hoverAt(0.95);
  expect(page.tip.textContent).toBe("0:38 · Three · Not made yet");
  // The pointer leaves the bar.
  page.hoverAt(null);
  expect(page.tip.hidden).toBe(true);
});

/** The texts of the parts of each row of `list`: its lead, its title and its trail. */
const rowParts = (list: Element): string[][] =>
  [...list.querySelectorAll(".row")].map((row) =>
    [".lead", ".title", ".at", ".trail"].flatMap((part) => {
      const found = row.querySelector(part);
      return found ? [found.textContent] : [];
    }),
  );

test("the chapters: a row for each, with its number (0 on the title card), its title, its start and its length, a tick for each but the first, and a click gives its start", () => {
  const clicked: number[] = [];
  page.onChapter = (start) => clicked.push(start);
  shown(() => {
    page.chapters([...CHAPTERS.slice(0, 3), { title: "Three", start: 35 }], 40);
  });
  expect(rowParts(chapterList())).toEqual([
    ["0.", "Title", "0:00", "0:10"],
    ["1.", "One", "0:10", "0:10"],
    ["2.", "Two", "0:20", "0:15"],
    ["3.", "Three", "0:35", "0:05"],
  ]);
  shown(() => {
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
  shown(() => {
    page.render(moment({ chapter: 2 }));
  });
  expect(buttons[2]?.getAttribute("aria-current")).toBe("true");
  expect(buttons[2]?.querySelector(".lead")?.textContent).toBe("2.");
  expect([...page.ticks.querySelectorAll("span")].map((tick) => tick.style.left)).toEqual(["25%", "50%", "75%"]);
  shown(() => {
    buttons[2]?.click();
  });
  expect(clicked).toEqual([20]);
});

test("new starts and a new length keep the buttons of the chapters: the focused row keeps the focus, and a click gives its new start", () => {
  const clicked: number[] = [];
  page.onChapter = (start) => clicked.push(start);
  shown(() => {
    page.chapters(CHAPTERS, 40);
  });
  const buttons = [...chapterList().querySelectorAll("button")];
  const row = buttons[2];
  shown(() => {
    row?.focus();
  });
  expect(document.activeElement).toBe(row);
  // The build gives new starts and a new length, then one chapter less.
  shown(() => {
    page.chapters([...CHAPTERS.slice(0, 2), { title: "Two", start: 22 }, { title: "Three", start: 33 }], 45);
  });
  expect([...chapterList().querySelectorAll("button")]).toEqual(buttons);
  expect(document.activeElement).toBe(row);
  expect(rowParts(chapterList()).slice(2)).toEqual([
    ["2.", "Two", "0:22", "0:11"],
    ["3.", "Three", "0:33", "0:12"],
  ]);
  shown(() => {
    row?.click();
  });
  expect(clicked).toEqual([22]);
  shown(() => {
    page.chapters(CHAPTERS.slice(0, 3), 45);
  });
  expect([...chapterList().querySelectorAll("button")]).toEqual(buttons.slice(0, 3));
  expect(chapterList().querySelectorAll("li")).toHaveLength(3);
  expect(document.activeElement).toBe(row);
});

/** Three caption blocks in video seconds, with the start of each word. */
const BLOCKS: Subtitle[] = [
  {
    start: 0,
    end: 1.5,
    text: "The title.",
    words: [
      { text: "The", start: 0 },
      { text: "title.", start: 0.5 },
    ],
  },
  {
    start: 2,
    end: 4,
    text: "First line\nsecond line.",
    words: [
      { text: "First", start: 2 },
      { text: "line", start: 2.5 },
      { text: "second", start: 3 },
      { text: "line.", start: 3.5 },
    ],
  },
  { start: 64, end: 66, text: "Later.", words: [{ text: "Later.", start: 64 }] },
];

/** The text of each element with `aria-current="true"` in `root`. */
const marked = (root: ParentNode, selector: string): string[] =>
  [...root.querySelectorAll(`${selector}[aria-current="true"]`)].map((element) => element.textContent);

/** A drawn chapter of the transcript that starts at `start`, with `blocks`, and their text. */
const timed = (title: string, start: number, blocks: Subtitle[]): Transcribed => ({
  title,
  start,
  texts: blocks.map((b) => ({ text: b.text, words: b.words.map((w) => w.text) })),
  blocks,
});

/** The transcript of two drawn chapters: the first two blocks, then the last one. */
const TRANSCRIPT: Transcribed[] = [timed("Title", 0, BLOCKS.slice(0, 2)), timed("Six", 60, BLOCKS.slice(2))];

test("the transcript is text: for each drawn chapter its title as a heading, then a paragraph for each caption block that starts with its time; the block at the position is the current one", () => {
  shown(() => {
    page.transcript(TRANSCRIPT);
  });
  const text = transcriptText();
  const parts = [...text.querySelectorAll("h3, p")].map((part) =>
    part.tagName === "H3"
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
  shown(() => {
    page.render(moment({ now: 3, duration: 70 }));
  });
  expect(marked(text, "p")).toEqual(["0:02First line second line."]);
  // Between two blocks no caption shows, and no block is current.
  shown(() => {
    page.render(moment({ now: 1.8, duration: 70 }));
  });
  expect(marked(text, "p")).toEqual([]);
  shown(() => {
    page.render(moment({ now: 65, duration: 70 }));
  });
  expect(marked(text, "p")).toEqual(["1:04Later."]);
  // The same chapters again keep their text and the current block.
  shown(() => {
    page.transcript(TRANSCRIPT.map((c) => ({ ...c, blocks: c.blocks?.map((b) => ({ ...b, words: [...b.words] })) })));
  });
  expect(marked(text, "p")).toEqual(["1:04Later."]);
  shown(() => {
    page.clear();
  });
  expect(text.children).toHaveLength(0);
});

test("the transcript marks the word at the position: the last one that starts at or before it, in the current block; a click on the time of a block gives its start, and the text is not a control", () => {
  const clicked: number[] = [];
  page.onChapter = (start) => clicked.push(start);
  shown(() => {
    page.transcript(TRANSCRIPT);
  });
  const text = transcriptText();
  shown(() => {
    page.render(moment({ now: 2, duration: 70 }));
  });
  expect(marked(text, ".word")).toEqual(["First"]);
  shown(() => {
    page.render(moment({ now: 3.2, duration: 70 }));
  });
  expect(marked(text, ".word")).toEqual(["second"]);
  shown(() => {
    page.render(moment({ now: 3.9, duration: 70 }));
  });
  expect(marked(text, ".word")).toEqual(["line."]);
  // The next block: only its word is marked.
  shown(() => {
    page.render(moment({ now: 0.7, duration: 70 }));
  });
  expect(marked(text, ".word")).toEqual(["title."]);
  // Between two blocks no word is marked.
  shown(() => {
    page.render(moment({ now: 1.8, duration: 70 }));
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
  shown(() => {
    words[4]?.click();
  });
  shown(() => {
    text.querySelectorAll<HTMLElement>("button.at")[2]?.click();
  });
  shown(() => {
    text.querySelectorAll<HTMLElement>(".text")[1]?.click();
  });
  expect(clicked).toEqual([64]);
});

test("a new chapter keeps the rows of the drawn chapters: the focused button keeps the focus, and the marks stay right", () => {
  const [title, six] = TRANSCRIPT;
  if (!title || !six) throw new Error("view.dom.test: the transcript has two chapters");
  shown(() => {
    page.transcript([six]);
  });
  const text = transcriptText();
  shown(() => {
    page.render(moment({ now: 65, duration: 70 }));
  });
  const button = text.querySelector<HTMLElement>("button.at");
  shown(() => {
    button?.focus();
  });
  expect(document.activeElement).toBe(button);
  // The chapter before it is drawn: its rows come first, and the row of "Six" stays.
  shown(() => {
    page.transcript([title, six]);
  });
  expect(document.activeElement).toBe(button);
  expect([...text.querySelectorAll("h3")].map((heading) => heading.textContent)).toEqual(["Title", "Six"]);
  expect(text.querySelectorAll("button.at")[2]).toBe(button);
  shown(() => {
    page.render(moment({ now: 3.2, duration: 70 }));
  });
  expect(marked(text, "p")).toEqual(["0:02First line second line."]);
  expect(marked(text, ".word")).toEqual(["second"]);
  shown(() => {
    page.render(moment({ now: 65, duration: 70 }));
  });
  expect(marked(text, ".word")).toEqual(["Later."]);
});

/** `b` one second later. */
const later = (b: Subtitle): Subtitle => ({
  ...b,
  start: b.start + 1,
  end: b.end + 1,
  words: b.words.map((w) => ({ ...w, start: w.start + 1 })),
});

test("a chapter with no times shows its text in grey rows with no time, no marks and no control; its times come into the same rows", () => {
  const clicked: number[] = [];
  page.onChapter = (start) => clicked.push(start);
  const untimed = TRANSCRIPT.map((c) => ({ ...c, blocks: null }));
  shown(() => {
    page.transcript(untimed);
  });
  const text = transcriptText();
  const rows = (): HTMLElement[] => [...text.querySelectorAll<HTMLElement>("p")];
  const lines = (): string[] =>
    [...text.querySelectorAll("h3, p")].map((part) => {
      if (part.tagName === "H3") return `# ${part.textContent}`;
      const at = part.querySelector<HTMLElement>("button.at");
      const time = at && !at.hidden ? at.textContent : "no time";
      return `${part.classList.contains("untimed") ? "untimed " : ""}${time} | ${part.querySelector(".text")?.textContent ?? ""}`;
    });
  expect(lines()).toEqual([
    "# Title",
    "untimed no time | The title.",
    "untimed no time | First line second line.",
    "# Six",
    "untimed no time | Later.",
  ]);
  shown(() => {
    page.render(moment({ now: 3.2, duration: 70 }));
  });
  expect(marked(text, "p")).toEqual([]);
  expect(marked(text, ".word")).toEqual([]);
  // A grey row has no control: a click on it, or on a word of it, gives nothing.
  expect(text.querySelectorAll("button.at:not([hidden])")).toHaveLength(0);
  shown(() => {
    rows()[1]?.click();
  });
  shown(() => {
    text.querySelectorAll<HTMLElement>(".word")[6]?.click();
  });
  expect(clicked).toEqual([]);
  const sections = [...text.querySelectorAll("section")];
  const before = rows();
  const words = [...text.querySelectorAll(".word")];
  // The times come: the same elements get them.
  shown(() => {
    page.transcript(TRANSCRIPT);
  });
  expect([...text.querySelectorAll("section")]).toEqual(sections);
  expect(rows().every((row, i) => row === before[i])).toBe(true);
  expect([...text.querySelectorAll(".word")].every((word, i) => word === words[i])).toBe(true);
  expect(lines()).toEqual(["# Title", "0:00 | The title.", "0:02 | First line second line.", "# Six", "1:04 | Later."]);
  shown(() => {
    page.render(moment({ now: 3.2, duration: 70 }));
  });
  expect(marked(text, ".word")).toEqual(["second"]);
  // New times of the same text: the same rows, and the focused button keeps the focus.
  const button = text.querySelectorAll<HTMLElement>("button.at")[1];
  shown(() => {
    button?.focus();
  });
  expect(document.activeElement).toBe(button);
  const [title, six] = TRANSCRIPT;
  if (!title || !six) throw new Error("view.dom.test: the transcript has two chapters");
  shown(() => {
    page.transcript([{ ...title, blocks: title.blocks?.map(later) }, six]);
  });
  expect(document.activeElement).toBe(button);
  expect(rows().every((row, i) => row === before[i])).toBe(true);
  expect(lines()[2]).toBe("0:03 | First line second line.");
  // The build drops the drawing: the rows stay, grey again.
  shown(() => {
    page.transcript([title, { ...six, blocks: null }]);
  });
  expect(rows().every((row, i) => row === before[i])).toBe(true);
  expect(lines().at(-1)).toBe("untimed no time | Later.");
  expect(clicked).toEqual([]);
});

/** A click on the item `id` of the settings menu. */
const pick = (id: string): void => document.querySelector<HTMLElement>(`[data-item="${id}"]`)?.click();

/** A moment at `now` of a video of 70 s whose caption is the second block. */
const secondBlockAt = (now: number): Moment => moment({ now, duration: 70, caption: BLOCKS[1]?.text });

test("the captions on the video: plain text by default; with the Highlight spoken word setting on, a span for each word, and the word at the position marked", () => {
  shown(() => {
    page.transcript(TRANSCRIPT);
  });
  const line = page.captionLine;
  const at = secondBlockAt;
  shown(() => {
    page.render(at(2.6));
  });
  expect(line.textContent).toBe("First line\nsecond line.");
  expect(line.querySelectorAll(".word")).toHaveLength(0);
  pick("words:on");
  shown(() => {
    page.render(at(2.6));
  });
  expect([...line.querySelectorAll(".word")].map((word) => word.textContent)).toEqual([
    "First",
    "line",
    "second",
    "line.",
  ]);
  // The line keeps its line break.
  expect(line.textContent).toBe("First line\nsecond line.");
  expect(marked(line, ".word")).toEqual(["line"]);
  shown(() => {
    page.render(at(3.6));
  });
  expect(marked(line, ".word")).toEqual(["line."]);
  // The video's value (off): the plain text, with no spans.
  pick("reset:words");
  shown(() => {
    page.render(at(3.6));
  });
  expect(line.querySelectorAll(".word")).toHaveLength(0);
  expect(line.textContent).toBe("First line\nsecond line.");
});

test("a clip of a video with a notice (#1319) stops above the notice band: its picture is in a box of 95% of the height of the picture", () => {
  const clip = {
    kind: "video",
    path: "clips/a.mp4",
    background: "#000000",
    offset: 0,
    playing: false,
    speed: 1,
  } as const;
  page.embed({ ...clip, key: "plain" });
  expect(page.stage.querySelector(".embed")?.firstElementChild?.tagName).toBe("VIDEO");
  page.notice("Confidential — do not share");
  page.embed({ ...clip, key: "noticed" });
  const box = page.stage.querySelector(".embed")?.firstElementChild;
  expect(box?.tagName).toBe("DIV");
  expect(box?.getAttribute("style")).toContain("* 0.95)");
  expect(box?.firstElementChild?.tagName).toBe("VIDEO");
  page.embed(null);
  page.notice(null);
});

test("clear empties the stage, the chapters and the indicator of the video before", () => {
  shown(() => {
    page.chapters(CHAPTERS, 40);
  });
  shown(() => {
    page.render(waiting({ kind: "draw", chapter: 2 }, 2));
  });
  page.embed({
    key: "a",
    kind: "video",
    path: "clips/a.mp4",
    background: "#000000",
    offset: 0,
    playing: false,
    speed: 1,
  });
  shown(() => {
    page.fail("The video could not be built.", []);
  });
  expect(page.stage.querySelector(".embed")).not.toBeNull();
  shown(() => {
    page.clear();
  });
  expect([...page.stage.children]).toEqual([page.canvas, page.captionLine, page.waits]);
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

/** A video clip of `clips/a.mp4` at offset 0, paused, unless `changes` say otherwise. */
const aClip = (changes: Partial<Clip>): Clip => ({
  key: "a",
  kind: "video",
  path: "clips/a.mp4",
  background: "#000000",
  offset: 0,
  playing: false,
  speed: 1,
  ...changes,
});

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
const shownError = (): string | null | undefined => page.side.state.error?.message;

test("a clip whose file is missing shows an error naming its path, never a silent poster; when the files change and the file arrives, the error goes and the clip reads again", async () => {
  let present = false;
  page.reads(() => Promise.resolve(present ? new Uint8Array([1]) : null));
  shown(() => {
    page.embed(aClip({ path: "clips/missing.mp4" }));
  });
  await flushClip();
  expect(shownError()).toBe("The embed clip clips/missing.mp4 could not be played: no file was found at that path");
  // The same clip again on the next frame shows nothing new, and the error is the visible one.
  shown(() => {
    page.embed(aClip({ path: "clips/missing.mp4" }));
  });
  expect(query(".error").hidden).toBe(false);
  expect(query(".error").textContent).toContain("clips/missing.mp4");
  // The files change (the app calls `forgetClips` then) and the file has arrived.
  present = true;
  shown(() => {
    page.forgetClips();
  });
  expect(shownError()).toBeUndefined();
  shown(() => {
    page.embed(aClip({ path: "clips/missing.mp4" }));
  });
  await flushClip();
  expect(shownError()).toBeUndefined();
  expect(clipMedia().src).toContain("blob:");
});

test("a clip whose play() keeps rejecting surfaces once with its reason, and embed asks play() no more for it", async () => {
  page.reads(() => Promise.resolve(new Uint8Array([1, 2, 3])));
  shown(() => {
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
  shown(() => {
    page.embed(aClip({ playing: true }));
  });
  await flushClip();
  const message = "The embed clip clips/a.mp4 could not be played: NotSupportedError: The format is not supported";
  expect(plays).toBe(1);
  expect(shownError()).toBe(message);
  // The next frames ask no more, and a media `error` event for the same clip shows nothing again.
  shown(() => {
    page.embed(aClip({ playing: true }));
    media.dispatchEvent(new Event("error"));
  });
  await flushClip();
  shown(() => {
    page.embed(aClip({ playing: true }));
  });
  expect(plays).toBe(1);
  expect(held.paused).toBe(true);
  expect(shownError()).toBe(message);
  expect(query(".error").hidden).toBe(false);
  expect(query(".error").textContent).toContain("clips/a.mp4");
});

test("a play() aborted by our own pause or seek shows no error, and the next playing frame asks again", async () => {
  page.reads(() => Promise.resolve(new Uint8Array([1, 2, 3])));
  shown(() => {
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
  shown(() => {
    page.embed(aClip({ playing: true }));
  });
  expect(plays).toBe(1);
  shown(() => {
    page.embed(aClip({ playing: false }));
  });
  expect(held.pauses).toBe(1);
  pending.at(-1)?.reject(namedError("AbortError", "The play() request was interrupted by a call to pause()"));
  await flushClip();
  expect(shownError()).toBeUndefined();
  // Playing again asks again; our seek to a later offset interrupts that pending play instead.
  shown(() => {
    page.embed(aClip({ playing: true }));
  });
  expect(plays).toBe(2);
  shown(() => {
    page.embed(aClip({ playing: true, offset: 2 }));
  });
  expect(held.currentTime).toBe(2);
  pending.at(-1)?.reject(namedError("AbortError", "The play() request was interrupted"));
  await flushClip();
  expect(shownError()).toBeUndefined();
  expect(query(".error").hidden).toBe(true);
  // An abort with no pause or seek of ours since that play either: this page is the element's sole
  // author, so an aborted play is its own interruption however it arrived, and nothing shows.
  // (As after a rejected play in a browser, the media is paused again.)
  held.paused = true;
  shown(() => {
    page.embed(aClip({ playing: true, offset: 2 }));
  });
  expect(plays).toBe(3);
  pending.at(-1)?.reject(namedError("AbortError", "The play() request was interrupted"));
  await flushClip();
  expect(shownError()).toBeUndefined();
  // And the next playing frame asks again (the media is paused again after the rejection).
  held.paused = true;
  shown(() => {
    page.embed(aClip({ playing: true, offset: 2 }));
  });
  expect(plays).toBe(4);
});

test("a media error event surfaces once, naming the clip, and embed asks play() no more for it", async () => {
  page.reads(() => Promise.resolve(new Uint8Array([1, 2, 3])));
  shown(() => {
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
  expect(shownError()).toBeUndefined();
  shown(() => {
    media.dispatchEvent(new Event("error"));
  });
  const message = "The embed clip clips/a.mp4 could not be played: the browser could not load it";
  expect(shownError()).toBe(message);
  expect(query(".error").hidden).toBe(false);
  expect(query(".error").textContent).toContain("clips/a.mp4");
  // A second error event shows nothing again, and a playing frame asks no play of the failed clip.
  stubMedia(media);
  shown(() => {
    media.dispatchEvent(new Event("error"));
    page.embed(aClip({ playing: true }));
  });
  await flushClip();
  expect(plays).toBe(0);
  expect(shownError()).toBe(message);
});

/** The tab of `name`. */
const tab = (name: string): HTMLElement => {
  const found = [...document.querySelectorAll<HTMLElement>("[role=tab]")].find((one) => one.textContent === name);
  if (!found) throw new Error(`the page has no tab ${name}`);
  return found;
};

/** The names of the tabs that show, and the name of the selected one. */
const tabs = (): { shown: string[]; selected: string | undefined | null } => {
  const all = [...document.querySelectorAll<HTMLElement>("[role=tab]")];
  return {
    shown: all.filter((one) => !one.hidden).map((one) => one.textContent),
    selected: all.find((one) => one.getAttribute("aria-selected") === "true")?.textContent,
  };
};

/** For each panel, Chapters, Transcript and Videos: true when it is hidden. */
const panels = (): boolean[] =>
  ["chapters", "transcript", "videos"].map((id) => document.getElementById(`panel-${id}`)?.hidden ?? true);

/** A keydown of `key` on the element with the focus. */
const pressKey = (key: string): void => {
  document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
};

/** The header of the playlist box: it opens the list of videos. */
const series = (): HTMLElement => {
  const found = document.querySelector<HTMLElement>(".playlist > .series");
  if (!found) throw new Error("the page has no playlist box");
  return found;
};

/** The Videos panel. */
const nav = () => {
  const root = document.querySelector<HTMLElement>("#panel-videos nav");
  if (!root) throw new Error("the page has no Videos panel");
  return {
    root,
    loading: root.querySelector<HTMLElement>(":scope > .loading"),
    empty: root.querySelector<HTMLElement>(":scope > .empty"),
    buttons: [...root.querySelectorAll<HTMLButtonElement>(":scope > ol button")],
  };
};

const VIDEOS: Video[] = [
  { id: "intro", title: "Intro", sections: [], views: ["video"] },
  { id: "rates", title: "Rates", sections: [{ id: "money", title: "Money" }], views: ["video"] },
  {
    id: "banks",
    title: "Banks",
    sections: [
      { id: "money", title: "Money" },
      { id: "credit", title: "Credit" },
    ],
    views: ["video"],
  },
  { id: "intro-2", title: "Intro", sections: [], views: ["video"] },
];

test("while the list loads, the Videos panel says so and shows no list; the list hides it", () => {
  shown(() => {
    page.videos(VIDEOS);
  });
  shown(() => {
    page.listing(true);
  });
  expect(nav().loading?.hidden).toBe(false);
  expect(nav().loading?.textContent).toBe("Loading videos…");
  expect(nav().empty?.hidden).toBe(true);
  expect(nav().buttons).toEqual([]);
  shown(() => {
    page.videos(VIDEOS);
  });
  expect(nav().loading?.hidden).toBe(true);
  expect(nav().buttons).toHaveLength(4);
  shown(() => {
    page.listing(true);
  });
  shown(() => {
    page.videos([]);
  });
  expect(nav().loading?.hidden).toBe(true);
  expect(nav().empty?.hidden).toBe(false);
});

/** The heading of the list of `button`: its tag, its id and its text. */
const heading = (button: HTMLButtonElement | undefined | null): string | undefined | null => {
  const id = button?.closest("ol")?.getAttribute("aria-labelledby");
  const found = id ? document.getElementById(id) : null;
  return found ? `${found.tagName} ${found.id} ${found.textContent}` : undefined;
};

test("the list: each video once, numbered across the sections, under the heading of its section, with its id under its title", () => {
  shown(() => {
    page.videos(VIDEOS);
  });
  const { buttons } = nav();
  expect(buttons.map((button) => button.dataset["id"])).toEqual(["intro", "rates", "banks", "intro-2"]);
  expect(buttons.map((button) => button.querySelector(".number")?.textContent)).toEqual(["1.", "2.", "3.", "4."]);
  // The id shows under the title, and it is the description of the button.
  for (const button of buttons) {
    const id = button.querySelector(".id");
    expect(id?.textContent).toBe(button.dataset["id"]);
    expect(button.getAttribute("aria-describedby")).toBe(id?.id);
  }
  // The name of a row is its number and its title.
  expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual([
    "1. Intro",
    "2. Rates",
    "3. Banks",
    "4. Intro",
  ]);
  // A section is a heading and its own list; a section in a section is a list in its list. The
  // top list is the list of the panel.
  expect(buttons[0]?.closest("ol")?.getAttribute("aria-label")).toBe("Videos");
  expect(heading(buttons[1])).toBe("H3 section-1-0 Money");
  expect(heading(buttons[2])).toBe("H4 section-2-1 Credit");
  expect(
    buttons[2]?.closest("li.section")?.parentElement?.closest("li.section")?.querySelector("h3")?.textContent,
  ).toBe("Money");
  expect(buttons[3]?.closest("ol")?.getAttribute("aria-label")).toBe("Videos");
  // A list of one video shows no number, and has no series button.
  expect(series().closest<HTMLElement>(".playlist")?.hidden).toBe(false);
  shown(() => {
    page.videos([{ id: "only", title: "Only", sections: [], views: ["video"] }]);
  });
  expect(nav().buttons[0]?.querySelector(".number")).toBeNull();
  expect(series().closest<HTMLElement>(".playlist")?.hidden).toBe(true);
});

/** The ids of the marked videos of the list. */
const on = (): string[] =>
  nav().buttons.flatMap((button) =>
    button.getAttribute("aria-current") === "true" ? [button.dataset["id"] ?? ""] : [],
  );

test("a click on a video gives its id; the chosen video is the one marked, and Next names the video after it", () => {
  const chosen: string[] = [];
  page.onViewerChoice = (name) => chosen.push(name);
  shown(() => {
    page.videos(VIDEOS);
  });
  shown(() => {
    nav().buttons[1]?.click();
  });
  expect(chosen).toEqual(["rates"]);
  shown(() => {
    page.pick("rates");
  });
  expect(on()).toEqual(["rates"]);
  expect(page.nextButton.textContent).toBe("Next: 3. Banks");
  // A click on another video: the highlight moves at once.
  shown(() => {
    page.pick("banks");
  });
  expect(on()).toEqual(["banks"]);
  // A new list keeps the highlight.
  shown(() => {
    page.videos(VIDEOS);
  });
  expect(on()).toEqual(["banks"]);
  // Next shows at the end of the video, and a click on it gives the video after.
  shown(() => {
    page.render(moment({ playback: "ended", now: 40 }));
  });
  expect(page.nextButton.hidden).toBe(false);
  shown(() => {
    page.nextButton.click();
  });
  expect(chosen).toEqual(["rates", "intro-2"]);
  // The last video has no Next.
  shown(() => {
    page.pick("intro-2");
  });
  shown(() => {
    page.render(moment({ playback: "ended", now: 40 }));
  });
  expect(page.nextButton.hidden).toBe(true);
});

test("the title block names the chosen video, with its number, and the header of the playlist box above it names its sections and its place; the tabs have no counts", () => {
  shown(() => {
    page.videos(VIDEOS);
  });
  shown(() => {
    page.pick("banks");
  });
  expect(query(".video-title").textContent).toBe("3. Banks");
  expect(series().querySelector(".video-meta")?.textContent).toBe("Money · Credit · Video 3 of 4");
  expect(tabs().shown).toEqual(["Chapters", "Transcript"]);
  // A list of one video: no number and no place.
  shown(() => {
    page.videos([{ id: "only", title: "Only", sections: [], views: ["video"] }]);
  });
  shown(() => {
    page.pick("only");
  });
  expect(query(".video-title").textContent).toBe("Only");
  expect(series().querySelector(".video-meta")?.textContent).toBe("");
});

/** The links of the view switch of the title block: the name of each, its URL and its mark. */
const views = (): { name: string; href: string | null | undefined; current: string | null | undefined }[] =>
  [...document.querySelectorAll('.title-block nav[aria-label="Views"] a')].map((a) => ({
    name: a.textContent,
    href: a.getAttribute("href"),
    current: a.getAttribute("aria-current"),
  }));

test("the view switch: under the title, above the tabs, a link for each view of the chosen video; none for a video with one view", () => {
  shown(() => {
    page.videos([
      { id: "intro", title: "Intro", sections: [], views: ["video", "article"] },
      { id: "rates", title: "Rates", sections: [], views: ["video"] },
    ]);
  });
  shown(() => {
    page.pick("intro");
  });
  const order = [...document.querySelectorAll('nav[aria-label="Views"], .playlist, [role="tablist"]')];
  expect(order.map((one) => one.getAttribute("aria-label") ?? one.classList.item(0))).toEqual([
    "playlist",
    "Views",
    "Lists",
  ]);
  expect(document.querySelector('nav[aria-label="Views"]')?.previousElementSibling).toBe(query(".video-title"));
  // Each href resolved against the URL of this page (the player of intro): the MD segment
  // points at the Markdown file of the video, whatever the route of the page.
  const at = "https://host.example/site/intro/";
  expect(
    views().map((view) => ({ ...view, href: view.href == null ? null : new URL(view.href, at).pathname })),
  ).toEqual([
    { name: "Video", href: "/site/intro/", current: "page" },
    { name: "Article", href: "/site/intro/article/", current: null },
    { name: "MD", href: "/site/intro/index.md", current: null },
  ]);
  // A video whose theme turns the article off has no switch, and so no MD segment.
  shown(() => {
    page.pick("rates");
  });
  expect(views()).toEqual([]);
  // Back on a video with its article, the MD segment is in the nav again.
  shown(() => {
    page.pick("intro");
  });
  expect(views().map((view) => view.name)).toEqual(["Video", "Article", "MD"]);
});

/** The index of each marked chapter row. */
const current = (): number[] =>
  [...chapterList().querySelectorAll("button")].flatMap((button, index) =>
    button.getAttribute("aria-current") === "true" ? [index] : [],
  );

test("the chapter at the position is the current one", () => {
  shown(() => {
    page.chapters(CHAPTERS, 40);
  });
  shown(() => {
    page.render(moment({ chapter: 1 }));
  });
  expect(current()).toEqual([1]);
  shown(() => {
    page.render(moment({ chapter: 3, now: 31 }));
  });
  expect(current()).toEqual([3]);
});

test("the controls hide while the video plays, and show when it does not; the center buttons hide while the indicator shows", () => {
  shown(() => {
    page.pick("intro");
  });
  expect(page.ui.state.chosen).toBe(true);
  shown(() => {
    page.render(moment({}));
  });
  expect(page.ui.state.controls.playing).toBe(true);
  expect(page.box.getAttribute("data-controls")).toBe("hidden");
  expect(page.centerPlay.getAttribute("aria-label")).toBe("Pause");
  shown(() => {
    page.render(waiting({ kind: "draw", chapter: 0 }, 0));
  });
  expect(page.box.getAttribute("data-controls")).toBe("shown");
  expect(page.box.getAttribute("data-loading")).toBe("true");
  shown(() => {
    page.render(moment({ playback: "paused" }));
  });
  expect(page.box.getAttribute("data-controls")).toBe("shown");
  expect(page.box.hasAttribute("data-loading")).toBe(false);
  expect(page.centerPlay.getAttribute("aria-label")).toBe("Play");
});

test("the title of the site is the name of the series in the header of the playlist box", () => {
  shown(() => {
    page.siteTitle("Fixtures");
  });
  expect(series().querySelector(".series-name")?.textContent).toBe("Fixtures");
});

test("the tabs: Chapters at the start; a click selects a tab and shows only its panel; Left, Right, Home and End select and move the focus, and do not seek; the tab stays after a change of video", () => {
  shown(() => {
    page.videos(VIDEOS);
  });
  shown(() => {
    page.pick("intro");
  });
  expect(tabs().selected).toBe("Chapters");
  expect(panels()).toEqual([false, true, true]);
  shown(() => {
    tab("Transcript").click();
  });
  expect(tabs().selected).toBe("Transcript");
  expect(panels()).toEqual([true, false, true]);
  shown(() => {
    tab("Transcript").focus();
  });
  shown(() => {
    pressKey("ArrowRight");
  });
  expect(tabs().selected).toBe("Chapters");
  expect(document.activeElement).toBe(tab("Chapters"));
  shown(() => {
    pressKey("ArrowLeft");
  });
  expect(tabs().selected).toBe("Transcript");
  shown(() => {
    pressKey("Home");
  });
  expect(tabs().selected).toBe("Chapters");
  shown(() => {
    pressKey("End");
  });
  expect(tabs().selected).toBe("Transcript");
  expect(document.activeElement).toBe(tab("Transcript"));
  // The header of the playlist box opens its list, with the focus on the current video; the tabs
  // stay. A second click closes it, with the focus on the header.
  shown(() => {
    series().click();
  });
  expect(series().getAttribute("aria-expanded")).toBe("true");
  expect(panels()).toEqual([true, false, false]);
  expect(document.activeElement?.getAttribute("data-id")).toBe("intro");
  shown(() => {
    series().click();
  });
  expect(panels()).toEqual([true, false, true]);
  expect(document.activeElement).toBe(series());
  shown(() => {
    series().click();
  });
  // No key reached the shortcuts of the player: a shortcut (Left, Right: a jump) shows the
  // controls for their time.
  expect(page.ui.state.controls.awake).toBe(false);
  // Another video: the open list stays.
  shown(() => {
    page.pick("rates");
  });
  shown(() => {
    page.clear();
  });
  shown(() => {
    page.videos(VIDEOS);
  });
  expect(series().getAttribute("aria-expanded")).toBe("true");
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
            { className: "voices-list" },
            createElement("button", { type: "button", "aria-current": "true", "data-voice": "now" }),
          )
        : null,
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
  focusPlayer(box, "speed");
  expect(document.activeElement?.getAttribute("data-item")).toBe("speed");
  focusPlayer(box, "current voice");
  expect(document.activeElement?.getAttribute("data-voice")).toBe("now");
  focusPlayer(box, "context");
  expect(document.activeElement?.getAttribute("data-item")).toBe("info");
  focusPlayer(box, "settings");
  expect(document.activeElement?.className).toBe("settings-button");
  store.setState(() => false);
  expect(() => {
    focusPlayer(box, "speed");
  }).toThrow("the page has no element for the focus target speed");
  root.unmount();
});

test("the shell moves the focus in the side column after React commits the new state (#1554): the header, the current video else the list, a tab, and an error for a missing one", () => {
  const { box, store, root } = pending((visible) =>
    createElement(
      "aside",
      { className: "side" },
      createElement("button", { type: "button", className: "series" }),
      createElement(
        "section",
        { className: "playlist-list", tabIndex: -1 },
        visible ? createElement("button", { type: "button", "aria-current": "true", "data-id": "chosen" }) : null,
      ),
      visible ? createElement("button", { type: "button", "data-tab": "chapters" }) : null,
      visible ? createElement("button", { type: "button", "data-tab": "transcript" }) : null,
    ),
  );
  focusSide(box, "current video");
  expect(document.activeElement?.className).toBe("playlist-list");
  store.setState(() => true);
  focusSide(box, "current video");
  expect(document.activeElement?.getAttribute("data-id")).toBe("chosen");
  focusSide(box, "tab:transcript");
  expect(document.activeElement?.getAttribute("data-tab")).toBe("transcript");
  focusSide(box, "tab:chapters");
  expect(document.activeElement?.getAttribute("data-tab")).toBe("chapters");
  focusSide(box, "playlist");
  expect(document.activeElement?.className).toBe("series");
  store.setState(() => false);
  expect(() => {
    focusSide(box, "tab:chapters");
  }).toThrow("the page has no element for the focus target tab:chapters");
  root.unmount();
});
