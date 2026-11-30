import { defineProject } from "@beff/lonim";
import chapter from "../errors/say-first.ts";

export default defineProject({
  title: "Broken",
  article: "",
  // @ts-expect-error -- the runtime check of a value that defineChapter did not make
  chapters: [chapter, "02-intro/chapter.ts"],
});
