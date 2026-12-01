import { defineChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

const LOTTIE = "crates/aula-lottie/src/lottie.rs";
const LOTTIE_LIB = "crates/aula-lottie/src/lib.rs";
const TEXT = "crates/aula-core/src/text.rs";

export default defineChapter({
  heading: "Layers that change",
  metaphor:
    "the recording: a film strip of frames above, and under it one horizontal lane for each leaf node, with amber keyframe dots only where its look changes.",
  rows: () => {
    return [
      paragraph`the recorder is the frame sink: on every frame it reads each leaf and keeps its look only when it changes.`({
        sources: [LOTTIE, LOTTIE_LIB],
      }),
      say`The engine hands each frame to a recorder.`,
      show`a film strip of frames runs along the top; each frame shows the teal box and its label`,
      say`On every frame, the recorder reads each leaf, a node that has points, and keeps its look only when the look changes.`,
      show`under the strip, one lane for the box and one lane for each letter of the label; an amber dot appears in a lane only on the frames where that leaf changed`,

      paragraph`each stretch on screen becomes one Lottie layer, and a move or a scale becomes keyframes of its transform.`({
        sources: [LOTTIE],
      }),
      say`Each stretch of frames that a leaf is on screen becomes one shape layer of a Lottie file.`,
      show`each lane becomes a solid bar from the frame where the leaf appears to the frame where it leaves`,
      say`When a change only moves or scales the outline, the path stays fixed, and the layer gets position and scale keyframes.`,
      show`the box slides right in the strip; its lane keeps one path icon, and an amber position keyframe dot appears on each frame of the slide`,
      say`Any other change keyframes the path itself.`,
      show`the box bends into a new outline over several frames; in its lane, an amber path keyframe appears on each frame of the bend`,

      paragraph`text is already glyph outlines, so the Lottie file holds only paths and colours.`({
        sources: [LOTTIE, TEXT],
      }),
      say`Text is already letter outlines, so the file has no fonts and no text layers. It holds only paths and colours.`,
      show`one letter lane opens: inside it are only a path of the letter's outline and a fill colour`,
    ];
  },
});
