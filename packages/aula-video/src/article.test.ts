import { Window } from "happy-dom";
import { expect, test } from "vitest";

import type { ChapterText } from "@beff/aula-core/text";

import { articleHtml, sourceHtml } from "./article.ts";
import { applyLook, type Look, staticViewPage, type StaticView } from "./static-view.ts";
import type { Video } from "./video-types.ts";

// The article of a video (#1261) and the page of a static view (#1260), parsed as a browser parses
// them.

const at = { file: "a.ts", line: 1, col: 1 };

/** A paragraph with the `say` rows `says` and the notes `notes`. */
const paragraph = (says: string[], notes: Record<string, string[]> = {}): ChapterText["paragraphs"][number] => ({
  notes: Object.entries(notes).map(([key, values]) => ({ key, values })),
  says: says.map((text) => ({ place: at, text, spoken: text.toUpperCase(), plain: [], readers: [] })),
  moves: [],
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

/** The text of a source as a page shows it, and the URL of its link (null: no link). */
function source(text: string): { text: string; href: string | null } {
  const body = parse(`<p>${sourceHtml(text)}</p>`);
  return { text: body.textContent, href: body.querySelector("a")?.getAttribute("href") ?? null };
}

test("a source shows by its kind: a URL is a link, a path its file name only, other text as it is", () => {
  expect(source("https://example.org/a?b=1&c")).toEqual({
    text: "https://example.org/a?b=1&c",
    href: "https://example.org/a?b=1&c",
  });
  expect(source("http://example.org")).toEqual({ text: "http://example.org", href: "http://example.org" });
  expect(source("notes/a/b.pdf")).toEqual({ text: "b.pdf", href: null });
  expect(source("ftp://example.org/a")).toEqual({ text: "ftp://example.org/a", href: null });
  expect(source("javascript:alert(1)")).toEqual({ text: "javascript:alert(1)", href: null });
  expect(source("The Art of <Computer> Programming")).toEqual({
    text: "The Art of <Computer> Programming",
    href: null,
  });
});

test("the article: a heading for each chapter with its number and id, then a paragraph for each paragraph with its id, its written words and a link that plays it", () => {
  const html = articleHtml("start-here", [
    chapter("The <bundle>", [paragraph(["A dot", "appears & stays."]), paragraph(["Then it moves."])]),
    chapter("Empty", []),
  ]);
  const page = parse(html);
  expect([...page.querySelectorAll("h2")].map((h) => [h.id, h.textContent])).toEqual([
    ["c1", "1. The <bundle>"],
    ["c2", "2. Empty"],
  ]);
  const paragraphs = [...page.querySelectorAll("p[id]")];
  expect(paragraphs.map((p) => [p.id, p.textContent.trim()])).toEqual([
    ["c1p1", "A dot appears & stays."],
    ["c1p2", "Then it moves."],
  ]);
  const play = [...page.querySelectorAll("a")];
  expect(play.map((a) => [a.getAttribute("aria-label"), a.getAttribute("href")])).toEqual([
    ["Play this paragraph in the video", "start-here/#c1p1"],
    ["Play this paragraph in the video", "start-here/#c1p2"],
  ]);
  // The heading names its section; a chapter with no paragraph has its heading only.
  expect(page.querySelector("section:nth-of-type(2)")?.children.length).toBe(1);
});

test("the sources of a paragraph follow it, in order; a paragraph with none has no line; the mechanism is not on the page", () => {
  const page = parse(
    articleHtml("v", [
      chapter("One", [
        paragraph(["Rates rise."], {
          mechanism: ["the bank sells bonds"],
          sources: ["https://example.org/rates", "/home/maker/notes/rates.md", "A book"],
        }),
        paragraph(["No sources here."]),
      ]),
    ]),
  );
  const lines = [...page.querySelectorAll(".sources")];
  expect(lines.map((line) => line.textContent)).toEqual(["Sources: https://example.org/rates · rates.md · A book"]);
  expect(lines[0]?.previousElementSibling?.id).toBe("c1p1");
  expect(page.textContent).not.toContain("the bank sells bonds");
  expect(page.textContent).not.toContain("/home/maker");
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
  chapters: ["A dot appears", "A dot moves"],
  mode: "viewer",
  page: { accent: { light: "#0B57D0", dark: "#8AB4F8" }, article: true },
  styles: ["./assets/index.css"],
  base: "../../",
  content: `<article class="article"><h2 id="c1">1. A dot appears</h2></article>`,
  ...changes,
});

test("the page of a static view: the title block with the switch, the list of the chapters, the view and the next video", () => {
  const page = parse(staticViewPage(view({})));
  expect(page.querySelector("title")?.textContent).toBe("Start Here · Article");
  expect(page.querySelector("base")?.getAttribute("href")).toBe("../../");
  expect(page.querySelector('link[rel="stylesheet"]')?.getAttribute("href")).toBe("./assets/index.css");
  expect(page.querySelector("h1")?.textContent).toBe("1. Start Here");
  expect(page.querySelector(".video-meta")?.textContent).toBe("Series · Video 1 of 3");
  const links = [...page.querySelectorAll('nav[aria-label="Views"] a')];
  expect(links.map((a) => [a.textContent, a.getAttribute("href"), a.getAttribute("aria-current")])).toEqual([
    ["Video", "start-here/", null],
    ["Article", "start-here/article/", "page"],
  ]);
  // The switch is in the title block, under the title and the place.
  expect(page.querySelector(".title-block > nav")?.previousElementSibling?.className).toBe("video-meta");
  const rows = [...page.querySelectorAll('details ol[aria-label="Chapters"] a')];
  expect(rows.map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
    ["1.A dot appears", "start-here/article/#c1"],
    ["2.A dot moves", "start-here/article/#c2"],
  ]);
  expect(page.querySelector("details summary")?.textContent).toBe("Chapters");
  expect(page.querySelector('[role="main"] h2')?.id).toBe("c1");
  // The next video has no article: the link opens its player.
  expect(page.querySelector(".next-link a")?.getAttribute("href")).toBe("next-steps/");
  expect(page.querySelector(".next-link a")?.textContent).toBe("Next: 2. Next Steps");
});

test("the next video with an article opens its article; the last video has no next link", () => {
  const second = parse(staticViewPage(view({ videos: [START, LAST] })));
  expect(second.querySelector(".next-link a")?.getAttribute("href")).toBe("last/article/");
  expect(second.querySelector(".next-link a")?.textContent).toBe("Next: 2. Last <One>");
  expect(parse(staticViewPage(view({ index: 2 }))).querySelector(".next-link")).toBeNull();
});

test("a video alone in its list has no number and no place, and one view has no switch", () => {
  const alone = parse(staticViewPage(view({ videos: [{ ...START, sections: [], views: ["video"] }] })));
  expect(alone.querySelector("h1")?.textContent).toBe("Start Here");
  expect(alone.querySelector(".video-meta")).toBeNull();
  expect(alone.querySelector("nav")).toBeNull();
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
