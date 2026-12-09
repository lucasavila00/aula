import { defineChapter, embed, paragraph, say } from "@beff/aula";

export default defineChapter({
  id: "an-old-clip-path",
  heading: "An old clip path",
  metaphor: "a key to an old lock.",
  camera: "off",
  rows: () => [paragraph(), say`A clip plays.`, embed`a tone`("samples/tone.wav")],
});
