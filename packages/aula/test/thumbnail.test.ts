// The thumbnail of a video (#1642): one mobject from the theme of the video, drawn as one frame on
// the background of the theme.
import { expect, test } from "vitest";

import { AulaError, diagnosticOf, runUserCode, stackFrames } from "aula-engine";
import { AulaVideo, m, renderThumbnail, say } from "../src/index.ts";
import { resolvedVideo } from "./test-inputs.ts";

const host = { frames: stackFrames, name: (file: string) => file, exists: () => true };

/** A video with the thumbnail `thumbnail`. */
const withThumbnail = (thumbnail: AulaVideo["thumbnail"]): AulaVideo =>
  AulaVideo({ id: "v", title: say`V`, music: false, chapters: [], thumbnail });

test("a thumbnail is the scene of one frame: its mobject, made from the theme of the video", () => {
  const seen: string[] = [];
  const video = withThumbnail((theme) => {
    seen.push(theme.picture.accent);
    return m.Circle({ color: theme.picture.accent });
  });
  const drawn = renderThumbnail(resolvedVideo(video), { host });
  expect(drawn.ok).toBe(true);
  expect(drawn.value?.frames).toBeGreaterThanOrEqual(1);
  expect(drawn.value?.scene.length).toBeGreaterThan(0);
  expect(seen).toEqual([resolvedVideo(video).theme.picture.accent]);
});

test("a thumbnail that gives no mobject is thumbnail-invalid; an error of its code has the prefix of the thumbnail", () => {
  // @ts-expect-error A thumbnail gives a mobject.
  const invalid = renderThumbnail(resolvedVideo(withThumbnail(() => "a circle")), { host });
  expect(invalid.ok).toBe(false);
  expect(invalid.diagnostics.map((d) => [d.code, d.message])).toEqual([
    ["thumbnail-invalid", "video v, thumbnail: the thumbnail function does not give a mobject"],
  ]);
  const thrown = renderThumbnail(
    resolvedVideo(
      withThumbnail(() => {
        throw new Error("no shape");
      }),
    ),
    { host },
  );
  expect(thrown.diagnostics.map((d) => d.message)).toEqual(["video v, thumbnail: no shape"]);
});

test("a video with no thumbnail function is thumbnail-missing at the AulaVideo call", () => {
  const run = runUserCode(() =>
    // @ts-expect-error The thumbnail is required.
    AulaVideo({ id: "v", title: say`V`, music: false, chapters: [] }),
  );
  const thrown = run._tag === "Left" ? run.left : undefined;
  expect(thrown).toBeInstanceOf(AulaError);
  const diagnostic = diagnosticOf(thrown, "", host);
  expect(diagnostic.code).toBe("thumbnail-missing");
  expect(diagnostic.hint).toContain("thumbnail: (theme) => m.Circle({ color: theme.picture.accent })");
});
