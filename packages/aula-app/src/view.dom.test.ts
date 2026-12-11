import { beforeEach, expect, test } from "vitest";

import { staticViewPage, type Subtitle, type Video, type ViewName } from "@beff/aula-video";
import { MARKUP } from "./markup.ts";
import type { Wait } from "./playback.ts";
import type { Moment, Transcribed } from "./player.ts";
import type { SettingStore } from "./settings.ts";
import type { Outside } from "./ui/edge.ts";
import { Page } from "./view.ts";

// The render of the page from the state of the player (#1049): `Page.render(moment)` at each
// animation frame, and the list of videos and the chapters, on the page's markup in happy-dom.

/** A store that keeps nothing: these tests change no setting. */
const store: SettingStore = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };

/** What the app gives the page. These tests use no voice: a call to one fails the test. */
const noVoice = (): never => {
  throw new Error("view.dom.test: the page used a voice");
};
const outside: Outside = {
  settings: store,
  prepare: noVoice,
  cancelLoad: noVoice,
  expect: noVoice,
  useVoice: noVoice,
  useSpeed: noVoice,
  useTuning: noVoice,
};

let page: Page;
beforeEach(() => {
  document.body.innerHTML = MARKUP;
  page = new Page(document, outside);
});

/** A moment of a video of 40 s at 3 s that plays, with no wait; `with` changes its fields. */
const moment = (changes: Partial<Moment> = {}): Moment => ({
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
const waiting = (wait: Wait, chapter = 0): Moment => moment({ waiting: true, loading: true, wait, chapter });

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
  [...page.chapterList.querySelectorAll("button")].flatMap((button, index) =>
    button.getAttribute("aria-busy") === "true" ? [index] : [],
  );

test("the indicator names each step that the player waits for, and the ring is on its chapter", () => {
  page.chapters(CHAPTERS, 40);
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
    page.render(waiting(wait, 0));
    expect(busy()).toBe(text);
    expect(page.busy.getAttribute("data-wait")).toBe(wait.kind);
    expect(rings()).toEqual([chapter]);
    expect(page.voiceCancel.hidden).toBe(true);
  }
});

test("the load of a voice: its name and its share, then its start, each with Cancel; no text names the id of the voice", () => {
  page.chapters(CHAPTERS, 40);
  page.render(waiting({ kind: "voice", voice: "phonon/hugh", received: 999, total: 1000 }, 1));
  expect(busy()).toBe("Loading the voice Hugh… 99%");
  expect(page.voiceCancel.hidden).toBe(false);
  expect(rings()).toEqual([1]);
  page.render(waiting({ kind: "voice", voice: "phonon/hugh", received: 0, total: 0 }, 1));
  expect(busy()).toBe("Loading the voice Hugh… 0%");
  page.render(waiting({ kind: "start", voice: "phonon/hugh" }, 1));
  expect(busy()).toBe("Starting the voice Hugh…");
  expect(page.voiceCancel.hidden).toBe(false);
  expect(busy()).not.toContain("phonon/");
  // The sound starts: no indicator, no Cancel, no ring.
  page.render(moment({ chapter: 1 }));
  expect(busy()).toBe("");
  expect(page.voiceCancel.hidden).toBe(true);
  expect(rings()).toEqual([]);
});

test("a wait shorter than the delay, a pause and the sound show no indicator and no ring", () => {
  page.chapters(CHAPTERS, 40);
  page.render(moment({ waiting: true, loading: false, wait: { kind: "draw", chapter: 2 }, chapter: 2 }));
  expect(busy()).toBe("");
  expect(page.busy.hasAttribute("data-wait")).toBe(false);
  expect(rings()).toEqual([]);
  page.render(waiting({ kind: "draw", chapter: 2 }, 2));
  expect(busy()).toBe("Drawing chapter 2…");
  expect(rings()).toEqual([2]);
  page.render(moment({ playback: "paused", chapter: 2 }));
  expect(busy()).toBe("");
  expect(rings()).toEqual([]);
});

test("a failed build shows its error in the indicator, with no Cancel", () => {
  page.chapters(CHAPTERS, 40);
  page.render(moment({ error: "The video could not be built.", chapter: 1 }));
  expect(busy()).toBe("The video could not be built.");
  expect(page.busy.getAttribute("data-wait")).toBe("failed");
  expect(page.voiceCancel.hidden).toBe(true);
});

test("the play button, the time, the seek bar and the playback state follow the moment", () => {
  page.render(moment({ playback: "starting", now: 0 }));
  expect(page.main.getAttribute("data-playback")).toBe("starting");
  expect(page.playButton.getAttribute("aria-label")).toBe("Pause");
  page.render(moment());
  expect(page.playButton.getAttribute("aria-label")).toBe("Pause");
  expect(page.time.textContent).toBe("0:03 / 0:40");
  expect(page.seekBar.max).toBe("40");
  expect(page.seekBar.value).toBe("3");
  expect(page.seekBar.getAttribute("aria-valuetext")).toBe("0:03 of 0:40, ready to 0:10");
  page.render(moment({ playback: "paused", now: 15, readyEnd: 15 }));
  expect(page.main.getAttribute("data-playback")).toBe("paused");
  expect(page.playButton.getAttribute("aria-label")).toBe("Play");
  expect(page.seekBar.getAttribute("aria-valuetext")).toBe("0:15 of 0:40, not ready");
  page.render(moment({ playback: "ended", now: 40, readyEnd: 40 }));
  expect(page.playButton.getAttribute("aria-label")).toBe("Play");
});

test("the label of the seek bar names the place under the pointer: its chapter, and ready, the step of the part that is made, or not made", () => {
  page.chapters(CHAPTERS, 40);
  page.render(moment({ making: { start: 25, end: 35, wait: { kind: "draw", chapter: 3 } } }));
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
  page.chapters([...CHAPTERS.slice(0, 3), { title: "Three", start: 35 }], 40);
  expect(rowParts(page.chapterList)).toEqual([
    ["0.", "Title", "0:00", "0:10"],
    ["1.", "One", "0:10", "0:10"],
    ["2.", "Two", "0:20", "0:15"],
    ["3.", "Three", "0:35", "0:05"],
  ]);
  page.chapters(CHAPTERS, 40);
  const buttons = [...page.chapterList.querySelectorAll("button")];
  expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual([
    "0. 0:00 Title",
    "1. 0:10 One",
    "2. 0:20 Two",
    "3. 0:30 Three",
  ]);
  // The current row keeps its number.
  page.render(moment({ chapter: 2 }));
  expect(buttons[2]?.getAttribute("aria-current")).toBe("true");
  expect(buttons[2]?.querySelector(".lead")?.textContent).toBe("2.");
  expect([...page.ticks.querySelectorAll("span")].map((tick) => tick.style.left)).toEqual(["25%", "50%", "75%"]);
  buttons[2]?.click();
  expect(clicked).toEqual([20]);
});

test("new starts and a new length keep the buttons of the chapters: the focused row keeps the focus, and a click gives its new start", () => {
  const clicked: number[] = [];
  page.onChapter = (start) => clicked.push(start);
  page.chapters(CHAPTERS, 40);
  const buttons = [...page.chapterList.querySelectorAll("button")];
  const row = buttons[2];
  row?.focus();
  expect(document.activeElement).toBe(row);
  // The build gives new starts and a new length, then one chapter less.
  page.chapters([...CHAPTERS.slice(0, 2), { title: "Two", start: 22 }, { title: "Three", start: 33 }], 45);
  expect([...page.chapterList.querySelectorAll("button")]).toEqual(buttons);
  expect(document.activeElement).toBe(row);
  expect(rowParts(page.chapterList).slice(2)).toEqual([
    ["2.", "Two", "0:22", "0:11"],
    ["3.", "Three", "0:33", "0:12"],
  ]);
  row?.click();
  expect(clicked).toEqual([22]);
  page.chapters(CHAPTERS.slice(0, 3), 45);
  expect([...page.chapterList.querySelectorAll("button")]).toEqual(buttons.slice(0, 3));
  expect(page.chapterList.querySelectorAll("li")).toHaveLength(3);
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
  page.transcript(TRANSCRIPT);
  const text = page.transcriptText;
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
  page.render(moment({ now: 3, duration: 70 }));
  expect(marked(text, "p")).toEqual(["0:02First line second line."]);
  // Between two blocks no caption shows, and no block is current.
  page.render(moment({ now: 1.8, duration: 70 }));
  expect(marked(text, "p")).toEqual([]);
  page.render(moment({ now: 65, duration: 70 }));
  expect(marked(text, "p")).toEqual(["1:04Later."]);
  // The same chapters again keep their text and the current block.
  page.transcript(
    TRANSCRIPT.map((c) => ({ ...c, blocks: c.blocks?.map((b) => ({ ...b, words: [...b.words] })) ?? null })),
  );
  expect(marked(text, "p")).toEqual(["1:04Later."]);
  page.clear();
  expect(text.children).toHaveLength(0);
});

test("the transcript marks the word at the position: the last one that starts at or before it, in the current block; a click on a word gives its start, and a click on the time of a block its start", () => {
  const clicked: number[] = [];
  page.onChapter = (start) => clicked.push(start);
  page.transcript(TRANSCRIPT);
  const text = page.transcriptText;
  page.render(moment({ now: 2, duration: 70 }));
  expect(marked(text, ".word")).toEqual(["First"]);
  page.render(moment({ now: 3.2, duration: 70 }));
  expect(marked(text, ".word")).toEqual(["second"]);
  page.render(moment({ now: 3.9, duration: 70 }));
  expect(marked(text, ".word")).toEqual(["line."]);
  // The next block: only its word is marked.
  page.render(moment({ now: 0.7, duration: 70 }));
  expect(marked(text, ".word")).toEqual(["title."]);
  // Between two blocks no word is marked.
  page.render(moment({ now: 1.8, duration: 70 }));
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
  words[4]?.click();
  text.querySelectorAll<HTMLElement>("button.at")[2]?.click();
  // A click between two words (on the text of the block, not on a word) gives nothing.
  text.querySelectorAll<HTMLElement>(".text")[1]?.click();
  expect(clicked).toEqual([3, 64]);
});

test("a new chapter keeps the rows of the drawn chapters: the focused button keeps the focus, and the marks stay right", () => {
  const [title, six] = TRANSCRIPT;
  if (!title || !six) throw new Error("view.dom.test: the transcript has two chapters");
  page.transcript([six]);
  const text = page.transcriptText;
  page.render(moment({ now: 65, duration: 70 }));
  const button = text.querySelector<HTMLElement>("button.at");
  button?.focus();
  expect(document.activeElement).toBe(button);
  // The chapter before it is drawn: its rows come first, and the row of "Six" stays.
  page.transcript([title, six]);
  expect(document.activeElement).toBe(button);
  expect([...text.querySelectorAll("h3")].map((heading) => heading.textContent)).toEqual(["Title", "Six"]);
  expect(text.querySelectorAll("button.at")[2]).toBe(button);
  page.render(moment({ now: 3.2, duration: 70 }));
  expect(marked(text, "p")).toEqual(["0:02First line second line."]);
  expect(marked(text, ".word")).toEqual(["second"]);
  page.render(moment({ now: 65, duration: 70 }));
  expect(marked(text, ".word")).toEqual(["Later."]);
});

/** `b` one second later. */
const later = (b: Subtitle): Subtitle => ({
  ...b,
  start: b.start + 1,
  end: b.end + 1,
  words: b.words.map((w) => ({ ...w, start: w.start + 1 })),
});

test("a chapter with no times shows its text in grey rows with no time and no marks; its times come into the same rows, and a click on a grey row gives the start of its chapter", () => {
  const clicked: number[] = [];
  page.onChapter = (start) => clicked.push(start);
  const untimed = TRANSCRIPT.map((c) => ({ ...c, blocks: null }));
  page.transcript(untimed);
  const text = page.transcriptText;
  const rows = (): HTMLElement[] => [...text.querySelectorAll<HTMLElement>("p")];
  const shown = (): string[] =>
    [...text.querySelectorAll("h3, p")].map((part) => {
      if (part.tagName === "H3") return `# ${part.textContent}`;
      const at = part.querySelector<HTMLElement>("button.at");
      const time = at && !at.hidden ? at.textContent : "no time";
      return `${part.classList.contains("untimed") ? "untimed " : ""}${time} | ${part.querySelector(".text")?.textContent ?? ""}`;
    });
  expect(shown()).toEqual([
    "# Title",
    "untimed no time | The title.",
    "untimed no time | First line second line.",
    "# Six",
    "untimed no time | Later.",
  ]);
  page.render(moment({ now: 3.2, duration: 70 }));
  expect(marked(text, "p")).toEqual([]);
  expect(marked(text, ".word")).toEqual([]);
  // A click on a grey row, or on a word of it, gives the start of its chapter.
  rows()[1]?.click();
  text.querySelectorAll<HTMLElement>(".word")[6]?.click();
  expect(clicked).toEqual([0, 60]);
  const sections = [...text.querySelectorAll("section")];
  const before = rows();
  const words = [...text.querySelectorAll(".word")];
  // The times come: the same elements get them.
  page.transcript(TRANSCRIPT);
  expect([...text.querySelectorAll("section")]).toEqual(sections);
  expect(rows().every((row, i) => row === before[i])).toBe(true);
  expect([...text.querySelectorAll(".word")].every((word, i) => word === words[i])).toBe(true);
  expect(shown()).toEqual(["# Title", "0:00 | The title.", "0:02 | First line second line.", "# Six", "1:04 | Later."]);
  page.render(moment({ now: 3.2, duration: 70 }));
  expect(marked(text, ".word")).toEqual(["second"]);
  // New times of the same text: the same rows, and the focused button keeps the focus.
  const button = text.querySelectorAll<HTMLElement>("button.at")[1];
  button?.focus();
  expect(document.activeElement).toBe(button);
  const [title, six] = TRANSCRIPT;
  if (!title || !six) throw new Error("view.dom.test: the transcript has two chapters");
  page.transcript([{ ...title, blocks: title.blocks?.map(later) ?? null }, six]);
  expect(document.activeElement).toBe(button);
  expect(rows().every((row, i) => row === before[i])).toBe(true);
  expect(shown()[2]).toBe("0:03 | First line second line.");
  // The build drops the drawing: the rows stay, grey again.
  page.transcript([title, { ...six, blocks: null }]);
  expect(rows().every((row, i) => row === before[i])).toBe(true);
  expect(shown().at(-1)).toBe("untimed no time | Later.");
  expect(clicked).toEqual([0, 60]);
});

/** A click on the item `id` of the settings menu. */
const pick = (id: string): void => document.querySelector<HTMLElement>(`[data-item="${id}"]`)?.click();

/** A moment at `now` of a video of 70 s whose caption is the second block. */
const secondBlockAt = (now: number): Moment => moment({ now, duration: 70, caption: BLOCKS[1]?.text ?? null });

test("the captions on the video: plain text by default; with the Highlight spoken word setting on, a span for each word, and the word at the position marked", () => {
  page.transcript(TRANSCRIPT);
  const line = page.captionLine;
  const at = secondBlockAt;
  page.render(at(2.6));
  expect(line.textContent).toBe("First line\nsecond line.");
  expect(line.querySelectorAll(".word")).toHaveLength(0);
  pick("words:on");
  page.render(at(2.6));
  expect([...line.querySelectorAll(".word")].map((word) => word.textContent)).toEqual([
    "First",
    "line",
    "second",
    "line.",
  ]);
  // The line keeps its line break.
  expect(line.textContent).toBe("First line\nsecond line.");
  expect(marked(line, ".word")).toEqual(["line"]);
  page.render(at(3.6));
  expect(marked(line, ".word")).toEqual(["line."]);
  // The video's value (off): the plain text, with no spans.
  pick("reset:words");
  page.render(at(3.6));
  expect(line.querySelectorAll(".word")).toHaveLength(0);
  expect(line.textContent).toBe("First line\nsecond line.");
});

test("clear empties the stage, the chapters and the indicator of the video before", () => {
  page.chapters(CHAPTERS, 40);
  page.render(waiting({ kind: "draw", chapter: 2 }, 2));
  page.embed({
    key: "a",
    kind: "video",
    path: "clips/a.mp4",
    background: "#000000",
    offset: 0,
    playing: false,
    speed: 1,
  });
  page.fail("The video could not be built.");
  expect(page.stage.querySelector(".embed")).not.toBeNull();
  page.clear();
  expect([...page.stage.children]).toEqual([page.canvas, page.captionLine, page.waits]);
  expect(page.canvas.hidden).toBe(true);
  expect(page.canvas.hasAttribute("data-index")).toBe(false);
  expect(page.chapterList.children).toHaveLength(0);
  expect(page.ticks.children).toHaveLength(0);
  expect(busy()).toBe("");
  expect(page.alert.hidden).toBe(true);
});

/** The tab of `name`. */
const tab = (name: string): HTMLElement => {
  const found = [...document.querySelectorAll<HTMLElement>("[role=tab]")].find((one) => one.textContent === name);
  if (!found) throw new Error(`the page has no tab ${name}`);
  return found;
};

/** The names of the tabs that show, and the name of the selected one. */
const tabs = (): { shown: string[]; selected: string | undefined } => {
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
  page.videos(VIDEOS);
  page.listing(true);
  expect(nav().loading?.hidden).toBe(false);
  expect(nav().loading?.textContent).toBe("Loading videos…");
  expect(nav().empty?.hidden).toBe(true);
  expect(nav().buttons).toEqual([]);
  page.videos(VIDEOS);
  expect(nav().loading?.hidden).toBe(true);
  expect(nav().buttons).toHaveLength(4);
  page.listing(true);
  page.videos([]);
  expect(nav().loading?.hidden).toBe(true);
  expect(nav().empty?.hidden).toBe(false);
});

/** The heading of the list of `button`, as HTML. */
const heading = (button: HTMLButtonElement | undefined): string | undefined => {
  const id = button?.closest("ol")?.getAttribute("aria-labelledby");
  return id ? document.getElementById(id)?.outerHTML : undefined;
};

test("the list: each video once, numbered across the sections, under the heading of its section, with its id under its title", () => {
  page.videos(VIDEOS);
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
  expect(heading(buttons[1])).toBe('<h3 id="section-1-0">Money</h3>');
  expect(heading(buttons[2])).toBe('<h4 id="section-2-1">Credit</h4>');
  expect(
    buttons[2]?.closest("li.section")?.parentElement?.closest("li.section")?.querySelector("h3")?.textContent,
  ).toBe("Money");
  expect(buttons[3]?.closest("ol")?.getAttribute("aria-label")).toBe("Videos");
  // A list of one video shows no number, and has no series button.
  expect(series().closest<HTMLElement>(".playlist")?.hidden).toBe(false);
  page.videos([{ id: "only", title: "Only", sections: [], views: ["video"] }]);
  expect(nav().buttons[0]?.querySelector(".number")).toBeNull();
  expect(series().closest<HTMLElement>(".playlist")?.hidden).toBe(true);
});

test("a click on a video gives its id; the chosen video is the one marked, and Next names the video after it", () => {
  const chosen: string[] = [];
  page.onViewerChoice = (name) => chosen.push(name);
  page.videos(VIDEOS);
  nav().buttons[1]?.click();
  expect(chosen).toEqual(["rates"]);
  page.pick("rates");
  const on = (): string[] =>
    nav().buttons.flatMap((button) =>
      button.getAttribute("aria-current") === "true" ? [button.dataset["id"] ?? ""] : [],
    );
  expect(on()).toEqual(["rates"]);
  expect(page.nextButton.textContent).toBe("Next: 3. Banks");
  // A click on another video: the highlight moves at once.
  page.pick("banks");
  expect(on()).toEqual(["banks"]);
  // A new list keeps the highlight.
  page.videos(VIDEOS);
  expect(on()).toEqual(["banks"]);
  // Next shows at the end of the video, and a click on it gives the video after.
  page.render(moment({ playback: "ended", now: 40 }));
  expect(page.nextButton.hidden).toBe(false);
  page.nextButton.click();
  expect(chosen).toEqual(["rates", "intro-2"]);
  // The last video has no Next.
  page.pick("intro-2");
  page.render(moment({ playback: "ended", now: 40 }));
  expect(page.nextButton.hidden).toBe(true);
});

test("the title block names the chosen video, with its number, and the header of the playlist box under it names its sections and its place; the tabs have no counts", () => {
  page.videos(VIDEOS);
  page.pick("banks");
  expect(page.videoTitle.textContent).toBe("3. Banks");
  expect(page.videoMeta.textContent).toBe("Money · Credit · Video 3 of 4");
  expect(series().querySelector(".video-meta")).toBe(page.videoMeta);
  expect(tabs().shown).toEqual(["Chapters", "Transcript"]);
  // A list of one video: no number and no place.
  page.videos([{ id: "only", title: "Only", sections: [], views: ["video"] }]);
  page.pick("only");
  expect(page.videoTitle.textContent).toBe("Only");
  expect(page.videoMeta.textContent).toBe("");
});

/** The links of the view switch of the title block: the name of each, its URL and its mark. */
const views = (): { name: string; href: string | null; current: string | null }[] =>
  [...document.querySelectorAll('.title-block nav[aria-label="Views"] a')].map((a) => ({
    name: a.textContent,
    href: a.getAttribute("href"),
    current: a.getAttribute("aria-current"),
  }));

test("the view switch: under the title, above the tabs, a link for each view of the chosen video; none for a video with one view", () => {
  page.videos([
    { id: "intro", title: "Intro", sections: [], views: ["video", "article"] },
    { id: "rates", title: "Rates", sections: [], views: ["video"] },
  ]);
  page.pick("intro");
  const order = [...document.querySelectorAll('nav[aria-label="Views"], .playlist, [role="tablist"]')];
  expect(order.map((element) => element.getAttribute("aria-label") ?? element.className)).toEqual([
    "Views",
    "playlist",
    "Lists",
  ]);
  expect(document.querySelector('nav[aria-label="Views"]')?.previousElementSibling).toBe(page.videoTitle);
  expect(views()).toEqual([
    { name: "Video", href: "intro/", current: "page" },
    { name: "Article", href: "intro/article/", current: null },
    { name: "MD", href: "intro/index.md", current: null },
  ]);
  // A video whose theme turns the article off has no switch, and so no MD segment.
  page.pick("rates");
  expect(views()).toEqual([]);
  // Back on a video with its article, the MD segment is in the nav again.
  page.pick("intro");
  expect(views().map((view) => view.name)).toEqual(["Video", "Article", "MD"]);
});

test("the chapter at the position is the current one", () => {
  page.chapters(CHAPTERS, 40);
  const current = (): number[] =>
    [...page.chapterList.querySelectorAll("button")].flatMap((button, index) =>
      button.getAttribute("aria-current") === "true" ? [index] : [],
    );
  page.render(moment({ chapter: 1 }));
  expect(current()).toEqual([1]);
  page.render(moment({ chapter: 3, now: 31 }));
  expect(current()).toEqual([3]);
});

test("the controls hide while the video plays, and show when it does not; the center buttons hide while the indicator shows", () => {
  page.pick("intro");
  expect(page.uiState.chosen).toBe(true);
  page.render(moment());
  expect(page.uiState.controls.playing).toBe(true);
  expect(page.box.getAttribute("data-controls")).toBe("hidden");
  expect(page.centerPlay.getAttribute("aria-label")).toBe("Pause");
  page.render(waiting({ kind: "draw", chapter: 0 }));
  expect(page.box.getAttribute("data-controls")).toBe("shown");
  expect(page.box.getAttribute("data-loading")).toBe("true");
  page.render(moment({ playback: "paused" }));
  expect(page.box.getAttribute("data-controls")).toBe("shown");
  expect(page.box.hasAttribute("data-loading")).toBe(false);
  expect(page.centerPlay.getAttribute("aria-label")).toBe("Play");
});

test("the title of the site is the name of the series in the header of the playlist box", () => {
  page.siteTitle("Examples");
  expect(series().querySelector(".series-name")?.textContent).toBe("Examples");
});

test("the tabs: Chapters at the start; a click selects a tab and shows only its panel; Left, Right, Home and End select and move the focus, and do not seek; the tab stays after a change of video", () => {
  page.videos(VIDEOS);
  page.pick("intro");
  expect(tabs().selected).toBe("Chapters");
  expect(panels()).toEqual([false, true, true]);
  tab("Transcript").click();
  expect(tabs().selected).toBe("Transcript");
  expect(panels()).toEqual([true, false, true]);
  tab("Transcript").focus();
  pressKey("ArrowRight");
  expect(tabs().selected).toBe("Chapters");
  expect(document.activeElement).toBe(tab("Chapters"));
  pressKey("ArrowLeft");
  expect(tabs().selected).toBe("Transcript");
  pressKey("Home");
  expect(tabs().selected).toBe("Chapters");
  pressKey("End");
  expect(tabs().selected).toBe("Transcript");
  expect(document.activeElement).toBe(tab("Transcript"));
  // The header of the playlist box opens its list, with the focus on the current video; the tabs
  // stay. A second click closes it, with the focus on the header.
  series().click();
  expect(series().getAttribute("aria-expanded")).toBe("true");
  expect(panels()).toEqual([true, false, false]);
  expect(document.activeElement?.getAttribute("data-id")).toBe("intro");
  series().click();
  expect(panels()).toEqual([true, false, true]);
  expect(document.activeElement).toBe(series());
  series().click();
  // No key reached the shortcuts of the player: a shortcut (Left, Right: a jump) shows the
  // controls for their time.
  expect(page.uiState.controls.awake).toBe(false);
  // Another video: the open list stays.
  page.pick("rates");
  page.clear();
  page.videos(VIDEOS);
  expect(series().getAttribute("aria-expanded")).toBe("true");
});

test("a static view renders the side column from the same parts as the player page: the playlist box, the title block, the switch, the chapter rows (with no times) and the rows of the list of videos (#1260)", () => {
  const videos = VIDEOS.map((video) => ({ ...video, views: ["video", "article"] as ViewName[] }));
  page.videos(videos);
  page.pick("banks");
  page.chapters(CHAPTERS, 40);
  page.render(moment());
  const html = staticViewPage({
    videos,
    index: 2,
    view: "article",
    site: "Course",
    chapters: CHAPTERS.map((chapter) => chapter.title),
    mode: "viewer",
    page: { accent: { light: "#0B57D0", dark: "#8AB4F8" }, article: true, slides: true },
    styles: [],
    base: "../../",
    content: "",
  });
  const article = new DOMParser().parseFromString(html, "text/html");
  const player = document;
  const both = <T>(read: (root: Document) => T): T[] => [read(player), read(article)];
  // The header of the playlist box: the same element.
  page.siteTitle("Course");
  const [button, buttonThere] = both((root) => root.querySelector(".playlist > .series")?.outerHTML);
  expect(buttonThere).toBe(button);
  // The side column: the title block, the playlist box, then the parts of the video.
  const order = both((root) =>
    [...(root.querySelector(".side")?.children ?? [])]
      .map((child) => child.className)
      .filter((name) => ["title-block", "playlist"].includes(name)),
  );
  expect(order).toEqual([
    ["title-block", "playlist"],
    ["title-block", "playlist"],
  ]);
  // The title block: the same parts in the same order; the title is the h1 of the player page, and a
  // `p` in the article, whose h1 is at the top of the view.
  expect(
    both((root) => [...(root.querySelector(".title-block")?.children ?? [])].map((child) => child.className)),
  ).toEqual([
    ["video-title", "views"],
    ["video-title", "views"],
  ]);
  // The MD segment (#1263): inside the switch in the player and in the static view, and not a view.
  expect(both((root) => root.querySelector(".title-block .views a.markdown")?.textContent)).toEqual(["MD", "MD"]);
  expect(both((root) => root.querySelector(".title-block .views a.markdown")?.getAttribute("href"))).toEqual([
    "banks/index.md",
    "banks/index.md",
  ]);
  expect(both((root) => root.querySelector(".title-block .views a.markdown")?.getAttribute("aria-current"))).toEqual([
    null,
    null,
  ]);
  expect(both((root) => root.querySelector(".title-block .video-title")?.textContent)).toEqual([
    "3. Banks",
    "3. Banks",
  ]);
  expect(both((root) => [...root.querySelectorAll(".views a")].map((a) => a.getAttribute("href")))).toEqual([
    ["banks/", "banks/article/", "banks/index.md"],
    ["banks/", "banks/article/", "banks/index.md"],
  ]);
  // The chapter rows: the same lead and title; the player adds the times.
  const rows = both((root) =>
    [...root.querySelectorAll("ol.chapters .row")].map((row) => [
      row.querySelector(".lead")?.outerHTML,
      row.querySelector(".title")?.outerHTML,
    ]),
  );
  expect(rows[1]).toEqual(rows[0]);
  expect(rows[0]).toHaveLength(4);
  // The list of videos: the same headings, and the same rows (a button in the player, a link here).
  const list = both((root) =>
    [...root.querySelectorAll('ol[aria-label="Videos"] :is(h3, h4, .row)')].map((row) => [
      row.tagName === "A" || row.tagName === "BUTTON" ? "row" : row.outerHTML,
      row.innerHTML,
      row.getAttribute("aria-label"),
      row.getAttribute("aria-current"),
    ]),
  );
  expect(list[1]).toEqual(list[0]);
});
