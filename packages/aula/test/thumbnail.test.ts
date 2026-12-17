// The thumbnail of a video (#1642): the default export of its own module, `AulaThumbnail((theme) =>
// mobject)`, drawn as one frame on the background of the theme of the video.
import { expect, test } from "vitest";

import { AulaError, diagnosticOf, getG2pMemoized, runUserCode, stackFrames } from "aula-engine";
import { AulaThumbnail, AulaVideo, m, renderThumbnail, say, videoRun } from "../src/index.ts";
import { resolvedVideo } from "./test-inputs.ts";
import { nodeEngine } from "../src/node.ts";

/** The engine of the tests. */
const engine = await getG2pMemoized(await nodeEngine());

const host = { frames: (made: Error) => stackFrames(engine, made), name: (file: string) => file, exists: () => true };

const video = await resolvedVideo(
  AulaVideo({
    id: "v",
    title: say`V`,
    music: false,
    chapters: [],
    thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
  }),
);

test("a thumbnail is the scene of one frame: its mobject, made from the theme of the video", async () => {
  await using run = await videoRun(await nodeEngine());
  const seen: string[] = [];
  const module = {
    default: AulaThumbnail((theme) => {
      seen.push(theme.picture.accent);
      return m.Circle({ color: theme.picture.accent });
    }),
  };
  const drawn = renderThumbnail(video, module, { host });
  expect(drawn.ok).toBe(true);
  expect(drawn.value?.frames).toBeGreaterThanOrEqual(1);
  expect(drawn.value?.scene.length).toBeGreaterThan(0);
  expect(seen).toEqual([video.theme.picture.accent]);
});

test("a module whose default is not an AulaThumbnail, or a thumbnail that gives no mobject, is thumbnail-invalid", async () => {
  await using run = await videoRun(await nodeEngine());
  const plain = renderThumbnail(video, { default: () => m.Circle() }, { host });
  // At the AulaVideo call: the file of this test.
  expect(plain.diagnostics.map((d) => [d.code, d.location?.file])).toEqual([
    ["thumbnail-invalid", expect.stringContaining("thumbnail.test.ts")],
  ]);
  // @ts-expect-error A thumbnail gives a mobject.
  const invalid = renderThumbnail(video, { default: AulaThumbnail(() => "a circle") }, { host });
  expect(invalid.ok).toBe(false);
  expect(invalid.diagnostics.map((d) => d.code)).toEqual(["thumbnail-invalid"]);
});

test("an error of the code of a thumbnail has the prefix of the thumbnail", async () => {
  await using run = await videoRun(await nodeEngine());
  const module = {
    default: AulaThumbnail(() => {
      throw new Error("no shape");
    }),
  };
  const thrown = renderThumbnail(video, module, { host });
  expect(thrown.diagnostics.map((d) => d.message)).toEqual(["video v, thumbnail: no shape"]);
});

test("a video with no thumbnail function is thumbnail-missing at the AulaVideo call, with the file to write", async () => {
  await using opened = await videoRun(await nodeEngine());
  const run = runUserCode(() =>
    // @ts-expect-error The thumbnail is required.
    AulaVideo({ id: "v", title: say`V`, music: false, chapters: [] }),
  );
  const thrown = run._tag === "Left" ? run.left : undefined;
  expect(thrown).toBeInstanceOf(AulaError);
  const diagnostic = diagnosticOf(engine, thrown, "", host);
  expect(diagnostic.code).toBe("thumbnail-missing");
  expect(diagnostic.hint).toContain('thumbnail: () => import("./thumbnail.ts")');
  expect(diagnostic.hint).toContain("export default AulaThumbnail((theme) =>");
});
