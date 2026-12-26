// The numbers of the scene format that the tests read (#1650, #1864), from the engine's generated
// constants: the tracks of a `RAW` segment, the flags of a layer and the kinds of its segments.
// `kindsOf` gives the kinds in the scene of one move.
import * as engineConstants from "aula-engine";
import { estimateNarration, type Host, narrationScript, readScene } from "aula-engine";
import { pageEngine } from "aula-engine/test";

import {
  AulaChapter,
  AulaThumbnail,
  AulaVideo,
  m,
  paragraph,
  readChapter,
  renderChapter,
  say,
  show,
} from "../src/index.ts";
import { lazy, resolvedVideo } from "./test-inputs.ts";

export const { SLOT, LAYER, KIND } = engineConstants;

/** The kinds of the segments in the scene of a chapter with no card and the one move `move`, each kind one
 * time. A shape with stored frames has the kind `RAW`. */
export async function kindsOf(move: (s: m.Scene) => void, host?: Host | null | undefined): Promise<string[]> {
  const chapter = AulaChapter({
    id: "move",
    heading: say`Move`,
    metaphor: "a move",
    camera: "off",
    timeline: () => [
      paragraph({}, {}),
      say`A shape moves on the screen, and then it stays there.`,
      show`it moves``50%`(move),
    ],
  });
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "move",
      music: false,
      title: say`Move`,
      theme: { picture: { card: () => undefined } },
      chapters: [lazy(chapter)],
    }),
  );
  const read = readChapter(project, 1, {});
  if (read.value == null) throw new Error("the chapter did not read");
  const engine = await pageEngine();
  const narration = estimateNarration(engine, narrationScript(engine, project, [read.value])[1] ?? [], "en");
  const drawn = renderChapter(project, 1, { narration, ...(host == null ? {} : { host }) });
  if (drawn.value == null) throw new Error(drawn.diagnostics.map((d) => d.message).join("\n"));
  const kinds = readScene(engine, drawn.value.scene).layers.flatMap((l) => l.segments.map((s) => s.kind));
  return Object.entries(KIND).flatMap(([name, kind]) => (kinds.includes(kind) ? [name] : []));
}
