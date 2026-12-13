// The notice of a non-commercial voice (#1438): a video whose voice is a Phonon 40M voice
// (CC BY-NC 4.0) shows `VOICE_NOTICE`, after its own notice; no theme part removes it. English
// voices add nothing.
import { expect, test } from "vitest";

import { AulaSeries, AulaVideo, m, say, seriesVideos, VOICE_NOTICE, withVoiceNotice } from "./index.ts";

const video = (theme: m.ThemePart, id = "v") => AulaVideo({ id, title: say`V`, music: false, chapters: [], theme });

test("a video with a Phonon 40M voice shows the voice notice", () => {
  expect(video({ narration: { narrator: "phonon/debora" } }).theme.picture.notice).toBe(VOICE_NOTICE);
});

test("the voice notice comes after the notice of the video, and false does not remove it", () => {
  const own = video({ picture: { notice: "Draft" }, narration: { narrator: "phonon/debora" } });
  expect(own.theme.picture.notice).toBe(`Draft · ${VOICE_NOTICE}`);
  const off = video({ picture: { notice: false }, narration: { narrator: "phonon/debora" } });
  expect(off.theme.picture.notice).toBe(VOICE_NOTICE);
});

test("a series gives the notice to each video whose voice is non-commercial", () => {
  const series = AulaSeries({
    id: "s",
    title: "S",
    theme: { narration: { narrator: "phonon/davi" } },
    videos: [video({}, "a"), video({ narration: { narrator: "aula/aula" } }, "b")],
  });
  const [a, b] = seriesVideos(series).videos.map((entry) => entry.video.theme.picture.notice);
  expect(a).toBe(VOICE_NOTICE);
  expect(b).toBe(false);
});

test("an English voice adds no notice, and the notice is added one time", () => {
  expect(video({ narration: { narrator: "phonon/zoey" } }).theme.picture.notice).toBe(false);
  expect(video({}).theme.picture.notice).toBe(false);
  const once = video({ narration: { narrator: "phonon/debora" } }).theme;
  expect(withVoiceNotice(once, "phonon/debora").picture.notice).toBe(VOICE_NOTICE);
  // The voice of a run: an export with --voice of a Phonon 40M voice.
  expect(withVoiceNotice(video({}).theme, "phonon/davi").picture.notice).toBe(VOICE_NOTICE);
});
