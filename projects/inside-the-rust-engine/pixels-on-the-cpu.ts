import { defineChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

const RENDER = "crates/aula-render/src/lib.rs";
const PLAYER = "crates/aula-render/src/player.rs";
const SHEET = "crates/aula-render/src/sheet.rs";
const RENDER_WIT = "crates/aula-render/wit/render.wit";

export default defineChapter({
  heading: "Pixels on the CPU",
  metaphor:
    "the renderer as a press: Lottie layers go into the blue renderer box, and a grid of pixels comes out for the frame that you ask for.",
  rows: () => {
    return [
      paragraph`the renderer parses the Lottie file with velato, and vello_cpu draws a frame as pixels.`({
        sources: [PLAYER, RENDER_WIT],
      }),
      say`The renderer reads the Lottie file with a library called velato.`,
      show`a stack of grey layer bars slides into the blue renderer box at the left`,
      say`Ask for a frame number, and vello C P U draws that frame as a grid of pixels, on the processor.`,
      show`a frame number tag goes into the box, and a pixel grid builds at the right, row by row, into the teal box and its label`,

      paragraph`any frame can be drawn directly, without playing the frames before it.`({ sources: [PLAYER] }),
      say`It can draw any frame directly. It does not play the frames before it.`,
      show`the frame number tag jumps to a later number, and the pixel grid redraws at once into the later picture, with the box moved right`,

      paragraph`the CPU drawing is the reference: the same file gives the same pixels, and a test draws one frame twice.`({
        sources: [PLAYER, RENDER],
      }),
      say`Drawing on the processor is the reference. The same file gives the same pixels on every run.`,
      show`a second pixel grid draws below the first from the same tag`,
      say`A test draws one frame of an example video two times, and compares every pixel.`,
      show`the two grids slide together and overlap exactly; no pixel differs`,

      paragraph`the renderer also tiles review stills into contact sheets, each still with its name.`({
        sources: [SHEET, RENDER_WIT],
      }),
      say`For review, the renderer also tiles stills into a contact sheet, each with its name.`,
      show`the grids leave; six small stills fly into a three by two grid, with a short name under each`,
    ];
  },
});
