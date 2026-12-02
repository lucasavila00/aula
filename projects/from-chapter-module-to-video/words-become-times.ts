import { m, defineChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { kit } from "example-kit";

const { AUDIO, CODE, GREY, HOST, INK, TEXT, arrow, box, code, label, tick, timeLine } = kit.aula;

const SCRIPT = "packages/aula-narration/src/script.ts";
const AULA_VOICE = "packages/aula-narration/src/aula-voice.ts";
const FRONT_END = "packages/aula-narration/src/phonemize.ts";
const ALIGN = "packages/aula-narration/src/align.ts";
const CLI_AULA_VOICE = "packages/aula-cli-src/src/aula-voice.ts";
const WORKER = "packages/aula-app/src/narrator/aula-voice-worker.ts";
const TEXT_TS = "packages/aula/src/text.ts";
const DEVELOPMENT = "docs/agents/development.md";

/** The time line: its height, and its ends. */
const LINE_Y = -3.0;
const LINE_X0 = -6.05;
const LINE_X1 = 6.15;
/** The cues of the narration script: a title, a heading and three paragraphs (schematic widths). */
const CUES = [0.7, 1.0, 1.6, 1.8, 5.0];
/** The silence that each cue gets before and after it. */
const GAP = 0.35;
/** The paragraph cue that is spoken in this chapter: the last one, the widest. */
const SPOKEN = 4;

/** The left end of each cue: end to end from `x0`, with `gap` between them. */
const cueStarts = (x0: number, gap: number): number[] => {
  const starts: number[] = [];
  let x = x0 + gap;
  for (const w of CUES) {
    starts.push(x);
    x += w + gap;
  }
  return starts;
};
const PACKED = cueStarts(-5.05, 0);
const SPREAD = cueStarts(LINE_X0, GAP);

/** A teal cue block on the time line, from `x0` to `x1`. */
function cueBlock(x0: number, x1: number): m.Mobject {
  const w = x1 - x0;
  const y = LINE_Y + 0.26;
  const frame = m
    .RoundedRectangle({ width: w, height: 0.44, cornerRadius: 0.06 })
    .setStroke(TEXT, { width: 2.5 })
    .setFill(TEXT, { opacity: 0.25 })
    .moveTo([(x0 + x1) / 2, y]);
  const words = m.Line([x0 + 0.12, y], [x0 + 0.12 + 0.6 * (w - 0.24), y]).setStroke(TEXT, { width: 3 });
  return m.VGroup(frame, words);
}

/** The phonemes of each word of the spoken cue. */
const WORDS = [4, 3, 5, 2, 4, 6];
/** The batches: the first three words, then the last three. */
const CUT = 3;
const SQ = 0.26;
const SQ_GAP = 0.05;
const WORD_GAP = 0.22;
const STRIP_X0 = -5.2;
const ROW1 = 1.4;
const ROW2 = 0.7;

/** The strip of phoneme squares from `x0` at height `y`: one group of squares for each word. */
function strip(words: readonly number[], x0: number, y: number): m.Mobject {
  const groups: m.Mobject[] = [];
  let x = x0;
  for (const n of words) {
    const squares: m.Mobject[] = [];
    for (let i = 0; i < n; i++) {
      squares.push(
        m
          .Square({ sideLength: SQ })
          .setStroke(TEXT, { width: 2 })
          .setFill(TEXT, { opacity: 0.3 })
          .moveTo([x + SQ / 2, y]),
      );
      x += SQ + SQ_GAP;
    }
    groups.push(m.VGroup(...squares));
    x += WORD_GAP - SQ_GAP;
  }
  return m.VGroup(...groups);
}

/** The width of a strip of these words. */
const stripWidth = (words: readonly number[]): number => {
  const n = words.reduce((a, b) => a + b, 0);
  return n * SQ + (n - words.length) * SQ_GAP + (words.length - 1) * WORD_GAP;
};

/** The cap of a batch, about five eighths of the strip (schematic). */
const CAP_X = STRIP_X0 + (stripWidth(WORDS) * 510) / 800;

/** How long the model speaks each phoneme, and how loud (schematic). */
const DURATIONS = [3, 5, 2, 4, 6, 3, 4, 2, 5, 3, 7, 4, 3, 6, 4, 2, 5, 3, 8, 3, 4, 2, 5, 6];
/** The loudness of the new narration after one word changed (schematic). */
const NEW_LOUDNESS = [7, 4, 9, 5, 6, 8, 3, 6, 5, 9, 4, 7, 6, 3, 9, 5, 7, 4, 6, 8, 3, 7, 5, 6];
const LOUDNESS = [5, 8, 4, 7, 9, 6, 5, 3, 8, 6, 9, 5, 4, 7, 8, 3, 6, 5, 9, 4, 6, 3, 7, 5];
/** The waveform: under the spoken cue's slot of the time line, at this height. */
const WAVE_Y = 1.05;
const WAVE_GAP = 0.1;

/** The waveform of the spoken cue: one green bar for each phoneme, as wide as the time it is
 * spoken, in groups for the words. Also the start of each word. */
function waveform(loudness: readonly number[] = LOUDNESS): { words: m.Mobject[]; starts: number[] } {
  const x0 = SPREAD[SPOKEN] ?? 0;
  const width = CUES[SPOKEN] ?? 0;
  const total = DURATIONS.reduce((a, b) => a + b, 0);
  const scale = (width - (WORDS.length - 1) * WAVE_GAP) / total;
  const words: m.Mobject[] = [];
  const starts: number[] = [];
  let x = x0;
  let k = 0;
  for (const n of WORDS) {
    starts.push(x);
    const bars: m.Mobject[] = [];
    for (let i = 0; i < n; i++, k++) {
      const w = (DURATIONS[k] ?? 1) * scale;
      bars.push(
        m
          .Rectangle({ width: w - 0.025, height: 0.09 * (loudness[k] ?? 5) })
          .setStroke(AUDIO, { width: 1.5 })
          .setFill(AUDIO, { opacity: 0.5 })
          .moveTo([x + w / 2, WAVE_Y]),
      );
      x += w;
    }
    words.push(m.VGroup(...bars));
    x += WAVE_GAP;
  }
  return { words, starts };
}

/** The model box: where the batches go in. */
const MODEL: m.Point = [-0.9, 1.05];

/** A lane of the model box: a grey box with its name inside. */
function lane(name: string, y: number): { frame: m.Mobject; name: m.Mobject } {
  const frame = m
    .RoundedRectangle({ width: 2.3, height: 0.6, cornerRadius: 0.1 })
    .setStroke(GREY, { width: 3 })
    .setFill(GREY, { opacity: 0.16 })
    .moveTo([MODEL[0], y]);
  return { frame, name: label(name, INK, 20).moveTo([MODEL[0], y]) };
}

/** A grey folder block of the browser's storage: a body and a tab. */
function folder(name: string, center: m.Point): { group: m.Mobject; frame: m.Mobject } {
  const b = box(name, GREY, { width: 5.6, height: 2.2, fill: 0.14, size: 20 });
  b.group.moveTo(center);
  const tab = m
    .RoundedRectangle({ width: 1.3, height: 0.3, cornerRadius: 0.06 })
    .setStroke(GREY, { width: 3 })
    .setFill(GREY, { opacity: 0.3 })
    .moveTo([b.frame.left() + 0.75, b.frame.top() + 0.13]);
  return { group: m.VGroup(tab, b.group), frame: b.frame };
}

/** The model call and the speak call of the CLI's narrator (packages/aula-narration/src/node.ts
 * and narrator.ts), shortened. */
const SPEAK_CALL = [
  "const model = await aulaVoiceModel(",
  "  weights,",
  ");",
  "return (text, speed) => speakAulaVoice({ model, phonemize }, text, speed);",
].join("\n");

// A hash as a short row of bars (no invented digits on screen): two texts, two patterns.
const hashBars = (heights: readonly number[]): m.Mobject =>
  m
    .VGroup(
      ...heights.map((h) =>
        m.Rectangle({ width: 0.1, height: h }).setStroke(INK, { width: 0 }).setFill(INK, { opacity: 1 }),
      ),
    )
    .arrange(m.RIGHT, { buff: 0.06 })
    .alignTo(m.Rectangle({ width: 0.1, height: 0.3 }), m.DOWN);

export default defineChapter({
  heading: "Words become times",
  metaphor:
    "the time line: a horizontal line where each cue is a green segment of audio with gaps of silence, and each word gets a white tick where it starts.",
  rows: () => {
    const line = timeLine(LINE_X0, LINE_X1, LINE_Y);
    const cues = CUES.map((w, i) => cueBlock(PACKED[i] ?? 0, (PACKED[i] ?? 0) + w));
    const names = ["title", "heading", "paragraph"].map((n, i) =>
      label(n, INK, 20).moveTo([(PACKED[i] ?? 0) + (CUES[i] ?? 0) / 2, LINE_Y - 0.32]),
    );
    const panel = code(SPEAK_CALL, 16);
    const inferLines = m.VGroup(...panel.codeLines.submobjects.slice(0, 3));
    const wave = waveform();
    const parts = [m.VGroup(...wave.words.slice(0, CUT)), m.VGroup(...wave.words.slice(CUT))];
    const ticks = wave.starts.map((x) => tick(x - WAVE_GAP / 2, LINE_Y, 0.4));
    const frontEnd = box("front end", GREY, { width: 1.6, height: 0.7, fill: 0.16, size: 20 });
    frontEnd.group.moveTo([5.0, ROW1]);
    const voice = box("model", GREY, { width: 1.6, height: 1.5, fill: 0.16 });
    voice.group.moveTo(MODEL);
    const top = lane("CLI", 1.75);
    const bottom = lane("browser", 0.35);
    const lanesEnd: m.Point = [(SPREAD[SPOKEN] ?? 0) - 0.05, WAVE_Y];
    const old = folder("browser", [-3.3, -0.7]);
    const fresh = folder("browser", [3.3, -0.7]);
    const hashName = label("hash", GREY, 18);
    const oldHash = hashBars([0.3, 0.12, 0.24, 0.18, 0.3, 0.1]);
    const newHash = hashBars([0.14, 0.3, 0.1, 0.26, 0.16, 0.28]);

    let highlight: m.Mobject;
    let webApp: m.Mobject;
    let phonemes: m.Mobject;
    let phonemesName: m.Mobject;
    let batches: m.Mobject[] = [];
    let cap: m.Mobject;
    let cut: m.Mobject;
    let arrows: m.Mobject[] = [];
    let lower: m.Mobject;
    let stored: m.Mobject;

    return [
      paragraph`the narration script is a list of cues, each with silence before and after it.`({
        sources: [TEXT_TS, SCRIPT, DEVELOPMENT],
      }),
      say`From the text, the engine makes the narration script: the title, then each heading and each paragraph, one cue each.`,
      show`the teal paragraph blocks lay themselves end to end along a horizontal time line: a short title cue, a heading cue, then paragraph cues``60%`(
        (s) => {
          const landed = cues.map((c) => c.copy());
          cues.forEach((c, i) => c.moveTo([-0.4 + (CUES[i] ?? 0) / 2 - 1.2, 2.0 - i * 0.62]));
          s.play(m.LaggedStart(...cues.map((c) => m.FadeIn(c, { shift: m.DOWN })), { lagRatio: 0.2 }));
          s.play(m.Create(line));
          s.play(m.LaggedStart(...cues.map((c, i) => m.Transform(c, landed[i] ?? c)), { lagRatio: 0.25 }));
          s.play(...names.map((n) => m.FadeIn(n)));
        },
      ),
      say`Each cue gets a lead-in before it and a pause after it.`,
      show`small gaps open before and after each cue, pushing the cues apart along the line``40%`((s) => {
        s.play(
          ...cues.map((c, i) => {
            const dx = (SPREAD[i] ?? 0) - (PACKED[i] ?? 0);
            const n = names[i];
            return n === undefined ? c.animate.shift([dx, 0]) : m.VGroup(c, n).animate.shift([dx, 0]);
          }),
        );
      }),

      paragraph`the CLI passes only the model call into a narration pipeline that the web app shares.`({
        sources: [CLI_AULA_VOICE, AULA_VOICE, WORKER, DEVELOPMENT],
      }),
      say`The package aula narration speaks each cue.`,
      show`a code panel slides in above the time line: the speak call of the CLI, with its model call``25%`((s) => {
        panel.moveTo([-6.3 + panel.width / 2, 0.6]);
        s.play(m.FadeIn(panel, { shift: m.DOWN }));
      }),
      say`The command line tool passes in only the call to the model. The web app uses the same pipeline with its own model call.`,
      show`the model call lines of the code panel are boxed in amber, and a blue box labelled web app slides in beside the panel, with its own amber model call, infer, inside``35%`(
        (s) => {
          highlight = m.SurroundingRectangle(inferLines, { buff: 0.1 }).setStroke(CODE, { width: 3 });
          const b = box("web app", HOST, { width: 2.2, height: highlight.height });
          b.group.moveTo([panel.right() + 0.2 + 1.1, 0]);
          b.group.shift([0, highlight.getCenter()[1] - b.frame.getCenter()[1]]);
          const own = m
            .RoundedRectangle({ width: 1.6, height: highlight.height - 0.3, cornerRadius: 0.06 })
            .setStroke(CODE, { width: 3 })
            .moveTo(b.frame.getCenter());
          webApp = m.VGroup(b.group, own, label("infer", CODE, 18).moveTo(own.getCenter()));
          s.play(m.Create(highlight));
          s.play(m.FadeIn(webApp, { shift: m.LEFT }));
        },
      ),

      paragraph`each cue becomes phonemes, cut into batches that fit the model.`({
        sources: [SCRIPT, FRONT_END, AULA_VOICE],
      }),
      say`Each cue is spoken alone. The narrator's text front end turns its words into phonemes.`,
      show`the code panel leaves; one paragraph cue lifts off the time line into a small grey front end box, and comes out as a strip of small phoneme squares``50%`(
        (s) => {
          const spoken = cues[SPOKEN] ?? line;
          s.play(m.FadeOut(panel), m.FadeOut(highlight), m.FadeOut(webApp), ...names.map((n) => m.FadeOut(n)));
          s.play(m.FadeIn(frontEnd.group));
          s.play(spoken.animate.stretchToFitWidth(frontEnd.frame.width - 0.3).moveTo(frontEnd.frame.getCenter()));
          phonemes = strip(WORDS, STRIP_X0, ROW1);
          phonemesName = label("phonemes", TEXT, 20).nextTo(phonemes, m.UP, { buff: 0.2 }).alignTo(phonemes, m.LEFT);
          s.play(m.ReplacementTransform(spoken, phonemes), m.FadeIn(phonemesName));
        },
      ),
      say`A long strip is cut into batches that fit the model, at a sentence, a clause or a word.`,
      show`a cut line splits the strip at a gap between words into two batches of about equal length, both below a cap line marked max``35%`(
        (s) => {
          cap = m.VGroup(
            m.Line([CAP_X, ROW1 + 0.5], [CAP_X, ROW2 - 0.45]).setStroke(INK, { width: 3 }),
            label("max", INK, 22).moveTo([CAP_X, ROW1 + 0.75]),
          );
          s.play(m.Create(cap), m.FadeOut(frontEnd.group));
          const first = m.VGroup(...phonemes.submobjects.slice(0, CUT));
          const second = m.VGroup(...phonemes.submobjects.slice(CUT));
          const x = (first.right() + second.left()) / 2;
          cut = m.Line([x, ROW1 + 0.35], [x, ROW1 - 0.35]).setStroke(INK, { width: 3 });
          s.play(m.Create(cut));
          s.play(second.animate.shift([STRIP_X0 - second.left(), ROW2 - ROW1]), m.FadeOut(cut));
          batches = [first, second];
        },
      ),

      paragraph`one model call per batch gives the audio and the length of each phoneme, the same in the CLI and in the browser.`(
        {
          sources: [AULA_VOICE, CLI_AULA_VOICE],
        },
      ),
      say`Each batch is one call to the model. It gives back the audio, and how long it speaks each phoneme.`,
      show`each batch passes through a grey model box and comes out as a waveform, each phoneme square stretched to its own width``60%`(
        (s) => {
          s.play(
            m.FadeOut(cap),
            m.FadeOut(phonemesName),
            ...batches.map((b) => b.animate.shift([-1.0, 0])),
            m.FadeIn(voice.group),
          );
          batches.forEach((b, i) => {
            const part = parts[i] ?? b;
            s.play(b.animate.moveTo(MODEL).scale(0.3));
            s.play(m.ReplacementTransform(b, part));
          });
        },
      ),
      say`The command line tool and the browser run the same model call, with ONNX Runtime on WebAssembly.`,
      show`the model box splits into two lanes, the CLI on top and the browser below, that both end in the same waveform``35%`(
        (s) => {
          lower = voice.frame.copy();
          s.add(lower);
          s.play(
            m.Transform(voice.frame, top.frame),
            m.Transform(lower, bottom.frame),
            voice.name.animate.nextTo(top.frame, m.UP, { buff: 0.12 }),
          );
          s.wait();
          s.play(m.FadeIn(top.name));
          s.wait();
          s.play(m.FadeIn(bottom.name));
          arrows = [top.frame, bottom.frame].map((f) => arrow([f.right(), f.getCenter()[1]], lanesEnd));
          s.play(...arrows.map((a) => m.GrowArrow(a)));
        },
      ),

      paragraph`the spaces in the phoneme stream mark the words, so the phoneme lengths give each word its start and end.`(
        { sources: [ALIGN, DEVELOPMENT] },
      ),
      say`Spaces in the phonemes mark the spoken words. So each word gets a start and an end, with no second speech model.`,
      show`white ticks drop from the gaps between phoneme groups onto the time line, one tick at the start of each word``40%`(
        (s) => {
          const lift = 1.15;
          ticks.forEach((t) => t.shift([0, lift]));
          s.play(
            m.FadeOut(voice.group),
            m.FadeOut(lower),
            m.FadeOut(top.name),
            m.FadeOut(bottom.name),
            ...arrows.map((a) => m.FadeOut(a)),
          );
          s.play(m.VGroup(...wave.words).animate.shift([0, LINE_Y + 0.45 - WAVE_Y]));
          s.play(...ticks.map((t) => m.FadeIn(t)));
          s.play(m.LaggedStart(...ticks.map((t) => t.animate.shift([0, -lift])), { lagRatio: 0.15 }));
        },
      ),

      paragraph`the browser keeps the speech of each cue under a hash of its text, so a changed word narrates only that cue again.`(
        {
          sources: ["packages/aula-narration/src/cues.ts", "packages/aula-app/src/build/store.ts"],
        },
      ),
      say`The web app keeps the audio and the word times of each paragraph in the browser, under a hash of its text.`,
      show`the audio and the ticks of the spoken paragraph fold into a grey browser folder block with a short hash on it; the other cues stay on the time line``35%`(
        (s) => {
          stored = m.VGroup(...wave.words, ...ticks);
          s.play(m.FadeIn(old.group));
          s.play(stored.animate.scale(4.9 / stored.width).moveTo(m.add(old.frame.getCenter(), [0, 0.2])));
          oldHash.moveTo(m.add(old.frame.getCenter(), [0.35, -0.7]));
          hashName.nextTo(oldHash, m.LEFT, { buff: 0.2 });
          s.play(m.FadeIn(hashName), m.FadeIn(oldHash));
        },
      ),
      say`Change one word, and the hash of that paragraph changes. Only that paragraph is narrated again.`,
      show`the text block of the spoken paragraph comes back to its slot on the time line, and its words line gets longer; a new hash grows from it into a new browser folder beside the old one, then new audio with its word ticks grows from it into the new folder; the old folder and the other cues do not change``60%`(
        (s) => {
          const x0 = SPREAD[SPOKEN] ?? 0;
          const edited = cueBlock(x0, x0 + (CUES[SPOKEN] ?? 0));
          s.play(m.FadeIn(edited, { shift: m.mul(m.DOWN, 0.3) }));
          // One word of its text changes: its words line gets longer.
          const words = edited.submobjects[1] ?? edited;
          const y = words.getCenter()[1];
          s.play(m.Transform(words, m.Line([words.left(), y], [words.right() + 1.2, y]).setStroke(TEXT, { width: 3 })));
          newHash.moveTo(m.add(fresh.frame.getCenter(), [0.35, -0.7]));
          const newName = hashName.copy().nextTo(newHash, m.LEFT, { buff: 0.2 });
          s.play(m.FadeIn(fresh.group));
          s.play(m.ReplacementTransform(edited.copy(), newHash), m.FadeIn(newName));
          // The new narration of the changed paragraph: new audio, longer, like its text.
          const again = waveform(NEW_LOUDNESS);
          // Its audio and its word ticks, laid out as the stored paragraph is.
          const againWords = m.VGroup(...again.words).shift([0, LINE_Y + 0.45 - WAVE_Y]);
          const againTicks = again.starts.map((x) => tick(x - WAVE_GAP / 2, LINE_Y, 0.4));
          const audio = m.VGroup(againWords, ...againTicks);
          audio
            .scale(4.9 / audio.width)
            .stretch(1.06, 0)
            .moveTo(m.add(fresh.frame.getCenter(), [0, 0.2]));
          s.play(m.ReplacementTransform(m.VGroup(...edited.copy().submobjects.slice(0, 1)), audio));
        },
      ),
    ];
  },
});
