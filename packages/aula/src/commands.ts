// `@beff/aula/commands`: what a command of aula calls to load, check and draw a video. Only the code of aula imports it:
// npm does not have this entry, and the `aula` program does not give it to a video.
//
// readChapter, checkChapter and renderChapter run a chapter. renderScene runs a Manim construct, with no narration. They
// and `m.*` work inside an aula run: `await using run = await videoRun(capabilities)`.
export { videoRun } from "./run-engine.ts";
export { resolveChapters, resolveVideo } from "./video.ts";
export { isAulaChapter, noticeText } from "./engine.ts";
export { isAulaDrawing } from "./drawing.ts";
export { wrongDefaultExport } from "./default-export.ts";
export {
  checkChapter,
  checkFonts,
  checkLexicon,
  exampleCards,
  readChapter,
  renderChapter,
  renderDrawing,
  renderScene,
  traceScene,
  withProjectFonts,
} from "./chapter-run.ts";
export { playlistFindings, projectFindings, rulesOf } from "./rules.ts";
export { isTheme, themePartProblems } from "./theme.ts";
