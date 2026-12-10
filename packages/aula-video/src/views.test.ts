import { Window } from "happy-dom";
import { expect, test } from "vitest";

import { markHash, markOf, nextOf, titleOf, viewHref, viewsOf, viewSwitch } from "./views.ts";

test("the place of a fragment: a chapter, or a paragraph of a chapter; any other fragment names none", () => {
  expect(markOf("#c0")).toEqual({ chapter: 0, paragraph: null });
  expect(markOf("#c2")).toEqual({ chapter: 2, paragraph: null });
  expect(markOf("#c2p3")).toEqual({ chapter: 2, paragraph: 3 });
  expect(markOf("#c12p10")).toEqual({ chapter: 12, paragraph: 10 });
  for (const wrong of ["", "#", "#c", "#p3", "#c2p0", "#c02", "#c2p", "#c2p3x", "#C2", "#c-1", "#c1234567"])
    expect(markOf(wrong)).toBeNull();
  expect(markHash({ chapter: 2, paragraph: 3 })).toBe("#c2p3");
  expect(markHash({ chapter: 0, paragraph: null })).toBe("#c0");
  expect(markHash(null)).toBe("");
});

test("the URL of each view of a video, from the site root, with the fragment of its place", () => {
  expect(viewHref("start-here", "video", null)).toBe("start-here/");
  expect(viewHref("start-here", "article", null)).toBe("start-here/article/");
  expect(viewHref("start-here", "article", { chapter: 2, paragraph: 3 })).toBe("start-here/article/#c2p3");
  expect(viewHref("next steps", "video", { chapter: 1, paragraph: null })).toBe("next%20steps/#c1");
});

test("the views of a video: the player, and the article unless its theme turns it off", () => {
  const accent = { light: "#0B57D0", dark: "#8AB4F8" };
  expect(viewsOf({ accent, article: true })).toEqual(["video", "article"]);
  expect(viewsOf({ accent, article: false })).toEqual(["video"]);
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

test("the switch: a link for each view, the open one marked, each at the place; no switch for one view", () => {
  const mark = { chapter: 1, paragraph: 2 };
  expect(links(viewSwitch("a&b", ["video", "article"], "video", mark))).toEqual([
    { name: "Video", href: "a%26b/#c1p2", current: true },
    { name: "Article", href: "a%26b/article/#c1p2", current: false },
  ]);
  expect(links(viewSwitch("a", ["video", "article"], "article", null))).toEqual([
    { name: "Video", href: "a/", current: false },
    { name: "Article", href: "a/article/", current: true },
  ]);
  expect(viewSwitch("a", ["video"], "video", mark)).toBe("");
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
