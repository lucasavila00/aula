import { AulaVideo, say } from "@beff/aula";
import one from "./one.ts";

// No base of its own: a check loaded from its series gets `base: method()` from the root;
// a check of this folder alone has no base.
export default AulaVideo({ id: "outro", music: false, title: say`Outro`, storyboard: "x", chapters: [one] });
