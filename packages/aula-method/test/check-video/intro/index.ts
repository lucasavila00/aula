import { AulaVideo, say } from "@beff/aula";
import one from "./one.ts";
import two from "./two.ts";

// No base of its own: a check loaded from its series gets `base: method()` from the root;
// a check of this folder alone has no base.
export default AulaVideo({ id: "intro", music: false, title: say`Intro`, storyboard: "x", chapters: [one, two] });
