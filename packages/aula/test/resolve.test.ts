// A video is derived from the inputs of the run (#1461): each input,
// changed alone, changes the resolved video.
import { expect, test } from "vitest";

import { videoRun } from "../src/commands.ts";
import { lazyVideo } from "./test-inputs.ts";
import { pageEngine } from "aula-engine/test";

test("each input changes the resolved video", async () => {
  await using _run = await videoRun(await pageEngine());
  const base = lazyVideo({});
  const drawn = lazyVideo({ theme: { picture: { ink: "#123456", notice: "Draft" } } });
  expect(drawn.theme.picture).toMatchObject({ ink: "#123456", notice: "Draft" });
  expect(base.theme.picture.ink).not.toBe("#123456");
  expect(base.theme.picture.notice).toBe(false);
  expect(lazyVideo({ language: "pt-BR" }).language).toBe("pt-BR");
  expect(lazyVideo({ theme: { narration: { narrator: "acme/maeve" } } }).theme.narration.narrator).toBe("acme/maeve");
  expect(base.theme.narration.narrator).toBe("aula/george");
});
