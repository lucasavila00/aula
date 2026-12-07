import { m, defineChapter, embed, paragraph, say, show } from "@beff/aula";

export default defineChapter({
  heading: "A clip between says",
  metaphor: "a square that waits while a clip plays.",
  camera: "breathe",
  rows: () => {
    const square = m.Square({ sideLength: 1.5 }).setFill(m.YELLOW, { opacity: 0.5 });

    return [
      paragraph(),
      say`Here is a yellow square.`,
      show`a yellow square fades in at the centre``25%`((s) => {
        s.play(m.FadeIn(square));
      }),

      paragraph(),
      say`First, a video in the MP4 format.`,
      embed`a test pattern with a tone, in MP4`("clips/demo.mp4"),
      say`Then the same video in the WebM format.`,
      embed`a test pattern with a tone, in WebM`("clips/demo.webm"),

      paragraph(),
      say`A sound in the WAV format plays over a picture.`,
      embed`a green picture while a tone plays`("samples/tone.wav", { image: "samples/tone.png" }),
      say`A sound in the MP3 format plays over a JPEG picture.`,
      embed`a green picture while a tone plays`("samples/tone.mp3", { image: "samples/tone.jpg" }),
      say`A sound with no picture keeps the square on the screen.`,
      embed`the square stays while a tone plays`("samples/tone.wav"),
      say`The square moves again after the clip.`,
      show`the square turns a quarter turn``25%`((s) => {
        s.play(m.Rotate(square, Math.PI / 2));
      }),
    ];
  },
});
