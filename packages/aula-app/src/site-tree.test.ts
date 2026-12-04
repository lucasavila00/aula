import { expect, test } from "vitest";

import type { Video } from "@beff/aula-project";

import { siteTree } from "./site-tree.ts";

/** The files that a site serves, by URL, and the URLs asked. */
function site(videos?: Video[]): { download: (url: string) => Promise<Uint8Array>; asked: string[] } {
  const text = new TextEncoder();
  const served: Record<string, string> = {
    "tree.json": JSON.stringify({
      name: "videos",
      files: ["01-a/index.ts", "02-s/03-b/index.ts", "02-s/03-b/my file.md"],
      ...(videos === undefined ? {} : { videos }),
    }),
    "tree/01-a/index.ts": "export default 1;\n",
    "tree/02-s/03-b/index.ts": "export default 2;\n",
    "tree/02-s/03-b/my%20file.md": "# Notes\n",
  };
  const asked: string[] = [];
  return {
    asked,
    download: (url) => {
      asked.push(url);
      const body = served[url];
      return body === undefined ? Promise.reject(new Error(`404 ${url}`)) : Promise.resolve(text.encode(body));
    },
  };
}

test("the site's tree: its name, its folders and its files come from tree.json", async () => {
  const { download, asked } = site();
  const tree = siteTree(download);
  expect(await tree.name()).toBe("videos");
  expect(await tree.list("")).toEqual(["01-a", "02-s"]);
  expect(await tree.list("02-s")).toEqual(["03-b"]);
  expect(await tree.list("02-s/03-b")).toEqual([]);
  expect(await tree.read("01-a/index.ts")).toBe("export default 1;\n");
  expect(await tree.read("02-s/03-b/my file.md")).toBe("# Notes\n");
  expect(asked).toEqual(["tree.json", "tree/01-a/index.ts", "tree/02-s/03-b/my%20file.md"]);
});

test("repeated and concurrent reads of the same file download it once", async () => {
  const { download, asked } = site();
  const tree = siteTree(download);
  const [textA, textB, raw] = await Promise.all([
    tree.read("01-a/index.ts"),
    tree.read("01-a/index.ts"),
    tree.bytes("01-a/index.ts"),
  ]);
  expect(textA).toBe("export default 1;\n");
  expect(textB).toBe("export default 1;\n");
  expect(raw).toEqual(new TextEncoder().encode("export default 1;\n"));
  expect(await tree.read("01-a/index.ts")).toBe("export default 1;\n");
  expect(asked).toEqual(["tree.json", "tree/01-a/index.ts"]);
});

test("the bytes of a listed file are what the site serves, and an unlisted file has none", async () => {
  const { download, asked } = site();
  const tree = siteTree(download);
  expect(await tree.bytes("01-a/index.ts")).toEqual(new TextEncoder().encode("export default 1;\n"));
  expect(await tree.bytes("01-a/clip.mp4")).toBeNull();
  expect(asked).toEqual(["tree.json", "tree/01-a/index.ts"]);
});

test("a path that tree.json does not list has no file, and no request", async () => {
  const { download, asked } = site();
  const tree = siteTree(download);
  expect(await tree.read("index.ts")).toBeNull();
  expect(await tree.read("01-a/other.ts")).toBeNull();
  expect(asked).toEqual(["tree.json"]);
});

test("videos() returns the precomputed list from tree.json with no tree/* requests, or null when absent", async () => {
  const precomputed: Video[] = [
    { name: "a", title: "A" },
    { name: "b", title: "B", section: "S" },
  ];
  const withVideos = site(precomputed);
  const treeWith = siteTree(withVideos.download);
  expect(await treeWith.videos?.()).toEqual(precomputed);
  expect(withVideos.asked).toEqual(["tree.json"]);

  const withoutVideos = site();
  const treeWithout = siteTree(withoutVideos.download);
  expect(await treeWithout.videos?.()).toBeNull();
  expect(withoutVideos.asked).toEqual(["tree.json"]);
});
