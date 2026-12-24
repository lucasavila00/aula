// A project with a music bed: the site of the web tests' offline.spec.ts (`aula build
// --copy-cdn`), which plays it with the hosts of aula blocked (#958). Some of its words have a reading in words: the
// player takes them from the script of the bundle.
import { AulaVideo, pronounce, say } from "@beff/aula";

export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  id: "offline-site",
  music: { seed: "offline" },
  title: say`Offline, ${pronounce("read", { say: "red" })} aloud`,
  chapters: [() => import("./a-dot-appears.ts")],
});
