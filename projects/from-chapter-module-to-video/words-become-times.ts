import { defineChapter, say, show } from "@beff/aula";

import { kit } from "example-kit";

const SCRIPT = "packages/aula-narration/src/script.ts";
const KOKORO = "packages/aula-narration/src/kokoro.ts";
const PHONEMIZE = "packages/aula-narration/src/phonemize.ts";
const ALIGN = "packages/aula-narration/src/align.ts";
const CLI_KOKORO = "packages/aula-cli/src/kokoro.ts";
const NARRATE = "packages/aula-cli/src/narrate.ts";
const TEXTS = "packages/aula-cli/src/texts.ts";
const DEVELOPMENT = "docs/agents/development.md";

export default defineChapter({
  heading: "Words become times",
  metaphor:
    "the time line: a horizontal line where each cue is a green segment of audio with gaps of silence, and each word gets a white tick where it starts.",
  rows: () => [
    kit.paragraph({
      sources: [TEXTS, SCRIPT, DEVELOPMENT],
      mechanism: "the narration script is a list of cues, each with silence before and after it.",
      labels: ["title", "heading", "paragraph"],
    }),
    say(
      "From the text, the engine makes the narration script: the title, then each heading and each paragraph, one cue each.",
    ),
    show(
      "the teal paragraph blocks lay themselves end to end along a horizontal time line: a short title cue, a heading cue, then paragraph cues",
    ),
    say("Each cue gets a lead-in before it and a pause after it."),
    show("small gaps open before and after each cue, pushing the cues apart along the line"),

    kit.paragraph({
      sources: [NARRATE, SCRIPT, DEVELOPMENT],
      mechanism: "the CLI passes only the model call into a narration pipeline that the web app shares.",
      labels: ["narrateCues", "speak", "web app"],
    }),
    say("The package aula narration speaks the cues."),
    show("a code panel slides in above the time line: the narrateCues call of the CLI, three lines"),
    say(
      "The command line tool passes in only the call to the model. The web app uses the same pipeline with its own model call.",
    ),
    show(
      "the speak line of the code panel is boxed in amber, and a second amber box labelled web app slides in beside it",
    ),

    kit.paragraph({
      sources: [PHONEMIZE, KOKORO],
      mechanism: "each cue becomes phonemes, cut into batches that fit the model.",
      labels: ["eSpeak NG", "phonemes", "510"],
    }),
    say("Each cue is spoken alone. eSpeak turns its words into British English phonemes."),
    show(
      "the code panel leaves; one paragraph cue lifts off the time line, and its words break into a strip of small phoneme squares",
    ),
    say(
      "A long strip is cut into batches of at most five hundred and ten phonemes, at a sentence, a clause or a word.",
    ),
    show(
      "a cut line splits the strip at a gap between words into two batches of about equal length, both below a cap line marked 510",
    ),

    kit.paragraph({
      sources: [KOKORO, CLI_KOKORO],
      mechanism: "one model call per batch gives the audio and the length of each phoneme, on MLX or on the CPU.",
      labels: ["Kokoro", "MLX", "ONNX Runtime"],
    }),
    say("Each batch is one call to the Kokoro model. It gives back the audio, and how long it speaks each phoneme."),
    show(
      "each batch passes through a grey model box and comes out as a waveform, each phoneme square stretched to its own width",
    ),
    say(
      "In the command line tool, on Apple Silicon, the call runs on the GPU with MLX. Elsewhere, ONNX Runtime runs it on the CPU.",
    ),
    show("the model box splits into two lanes, MLX on top and ONNX Runtime below, that both end in the same waveform"),

    kit.paragraph({
      sources: [ALIGN, DEVELOPMENT],
      mechanism:
        "the spaces in the phoneme stream mark the words, so the phoneme lengths give each word its start and end.",
      labels: ["word times"],
    }),
    say(
      "Spaces in the phonemes mark the spoken words. So each word gets a start and an end, with no second speech model.",
    ),
    show(
      "white ticks drop from the gaps between phoneme groups onto the time line, one tick at the start of each word",
    ),

    kit.paragraph({
      sources: [TEXTS, "packages/aula-cli/src/commands.ts"],
      mechanism: "the narration is stored under a hash of its spoken text, so a changed word makes a new narration.",
      labels: ["cache", "hash"],
    }),
    say(
      "aula narrate writes the audio and the word times to its cache, in a folder named by a hash of the spoken text.",
    ),
    show("the time line with its ticks folds into a grey folder block with a short hash on it"),
    say("Change one word, and the hash changes. The old narration is never used for the new text."),
    show(
      "one word tick turns teal, the hash on the folder changes, and a new empty folder block appears beside the old one",
    ),
  ],
});
