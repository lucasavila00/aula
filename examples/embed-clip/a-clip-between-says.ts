import { m, defineChapter, embed, paragraph, say, show } from "@beff/aula";

export default defineChapter({
  id: "a-clip-between-says",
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
      say`First comes a video in MP4.`,
      embed`a test pattern with a tone, in MP4`("clips/demo.mp4"),
      say`Then the same video plays in WebM.`,
      embed`a test pattern with a tone, in WebM`("clips/demo.webm"),

      paragraph(),
      say`A WAV sound plays over a picture.`,
      embed`a green picture while a tone plays`("samples/tone.wav", { image: "samples/tone.png" }),
      say`An MP3 sound plays over a JPEG picture.`,
      embed`a green picture while a tone plays`("samples/tone.mp3", { image: "samples/tone.jpg" }),
      say`The square stays while a sound plays alone.`,
      embed`the square stays while a tone plays`("samples/tone.wav"),
      say`After the clip the square turns.`,
      show`the square turns a quarter turn``25%`((s) => {
        s.play(m.Rotate(square, Math.PI / 2));
      }),
    ];
  },
});
