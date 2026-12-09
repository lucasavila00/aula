import { defineChapter, embed, paragraph, say } from "@beff/aula";

export default defineChapter({
  id: "embed-rows",
  heading: "Embed rows",
  metaphor: "clips between says",
  camera: "off",
  rows: () => [
    paragraph(),
    say`An MP4 video.`,
    embed`a test pattern with a tone, in MP4`("clips/demo.mp4"),
    say`A WebM video.`,
    embed`a test pattern with a tone, in WebM`("clips/demo.webm"),
    say`A WAV sound.`,
    embed`a green picture while a tone plays`("samples/tone.wav", { image: "samples/tone.png" }),
    say`An MP3 sound.`,
    embed`a green picture while a tone plays`("samples/tone.mp3", { image: "samples/tone.jpg" }),
    say`A sound alone.`,
    embed`a tone plays alone`("samples/tone.wav"),
    say`The end.`,
  ],
});
