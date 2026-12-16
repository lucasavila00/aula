// A project with a music bed: the site of the web tests' offline.spec.ts (`aula site
// --copy-assets`), which plays it with the hosts of aula blocked (#958).
import { AulaVideo, m, say } from "@beff/aula";
import aDotAppears from "./a-dot-appears.ts";

export default AulaVideo({
  thumbnail: () => m.Circle(),
  id: "offline-site",
  music: { seed: "offline" },
  title: say`Offline`,
  chapters: [aDotAppears],
});
