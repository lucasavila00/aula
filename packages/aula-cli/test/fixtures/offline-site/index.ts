// A project with a music bed: the site of the web tests' offline.spec.ts (`aula build
// --copy-cdn`), which plays it with the hosts of aula blocked (#958).
import { AulaVideo, say } from "@beff/aula";

export default AulaVideo({
  thumbnail: () => import("./thumbnail.ts"),
  id: "offline-site",
  music: { seed: "offline" },
  title: say`Offline`,
  chapters: [() => import("./a-dot-appears.ts")],
});
