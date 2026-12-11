import { Window } from "happy-dom";
import { expect, test } from "vitest";

import { PAGE_STYLE } from "@beff/aula-core/page-tokens";
import type { ChapterText } from "@beff/aula-core/text";

import { articleHtml } from "./article.ts";
import { applyLook, eagerStills, type Look, staticViewPage, type StaticView, wirePlaylist } from "./static-view.ts";
import type { Video } from "./video-types.ts";

// The article of a video (#1261) and the page of a static view (#1260), parsed as a browser parses
// them.

const at = { file: "a.ts", line: 1, col: 1 };

/** A paragraph with the `say` rows `says`, the notes `notes` and one move for each of `moveNotes`. */
const paragraph = (
  says: string[],
  notes: Record<string, string[]> = {},
  moveNotes: string[] = [],
): ChapterText["paragraphs"][number] => ({
  notes: Object.entries(notes).map(([key, values]) => ({ key, values })),
  says: says.map((text) => ({ place: at, text, spoken: text.toUpperCase(), plain: [], readers: [] })),
  moves: moveNotes.map((note) => ({ place: at, note, timing: "25%", done: true, say: 0 })),
  embeds: [],
});

/** A chapter with the heading `heading` and the paragraphs `paragraphs`. */
const chapter = (heading: string, paragraphs: ChapterText["paragraphs"]): ChapterText => ({
  heading,
  headingSpoken: heading,
  headingPlain: [],
  headingReaders: [],
  metaphor: "",
  paragraphs,
});

const dom = new Window().document;

/** The elements of `html`, inert: no style sheet loads and no script runs. */
function parse(html: string) {
  const template = dom.createElement("template");
  template.innerHTML = html;
  return template.content;
}

test("the article: the title of the video as its one h1, a heading h2 for each chapter with its number and id, then a paragraph for each paragraph with its id and its written words, and no links", () => {
  const html = articleHtml("Start <Here>", [
    chapter("The <bundle>", [paragraph(["A dot", "appears & stays."]), paragraph(["Then it moves."])]),
    chapter("Empty", []),
  ]);
  const page = parse(html);
  expect([...page.querySelectorAll("h1")].map((h) => h.textContent)).toEqual(["Start <Here>"]);
  expect([...page.querySelectorAll("h2")].map((h) => [h.id, h.textContent])).toEqual([
    ["c1", "1. The <bundle>"],
    ["c2", "2. Empty"],
  ]);
  const paragraphs = [...page.querySelectorAll("p[id]")];
  expect(paragraphs.map((p) => [p.id, p.textContent.trim()])).toEqual([
    ["c1p1", "A dot appears & stays."],
    ["c1p2", "Then it moves."],
  ]);
  // No link into the video: the view switch has the place.
  expect(page.querySelectorAll("a")).toHaveLength(0);
  // The heading names its section; a chapter with no paragraph has its heading only.
  expect(page.querySelector("section:nth-of-type(2)")?.children.length).toBe(1);
});

test("with the stills (#1265): each paragraph has its still before its text, the id on the element that holds both, and the alt of its show notes (empty when it has none)", () => {
  const page = parse(
    articleHtml(
      "Start Here",
      [
        chapter("A dot appears", [
          paragraph(["A dot", "appears."], {}, ["a dot fades in", "the dot stays"]),
          paragraph(["Then it moves."]),
        ]),
      ],
      "start-here/slides",
    ),
  );
  const wrappers = [...page.querySelectorAll(".paragraph")];
  expect(wrappers.map((w) => w.id)).toEqual(["c1p1", "c1p2"]);
  // The still is before the text, and the p has no id of its own.
  expect(
    wrappers.map((w) =>
      [...w.children].map((child) => (child.tagName === "IMG" ? "img" : child.tagName.toLowerCase())),
    ),
  ).toEqual([
    ["figure", "p"],
    ["figure", "p"],
  ]);
  expect(page.querySelectorAll("p[id]")).toHaveLength(0);
  const imgs = [...page.querySelectorAll("figure.still img")].map((img) => [
    img.getAttribute("src"),
    img.getAttribute("width"),
    img.getAttribute("height"),
    img.getAttribute("loading"),
    img.getAttribute("decoding"),
    img.getAttribute("alt"),
  ]);
  expect(imgs).toEqual([
    ["start-here/slides/c1p1.png", "1280", "720", "lazy", "async", "a dot fades in the dot stays"],
    ["start-here/slides/c1p2.png", "1280", "720", "lazy", "async", ""],
  ]);
  expect(wrappers.map((w) => w.querySelector("p")?.textContent.trim())).toEqual(["A dot appears.", "Then it moves."]);
});

test("without the stills (page.slides off, #1265): no img, and the id is on the p as before", () => {
  const page = parse(articleHtml("V", [chapter("One", [paragraph(["A dot appears."], {}, ["a dot fades in"])])], null));
  expect(page.querySelectorAll("img")).toHaveLength(0);
  expect(page.querySelector("p[id='c1p1']")?.textContent.trim()).toBe("A dot appears.");
});

test("before a print, every lazy still loads at once (#1265)", () => {
  const html = staticViewPage(
    view({
      content: articleHtml(
        "Start Here",
        [chapter("A dot appears", [paragraph(["A dot appears."], {}, ["a dot"])])],
        "start-here/slides",
      ),
    }),
  );
  expect(html).toContain("beforeprint");
  const window = new Window();
  window.document.body.innerHTML = html;
  eagerStills(window.document);
  expect([...window.document.querySelectorAll("img")].map((img) => img.getAttribute("loading"))).toEqual(["eager"]);
});

test("the notes for the author are not on the page: no sources and no mechanism", () => {
  const page = parse(
    articleHtml("V", [
      chapter("One", [
        paragraph(["Rates rise."], {
          mechanism: ["the bank sells bonds"],
          sources: ["https://example.org/rates", "/home/maker/notes/rates.md"],
        }),
      ]),
    ]),
  );
  expect(page.querySelector("#c1p1")?.textContent.trim()).toBe("Rates rise.");
  expect(page.textContent).not.toContain("the bank sells bonds");
  expect(page.textContent).not.toContain("example.org");
  expect(page.textContent).not.toContain("rates.md");
  expect(page.textContent).not.toContain("Sources");
});

const START: Video = {
  id: "start-here",
  title: "Start Here",
  sections: [{ id: "s", title: "Series" }],
  views: ["video", "article"],
};
const LAST: Video = { id: "last", title: "Last <One>", sections: [], views: ["video", "article"] };
const VIDEOS: Video[] = [START, { id: "next-steps", title: "Next Steps", sections: [], views: ["video"] }, LAST];

const view = (changes: Partial<StaticView>): StaticView => ({
  videos: VIDEOS,
  index: 0,
  view: "article",
  site: "Course",
  chapters: ["Start Here", "A dot appears", "A dot moves"],
  mode: "viewer",
  page: { accent: { light: "#0B57D0", dark: "#8AB4F8" }, article: true, slides: true },
  styles: ["./assets/index.css"],
  base: "../../",
  content: articleHtml("Start Here", [chapter("A dot appears", [])]),
  ...changes,
});

test("the page of a static view: the side column of the player page (the title, the switch, the playlist box, the chapters), then the view", () => {
  const page = parse(staticViewPage(view({})));
  expect(page.querySelector("title")?.textContent).toBe("Start Here · Article");
  expect(page.querySelector("base")?.getAttribute("href")).toBe("../../");
  expect(page.querySelector('link[rel="stylesheet"]')?.getAttribute("href")).toBe("./assets/index.css");
  // The page tokens (#1270): app.css does not declare them, so the static page carries
  // PAGE_STYLE in its head, as the player page does before the splash.
  expect(page.querySelector("style")?.textContent).toBe(PAGE_STYLE);
  // The title block names the video; the one h1 is the title at the top of the view.
  expect(page.querySelector(".title-block .video-title")?.textContent).toBe("1. Start Here");
  expect([...page.querySelectorAll("h1")].map((h) => [h.id, h.textContent])).toEqual([["c0", "Start Here"]]);
  expect(page.querySelector("main > .static-view h1")?.textContent).toBe("Start Here");
  // The side column: the title block (the title, then the switch), the playlist box, the chapters.
  const side = page.querySelector("main > aside.side");
  expect([...(side?.children ?? [])].map((child) => child.className)).toEqual(["title-block", "playlist", "panel"]);
  const block = side?.querySelector(".title-block");
  expect([...(block?.children ?? [])].map((child) => child.className)).toEqual(["video-title", "views"]);
  // The MD segment (#1263) inside the switch, and the alternate link in the head.
  expect(block?.querySelector(".views a.markdown")?.textContent).toBe("MD");
  expect(block?.querySelector(".views a.markdown")?.getAttribute("href")).toBe("start-here/index.md");
  expect(block?.querySelector(".views a.markdown")?.getAttribute("aria-current")).toBeNull();
  expect(page.querySelector('link[rel="alternate"]')?.getAttribute("href")).toBe("start-here/index.md");
  expect(page.querySelector('link[rel="alternate"]')?.getAttribute("type")).toBe("text/markdown");
  expect(page.querySelector(".playlist .series-name")?.textContent).toBe("Course");
  expect(page.querySelector(".playlist .video-meta")?.textContent).toBe("Series · Video 1 of 3");
  expect(page.querySelector(".playlist .series")?.getAttribute("aria-expanded")).toBe("false");
  const links = [...page.querySelectorAll('nav[aria-label="Views"] a')];
  expect(links.map((a) => [a.textContent, a.getAttribute("href"), a.getAttribute("aria-current")])).toEqual([
    ["Video", "start-here/", null],
    ["Article", "start-here/article/", "page"],
    ["MD", "start-here/index.md", null],
  ]);
  // The rows of the chapters of the player, with no times, each a link to its place.
  const rows = [...page.querySelectorAll('#panel-chapters ol[aria-label="Chapters"] a.row')];
  expect(rows.map((a) => [a.getAttribute("aria-label"), a.getAttribute("href")])).toEqual([
    ["0. Start Here", "start-here/article/#c0"],
    ["1. A dot appears", "start-here/article/#c1"],
    ["2. A dot moves", "start-here/article/#c2"],
  ]);
  expect(page.querySelector(".row .at, .row .trail")).toBeNull();
  // The list of videos: each row a link to the same view of the video, else to its player.
  const videos = page.querySelector("#panel-videos");
  expect(videos?.hasAttribute("hidden")).toBe(true);
  const rowsOfVideos = [...(videos?.querySelectorAll('ol[aria-label="Videos"] a.row') ?? [])];
  expect(
    rowsOfVideos.map((a) => [a.getAttribute("aria-label"), a.getAttribute("href"), a.getAttribute("aria-current")]),
  ).toEqual([
    ["1. Start Here", "start-here/article/", "true"],
    ["2. Next Steps", "next-steps/", null],
    ["3. Last <One>", "last/article/", null],
  ]);
  // No link to the next video at the end: the list of videos has it.
  expect(page.querySelector(".static-view a")).toBeNull();
});

test("the header of the playlist box of a static view opens its list with the focus on the current video, and closes it with the focus on the header; the chapters stay", () => {
  const window = new Window();
  const { document } = window;
  document.body.innerHTML = staticViewPage(view({ index: 2 }));
  wirePlaylist(document);
  const header = document.querySelector(".playlist .series");
  const click = (): void => {
    header?.dispatchEvent(new window.MouseEvent("click"));
  };
  const hidden = () => [
    document.querySelector("#panel-chapters")?.hasAttribute("hidden"),
    document.querySelector("#panel-videos")?.hasAttribute("hidden"),
  ];
  expect(hidden()).toEqual([false, true]);
  click();
  expect(header?.getAttribute("aria-expanded")).toBe("true");
  expect(hidden()).toEqual([false, false]);
  expect(document.activeElement?.getAttribute("data-id")).toBe("last");
  click();
  expect(header?.getAttribute("aria-expanded")).toBe("false");
  expect(hidden()).toEqual([false, true]);
  expect(document.activeElement).toBe(header);
});

test("a video alone in its list has no number and no playlist box, and one view has no switch", () => {
  const alone = parse(staticViewPage(view({ videos: [{ ...START, sections: [], views: ["video"] }] })));
  expect(alone.querySelector(".video-title")?.textContent).toBe("Start Here");
  expect(alone.querySelector(".playlist")?.hasAttribute("hidden")).toBe(true);
  expect(alone.querySelector('nav[aria-label="Views"]')).toBeNull();
  // No article: no MD segment and no alternate link either (#1263).
  expect(alone.querySelector("a.markdown")).toBeNull();
  expect(alone.querySelector('link[rel="alternate"]')).toBeNull();
});

/** The mode and the accent that `applyLook` sets with the look `look`, the kept Appearance `kept`
 * and a browser that prefers `dark`. */
function look(chosen: Look, kept: string | null, dark = false): { mode: string | undefined; accent: string } {
  const root = dom.createElement("html");
  applyLook(chosen, kept, dark, root);
  return { mode: root.dataset["mode"], accent: root.style.getPropertyValue("--aula-accent") };
}

test("the page takes the mode of the theme, else the kept Appearance of the player, else the browser's, and the accent of that mode", () => {
  const accent = { light: "#123456", dark: "#ABCDEF" };
  const viewer: Look = { mode: "viewer", accent };
  expect(look(viewer, JSON.stringify({ mode: "dark" }))).toEqual({ mode: "dark", accent: "#ABCDEF" });
  expect(look(viewer, JSON.stringify({ mode: "light" }), true)).toEqual({ mode: "light", accent: "#123456" });
  expect(look(viewer, null, true)).toEqual({ mode: "dark", accent: "#ABCDEF" });
  expect(look(viewer, "not json", false)).toEqual({ mode: "light", accent: "#123456" });
  expect(look(viewer, JSON.stringify({ mode: "sepia" }), true)).toEqual({ mode: "dark", accent: "#ABCDEF" });
  expect(look({ mode: "light", accent }, JSON.stringify({ mode: "dark" }), true)).toEqual({
    mode: "light",
    accent: "#123456",
  });
});
