import { describe, expect, test } from "vitest";

import { httpFiles } from "./files.ts";

/** A `aula web` server in memory: its files and folders. */
const server = (files: Record<string, string>, folders: Record<string, string[]>) => {
  const asked: string[] = [];
  const fetch = (url: string): Promise<Response> => {
    asked.push(url);
    const path = decodeURIComponent(url);
    if (path === "/name") return Promise.resolve(new Response("videos"));
    if (path.startsWith("/files/") && path.slice(7) in files)
      return Promise.resolve(new Response(files[path.slice(7)]));
    if (path.startsWith("/folders/") && path.slice(9) in folders) {
      return Promise.resolve(Response.json(folders[path.slice(9)]));
    }
    return Promise.resolve(new Response("Not found", { status: 404 }));
  };
  return { asked, fetch };
};

describe("the Node build's files", () => {
  test("reads files and lists folders over the server's routes", async () => {
    const { asked, fetch } = server({ "a b/c.ts": "x" }, { packages: ["kit"] });
    const sent: (() => void)[] = [];
    const files = httpFiles(fetch, (url, message) => {
      expect(url).toBe("/changes");
      sent.push(message);
    }).files();
    expect(await files?.read("a b/c.ts")).toBe("x");
    expect(await files?.read("missing.ts")).toBeNull();
    expect(await files?.bytes("a b/c.ts")).toEqual(new TextEncoder().encode("x"));
    expect(await files?.bytes("missing.mp4")).toBeNull();
    expect(await files?.list("packages")).toEqual(["kit"]);
    expect(await files?.list("nothing")).toEqual([]);
    expect(await files?.name()).toBe("videos");
    expect(asked[0]).toBe("/files/a%20b/c.ts");
    let changes = 0;
    files?.watch(() => {
      changes++;
    });
    for (const send of sent) {
      send();
      send();
    }
    expect(changes).toBe(2);
  });
});
