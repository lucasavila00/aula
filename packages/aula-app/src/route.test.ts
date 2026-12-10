import { expect, test } from "vitest";

import { siteRoot, siteRouter, videoOf } from "./route.ts";

const root = new URL("https://host.example/site/");
const at = (path: string): URL => new URL(path, "https://host.example");

test("the video of a URL is the one folder below the site root", () => {
  expect(videoOf(root, at("/site/"))).toBeNull();
  expect(videoOf(root, at("/site/index.html"))).toBeNull();
  expect(videoOf(root, at("/site/start-here/"))).toBe("start-here");
  expect(videoOf(root, at("/site/start-here/index.html"))).toBe("start-here");
  expect(videoOf(root, at("/site/start-here"))).toBe("start-here");
  expect(videoOf(root, at("/site/caf%C3%A9/"))).toBe("café");
  expect(videoOf(root, at("/site/a/b/"))).toBeNull();
  expect(videoOf(root, at("/other/start-here/"))).toBeNull();
  // A wrong escape names no video, and does not throw.
  expect(videoOf(root, at("/site/%E0%A4/"))).toBe("�");
});

test("the site root is the base of the page: a video page has its base at the root", () => {
  expect(siteRoot({ baseURI: "https://host.example/site/" }).href).toBe("https://host.example/site/");
  expect(siteRoot({ baseURI: "https://host.example/site/index.html" }).href).toBe("https://host.example/site/");
});

test("the router puts each new video URL in the history one time, and tells of back and forward", () => {
  const pushed: string[] = [];
  const listeners: (() => void)[] = [];
  const location = { href: "https://host.example/site/" };
  const router = siteRouter(
    {
      location,
      history: {
        pushState: (_data, _unused, url) => {
          pushed.push(url);
          location.href = url;
        },
      },
      addEventListener: (_type, listener) => listeners.push(listener),
    },
    root,
  );
  expect(router.current()).toBeNull();
  router.push("start-here");
  router.push("start-here");
  router.push("next steps");
  expect(pushed).toEqual(["https://host.example/site/start-here/", "https://host.example/site/next%20steps/"]);
  expect(router.current()).toBe("next steps");
  let changes = 0;
  router.changed(() => changes++);
  location.href = "https://host.example/site/";
  for (const listener of listeners) listener();
  expect(changes).toBe(1);
  expect(router.current()).toBeNull();
});

test("the place of the URL is its fragment; the router tells of each change of the fragment", () => {
  const listeners: { type: string; listener: () => void }[] = [];
  const location = { href: "https://host.example/site/start-here/#c2p3" };
  const router = siteRouter(
    {
      location,
      history: { pushState: () => undefined },
      addEventListener: (type, listener) => listeners.push({ type, listener }),
    },
    root,
  );
  expect(router.mark()).toEqual({ chapter: 2, paragraph: 3 });
  let marks = 0;
  router.marked(() => marks++);
  location.href = "https://host.example/site/start-here/#c4";
  for (const { type, listener } of listeners) if (type === "hashchange") listener();
  expect(marks).toBe(1);
  expect(router.mark()).toEqual({ chapter: 4, paragraph: null });
  // A fragment that names no place, and none.
  location.href = "https://host.example/site/start-here/#intro";
  expect(router.mark()).toBeNull();
  location.href = "https://host.example/site/start-here/";
  expect(router.mark()).toBeNull();
});
