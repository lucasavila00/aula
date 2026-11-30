import { defineScene } from "@beff/lonim";

export default defineScene({ heading: "Say first", metaphor: "a sheet" }, (s) => {
  s.say("Words before the paragraph.");
});
