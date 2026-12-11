import { Window } from "happy-dom";
import { expect, test } from "vitest";

import { markdownHref, markdownLink, nextOf, titleOf, viewHref, viewsOf, viewSwitch, VIEWS } from "./views.ts";

test("the URL of each view of a video, from the site root", () => {
  expect(viewHref("start-here", "video")).toBe("start-here/");
  expect(viewHref("start-here", "article")).toBe("start-here/article/");
  expect(viewHref("next steps", "video")).toBe("next%20steps/");
});

test("the views of a video: the player, and the article unless its theme turns it off; the slides field changes no view yet (#1265)", () => {
  const accent = { light: "#0B57D0", dark: "#8AB4F8" };
  expect(viewsOf({ accent, article: true, slides: true })).toEqual(["video", "article"]);
  expect(viewsOf({ accent, article: true, slides: false })).toEqual(["video", "article"]);
  expect(viewsOf({ accent, article: false, slides: true })).toEqual(["video"]);
});

/** The links of the switch `html`: the name of each, its URL and whether it is the open view. */
function links(html: string): { name: string; href: string | null; current: boolean }[] {
  const template = new Window().document.createElement("template");
  template.innerHTML = html;
  const nav = template.content.querySelector("nav");
  expect(nav?.getAttribute("aria-label")).toBe("Views");
  return [...(nav?.querySelectorAll("a") ?? [])].map((a) => ({
    name: a.textContent,
    href: a.getAttribute("href"),
    current: a.getAttribute("aria-current") === "page",
  }));
}

test("the switch: a link for each view, the open one marked, and the MD segment when the article is on; no switch for one view", () => {
  expect(links(viewSwitch("a&b", ["video", "article"], "video"))).toEqual([
    { name: "Video", href: "a%26b/", current: true },
    { name: "Article", href: "a%26b/article/", current: false },
    { name: "MD", href: "a%26b/index.md", current: false },
  ]);
  expect(links(viewSwitch("a", ["video", "article"], "article"))).toEqual([
    { name: "Video", href: "a/", current: false },
    { name: "Article", href: "a/article/", current: true },
    { name: "MD", href: "a/index.md", current: false },
  ]);
  expect(viewSwitch("a", ["video"], "video")).toBe("");
});

test("the MD segment: a plain link to index.md when the article is on, nothing when it is off; it is not a view", () => {
  expect(markdownHref("start-here")).toBe("start-here/index.md");
  expect(markdownLink("start-here", ["video", "article"])).toBe(
    '<a class="markdown" href="start-here/index.md">MD</a>',
  );
  expect(markdownLink("start-here", ["video"])).toBe("");
  expect(VIEWS.map((view) => view.name)).toEqual(["video", "article"]);
  expect(markdownLink("a&b", ["video", "article"])).not.toContain("aria-current");
});

test("the title block and the next video of a list: a number and a place only in a list of more than one", () => {
  const videos = [
    { id: "a", title: "A", sections: [], views: ["video" as const] },
    { id: "b", title: "B", sections: [{ id: "s", title: "S" }], views: ["video" as const] },
  ];
  expect(titleOf(videos, 1)).toEqual({ title: "2. B", meta: "S · Video 2 of 2" });
  expect(titleOf(videos.slice(0, 1), 0)).toEqual({ title: "A", meta: "" });
  expect(nextOf(videos, 0)).toEqual({ video: videos[1], label: "Next: 2. B" });
  expect(nextOf(videos, 1)).toBeNull();
});
