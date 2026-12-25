// The shared list of playlists (#2155): one row for each playlist, the cards of its videos, the still URL
// and the host's callbacks. The player passes its own still painter; the cloud web app passes the
// still URL when it has one.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { expect, test } from "vitest";

import { type PlaylistRow, Playlists, type PlaylistStrings } from "../src/playlist.tsx";

const STRINGS: PlaylistStrings = {
  previousVideos: (playlist) => `Previous videos of ${playlist}`,
  moreVideos: (playlist) => `Next videos of ${playlist}`,
  videosCount: (count) => `${String(count)} ${count === 1 ? "video" : "videos"}`,
  chaptersCount: (count) => `${String(count)} ${count === 1 ? "chapter" : "chapters"}`,
};

const PLAYLISTS: PlaylistRow[] = [
  {
    id: "basics",
    title: "Basics",
    href: "/basics/",
    videos: [
      { id: "first", title: "First", chapters: 3, href: "/first/", still: "https://example.test/first.png" },
      { id: "second", title: "Second", chapters: 1, href: "/second/" },
    ],
  },
];

test("the list draws the title of a playlist, its videos with the still URL, and calls the host on a plain click", () => {
  const box = document.createElement("div");
  document.body.append(box);
  const root = createRoot(box);
  const played: string[] = [];
  const opened: string[] = [];
  flushSync(() => {
    root.render(
      createElement(Playlists, {
        playlists: PLAYLISTS,
        strings: STRINGS,
        onPlay: (video) => played.push(video.id),
        onPlaylist: (playlist) => opened.push(playlist.id),
      }),
    );
  });
  expect(box.querySelector(".playlist-row h2")?.textContent).toBe("Basics");
  expect(box.querySelector(".playlist-row h3")).toBeNull();
  expect(box.querySelector(".playlist-link")?.getAttribute("href")).toBe("/basics/");
  expect(box.querySelectorAll(".card")).toHaveLength(2);
  expect(box.querySelector(".card .title")?.textContent).toBe("1. First");
  expect(box.querySelector(".card")?.textContent).toContain("3 chapters");
  expect(box.querySelector(".card img")?.getAttribute("src")).toBe("https://example.test/first.png");
  const card = box.querySelector<HTMLAnchorElement>('.card[data-id="first"]');
  if (card == null) throw new Error("the playlist has no card of first");
  const click = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });
  flushSync(() => {
    card.dispatchEvent(click);
  });
  expect(click.defaultPrevented).toBe(true);
  expect(played).toEqual(["first"]);
  const playlist = box.querySelector<HTMLAnchorElement>(".playlist-link");
  if (playlist == null) throw new Error("the playlist has no link");
  const playlistClick = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });
  flushSync(() => {
    playlist.dispatchEvent(playlistClick);
  });
  expect(playlistClick.defaultPrevented).toBe(true);
  expect(opened).toEqual(["basics"]);
  root.unmount();
  box.remove();
});

test("headingLevel 3 draws the playlist title as an h3", () => {
  const box = document.createElement("div");
  document.body.append(box);
  const root = createRoot(box);
  flushSync(() => {
    root.render(createElement(Playlists, { playlists: PLAYLISTS, strings: STRINGS, headingLevel: 3 }));
  });
  expect(box.querySelector(".playlist-row h2")).toBeNull();
  expect(box.querySelector(".playlist-row h3")?.textContent).toBe("Basics");
  root.unmount();
  box.remove();
});

test("a host paints its own thumbs and can hide the playlist headings", () => {
  const box = document.createElement("div");
  document.body.append(box);
  const root = createRoot(box);
  flushSync(() => {
    root.render(
      createElement(Playlists, {
        playlists: PLAYLISTS,
        strings: STRINGS,
        showPlaylistTitles: false,
        renderThumbnail: (video) => createElement("canvas", { "data-video": video.id }),
      }),
    );
  });
  expect(box.querySelector(".playlist-row h2")).toBeNull();
  expect(box.querySelector("canvas[data-video='first']")).not.toBeNull();
  expect(box.querySelector(".card img")).toBeNull();
  root.unmount();
  box.remove();
});
