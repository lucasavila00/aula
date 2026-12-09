import { beforeEach, expect, test } from "vitest";

import type { Video } from "@beff/aula-project";
import { MARKUP } from "./markup.ts";
import type { Wait } from "./playback.ts";
import type { Moment } from "./player.ts";
import type { SettingStore } from "./settings.ts";
import type { Outside } from "./ui/edge.ts";
import { Page } from "./view.ts";

// The render of the page from the state of the player (#1049): `Page.render(moment)` at each
// animation frame, and the list of videos and the chapters, on the page's markup in happy-dom.

/** A store that keeps nothing: these tests change no setting. */
const store: SettingStore = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };

/** The app's side of the page: these tests pick no voice, so a call of the voice fails the test. */
const unused = (name: string) => (): never => {
  throw new Error(`${name}: these render tests pick no voice`);
};
const outside: Outside = {
  settings: store,
  prepare: unused("prepare"),
  cancelLoad: unused("cancelLoad"),
  expect: unused("expect"),
  useVoice: unused("useVoice"),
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

test("the tooltip of the seek bar names the place under the pointer: ready, the step of the part that is made, or not made", () => {
  page.render(moment({ making: { start: 25, end: 35, wait: { kind: "draw", chapter: 3 } } }));
  expect(page.tip.hidden).toBe(true);
  page.hoverAt(0.125);
  expect(page.tip.hidden).toBe(false);
  expect(page.tip.textContent).toBe("0:05 · Ready");
  page.hoverAt(0.75);
  expect(page.tip.textContent).toBe("0:30 · Drawing chapter 3…");
  page.hoverAt(0.95);
  expect(page.tip.textContent).toBe("0:38 · Not made yet");
  // The pointer leaves the bar.
  page.hoverAt(null);
  expect(page.tip.hidden).toBe(true);
});

test("the chapters: a button for each, with its start, a tick for each but the first, and a click gives its start", () => {
  const clicked: number[] = [];
  page.onChapter = (start) => clicked.push(start);
  page.chapters(CHAPTERS, 40);
  const buttons = [...page.chapterList.querySelectorAll("button")];
  expect(buttons.map((button) => button.textContent)).toEqual(["0:00Title", "0:10One", "0:20Two", "0:30Three"]);
  expect([...page.ticks.querySelectorAll("span")].map((tick) => tick.style.left)).toEqual(["25%", "50%", "75%"]);
  buttons[2]?.click();
  expect(clicked).toEqual([20]);
});

test("clear empties the stage, the chapters and the indicator of the video before", () => {
  page.chapters(CHAPTERS, 40);
  page.render(waiting({ kind: "draw", chapter: 2 }, 2));
  page.embed({ key: "a", kind: "video", path: "clips/a.mp4", background: "#000000", offset: 0, playing: false });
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

/** The sidebar of the videos. */
const nav = () => {
  const root = document.querySelector("nav");
  if (!root) throw new Error("the page has no nav");
  return {
    loading: root.querySelector<HTMLElement>(":scope > .loading"),
    empty: root.querySelector<HTMLElement>(":scope > .empty"),
    buttons: [...root.querySelectorAll<HTMLButtonElement>(":scope > ol button")],
  };
};

const VIDEOS: Video[] = [
  { id: "intro", title: "Intro", sections: [] },
  { id: "rates", title: "Rates", sections: [{ id: "money", title: "Money" }] },
  {
    id: "banks",
    title: "Banks",
    sections: [
      { id: "money", title: "Money" },
      { id: "credit", title: "Credit" },
    ],
  },
  { id: "intro-2", title: "Intro", sections: [] },
];

test("while the list loads, the sidebar says so and shows no list; the list hides it", () => {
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
  // A section is a heading and its own list; a section in a section is a list in its list.
  expect(heading(buttons[0])).toBe('<h1 id="videos-heading">Videos</h1>');
  expect(heading(buttons[1])).toBe('<h2 id="section-1-0">Money</h2>');
  expect(heading(buttons[2])).toBe('<h3 id="section-2-1">Credit</h3>');
  expect(
    buttons[2]?.closest("li.section")?.parentElement?.closest("li.section")?.querySelector("h2")?.textContent,
  ).toBe("Money");
  expect(heading(buttons[3])).toBe('<h1 id="videos-heading">Videos</h1>');
  // A list of one video shows no number.
  page.videos([{ id: "only", title: "Only", sections: [] }]);
  expect(nav().buttons[0]?.querySelector(".number")).toBeNull();
});

test("a click on a video gives its id; the chosen video is the one highlighted, and Next names the video after it", () => {
  const chosen: string[] = [];
  page.onViewerChoice = (name) => chosen.push(name);
  page.videos(VIDEOS);
  nav().buttons[1]?.click();
  expect(chosen).toEqual(["rates"]);
  page.pick("rates");
  const on = (): string[] =>
    nav().buttons.flatMap((button) => (button.classList.contains("on") ? [button.dataset["id"] ?? ""] : []));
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
