import { defineSeries } from "@beff/aula";
import fromRequestToVideo from "./01-from-request-to-video/index.ts";
import fromChapterModuleToVideo from "./02-from-chapter-module-to-video/index.ts";
import insideTheRustEngine from "./03-inside-the-rust-engine/index.ts";

// The real videos of the public website, in this order.
export default defineSeries({
  id: "aula-videos",
  title: "Aula videos",
  sections: [fromRequestToVideo, fromChapterModuleToVideo, insideTheRustEngine],
});
