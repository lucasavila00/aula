// The narrator of the theme (#934, #1157): the voice of a run that gives none. One of the voices
// of aula, and the default voice of the language when no part gives it. A theme with another id is
// written with no run (at import); the recommendation is data of the video, and `aula check`
// reports it with `voice-unknown` at the title in aula.json.
import { expect, test } from "vitest";

import { m } from "../src/index.ts";
import { videoRun } from "../src/commands.ts";
import { lazyVideo, resolvedVideo } from "./test-inputs.ts";
import { pageEngine } from "aula-engine/test";

test("the default voice is the default voice of the language", async () => {
  await using _run = await videoRun(await pageEngine());
  expect((await resolvedVideo({ title: "No voice", chapters: [] })).theme.narration.narrator).toBe("aula/george");
  expect((await resolvedVideo({ title: "No voice", chapters: [], language: "pt-BR" })).theme.narration.narrator).toBe(
    "aula/dora-pt",
  );
  for (const voice of ["aula/george", "aula/dora-pt", "aula/jorge"]) {
    expect(
      (await resolvedVideo({ title: "Voice", chapters: [], theme: { narration: { narrator: voice } } })).theme.narration
        .narrator,
    ).toBe(voice);
  }
});

test("a theme part with any narrator is written with no run, as a module does at import", () => {
  const kit: m.ThemePart = { narration: { narrator: "acme/maeve" } };
  expect(m.mergeTheme(kit, { captions: { on: false } }).narration?.narrator).toBe("acme/maeve");
  expect(m.mergeTheme(kit, { narration: { narrator: "nope" } }).narration?.narrator).toBe("nope");
});

test("a voice that is not in the list stays the recommendation of the video, for aula check to report", async () => {
  await using _opened = await videoRun(await pageEngine());
  const resolved = lazyVideo({ theme: { narration: { narrator: "nope" } } });
  expect(resolved.theme.narration.narrator).toBe("nope");
});
