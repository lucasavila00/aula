import { AulaSeries } from "@beff/aula";
import { method } from "@beff/aula-method";
import fromRequestToVideo from "./01-from-request-to-video/index.ts";
import fromChapterModuleToVideo from "./02-from-chapter-module-to-video/index.ts";
import insideTheRustEngine from "./03-inside-the-rust-engine/index.ts";

// The real videos of the public website, in this order.
export default AulaSeries({
  id: "aula-videos",
  title: "Aula videos",
  base: method(),
  warningsAreErrors: true,
  videos: [fromRequestToVideo, fromChapterModuleToVideo, insideTheRustEngine],
});
