import { AulaSeries } from "@beff/aula";
import fromRequestToVideo from "./01-from-request-to-video/index.ts";
import fromChapterModuleToVideo from "./02-from-chapter-module-to-video/index.ts";
import insideTheRustEngine from "./03-inside-the-rust-engine/index.ts";

// The real videos of the public website, in this order.
export default AulaSeries({
  id: "aula-videos",
  title: "Aula videos",
  description: "How aula makes a narrated video from a request: the pipeline, the chapter module and the Rust engine.",
  warningsAreErrors: true,
  videos: [fromRequestToVideo, fromChapterModuleToVideo, insideTheRustEngine],
});
