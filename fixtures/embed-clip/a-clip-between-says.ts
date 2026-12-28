import { m, AulaChapter, embed, paragraph, say, show } from "@beff/aula";
import demoMp4 from "./clips/demo.mp4";
import demoWebm from "./clips/demo.webm";
import toneJpg from "./samples/tone.jpg";
import toneMp3 from "./samples/tone.mp3";
import tonePng from "./samples/tone.png";
import toneWav from "./samples/tone.wav";

export default AulaChapter({
  id: "a-clip-between-says",
  heading: say`A clip between says`,
  metaphor: "a square that waits while a clip plays.",
  ambientMotion: "breathe",
  timeline: () => {
    const square = m.Square({ sideLength: 1.5 }).setFill(m.YELLOW, { opacity: 0.5 });
    // A clip takes the place of the square, and goes below this logo.
    const logo = m.Rectangle({ width: 1.6, height: 0.6 }).setFill(m.PURE_RED, { opacity: 1 }).shift([-5, 2.6]);

    return [
      paragraph(),
      say`Here is a yellow square.`,
      show`a yellow square fades in at the centre``25%`((s) => {
        s.addFixedInFrameMobjects(logo);
        s.play(m.FadeIn(square));
      }),

      paragraph(),
      say`First comes a video in MP4.`,
      embed`a test pattern with a tone, in MP4`(demoMp4),
      say`Then the same video plays in WebM.`,
      embed`a test pattern with a tone, in WebM`(demoWebm),

      paragraph(),
      say`A WAV sound plays over a picture.`,
      embed`a green picture while a tone plays`(toneWav, { image: tonePng }),
      say`An MP3 sound plays over a JPEG picture.`,
      embed`a green picture while a tone plays`(toneMp3, { image: toneJpg }),
      say`The square stays while a sound plays alone.`,
      embed`the square stays while a tone plays`(toneWav),
      say`After the clip the square turns.`,
      show`the square turns a quarter turn``25%`((s) => {
        s.play(m.Rotate(square, Math.PI / 2));
      }),
    ];
  },
});
