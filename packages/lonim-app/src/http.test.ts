import { describe, expect, test } from "vitest";

import { http, type Fetch } from "./http.ts";

/** A fake server: each URL's answer, and the requests it got. */
function server(answers: Record<string, () => Response>): { fetch: Fetch; requests: string[] } {
  const requests: string[] = [];
  return {
    requests,
    fetch: (url, init) => {
      requests.push(`${init?.method ?? "GET"} ${url}`);
      const answer = answers[url];
      return Promise.resolve(answer ? answer() : new Response("Not found\n", { status: 404 }));
    },
  };
}

describe("the Node server's routes", () => {
  test("videos and progress are validated", async () => {
    const fake = server({
      "/videos": () => Response.json({ videos: [{ slug: "a", title: "A" }] }),
      "/progress/a": () => Response.json({ building: "yes", step: "" }),
    });
    const { files, build } = http(fake.fetch);
    expect(await files.videos()).toEqual([{ slug: "a", title: "A" }]);
    await expect(build.progress("a")).rejects.toThrow("building");
  });

  test("a chapter is its WAV bytes and its Lottie animation", async () => {
    const fake = server({
      "/files/a/watch/0002.wav": () => new Response(new Uint8Array([1, 2])),
      "/files/a/watch/0002.json": () => Response.json({ fr: 15, layers: [], op: 30 }),
    });
    const chapter = await http(fake.fetch).files.chapter("a", 2);
    expect(chapter.wav.byteLength).toBe(2);
    expect(chapter.animation).toEqual({ fr: 15, layers: [], op: 30 });
    await expect(http(fake.fetch).files.chapter("a", 3)).rejects.toThrow("chapter 3: HTTP 404 404");
  });

  test("watch and seek post; an error answer throws its text", async () => {
    const fake = server({
      "/watch/a": () => Response.json({}),
      "/watch/a/seek?t=2.5": () => new Response("seek needs ?t=<seconds>\n", { status: 500 }),
    });
    const { build } = http(fake.fetch);
    await build.watch("a");
    await expect(build.seek("a", 2.5)).rejects.toThrow("seek needs");
    expect(fake.requests).toEqual(["POST /watch/a", "POST /watch/a/seek?t=2.5"]);
  });
});
