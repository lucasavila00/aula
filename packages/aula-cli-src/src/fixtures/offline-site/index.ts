// A project with a music bed: the site of the web tests' offline.spec.ts (`aula site
// --copy-assets`), which plays it with the hosts of aula blocked (#958).
import { defineProject } from "@beff/aula";
import aDotAppears from "./a-dot-appears.ts";

export default defineProject({
  id: "offline-site",
  music: { seed: "offline" },
  title: "Offline",
  chapters: [aDotAppears],
});
