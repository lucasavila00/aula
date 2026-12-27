import { AulaVideo, say } from "@beff/aula";

export default AulaVideo({
  id: "a-long-music-video",
  linkId: "h0AgUXms4Ty_BY-fLqcpbw",
  music: { seed: "warm-field" },
  title: say`A Long Music Video`,
  storyboard: `A test fixture: a long narrated video with a music bed, made for the web tests and the audio tests.`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [
    () => import("./a-seed-is-planted.ts"),
    () => import("./rain-feeds-the-plants.ts"),
    () => import("./a-river-onward.ts"),
    () => import("./a-garden-through-the-season.ts"),
    () => import("./the-harvest-gathered.ts"),
  ],
});
