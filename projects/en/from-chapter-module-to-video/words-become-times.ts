import { m, AulaChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { kit } from "example-kit";

const { AUDIO, CODE, ENGINE, GREY, HOST, INK, TEXT, arrow, box, code, label, tick, timeLine } = kit.aula;

const SCRIPT = "../../packages/aula-voice/src/script.ts";
const AULA_VOICE = "../../packages/aula-voice/src/aula-voice.ts";
const FRONT_END = "../../crates/aula-engine/src/speech.rs";
const ALIGN = "../../crates/aula-voice-tts/src/align.rs";
const MODEL_RS = "../../crates/aula-voice-tts/src/model.rs";
const PAUSES = "../../docs/adr/59-speech-is-one-sentence.md";
const TOKENS = "../../crates/aula-voice-tts/src/tokens.rs";
const TTS = "../../packages/aula-voice/src/speech-narrator.ts";
const G2P = "../../crates/aula-voice-g2p/src/lib.rs";
const NARRATION = "../../packages/aula-method/reference/narration.md";
const REPRODUCIBLE = "../../packages/dev-scripts/test/sound-margins.test.ts";
const CLI_AULA_VOICE = "../../packages/aula-cli/src/aula-voice.ts";
const NARRATOR = "../../packages/aula-voice/src/narrator.ts";
const TEXT_TS = "../../packages/aula-engine/src/text.ts";

/** The time line: its height, and its ends. */
const LINE_Y = -1.75;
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
/** The two sentences of the spoken cue: the first three words, then the last three. */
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

/** How long the model speaks each phoneme, and how loud (schematic). */
const DURATIONS = [3, 5, 2, 4, 6, 3, 4, 2, 5, 3, 7, 4, 3, 6, 4, 2, 5, 3, 8, 3, 4, 2, 5, 6];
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

/** How far the second sentence moves right for the pause between the two sentences (schematic). */
const PAUSE = 0.3;

/** The model box: where the sentences go in. */
const MODEL: m.Point = [-0.9, 1.05];

/** A lane of the model box: a violet engine box with the model inside, and the name of its host
 * at its left. */
function lane(host: string, y: number): { frame: m.Mobject; name: m.Mobject; host: m.Mobject } {
  const frame = m
    .RoundedRectangle({ width: 1.8, height: 1.0, cornerRadius: 0.14 })
    .setStroke(ENGINE, { width: 3 })
    .setFill(ENGINE, { opacity: 0.16 })
    .moveTo([MODEL[0], y]);
  return {
    frame,
    name: label("model").moveTo([MODEL[0], y]),
    host: label(host, HOST).nextTo(frame, m.LEFT, { buff: 0.2 }),
  };
}

/** A grey block of one run of the narration: a body and a tab. */
function folder(name: string, center: m.Point): { group: m.Mobject; frame: m.Mobject } {
  const b = box(name, GREY, { width: 5.6, height: 2.2, fill: 0.14 });
  b.group.moveTo(center);
  const tab = m
    .RoundedRectangle({ width: 1.3, height: 0.3, cornerRadius: 0.06 })
    .setStroke(GREY, { width: 3 })
    .setFill(GREY, { opacity: 0.3 })
    .moveTo([b.frame.left() + 0.75, b.frame.top() + 0.13]);
  return { group: m.VGroup(tab, b.group), frame: b.frame };
}

/** The load and the speak call of the narrator (packages/aula-voice/src/speech-narrator.ts), which the
 * commands and the page's worker both run, shortened. */
const SPEAK_CALL = ["const model = TtsModel.load(weights);", "model.speakSentence(sentence, language);"].join("\n");

export default AulaChapter({
  id: "words-become-times",
  heading: say`Words become times`,
  metaphor:
    "the time line: a horizontal line where each cue is a green segment of audio with gaps of silence, and each word gets a white tick where it starts.",
  camera: "drift",
  timeline: () => {
    const line = timeLine(LINE_X0, LINE_X1, LINE_Y);
    const cues = CUES.map((w, i) => cueBlock(PACKED[i] ?? 0, (PACKED[i] ?? 0) + w));
    // The heading's name stands higher than its neighbours', so the three names do not meet.
    const names = ["title", "heading", "paragraph"].map((n, i) =>
      label(n).moveTo([(PACKED[i] ?? 0) + (CUES[i] ?? 0) / 2, LINE_Y + (i === 1 ? 1.2 : 0.75)]),
    );
    const panel = code(SPEAK_CALL);
    const inferLines = m.VGroup(...panel.codeLines.submobjects.slice(0, 1));
    const wave = waveform();
    const parts = [m.VGroup(...wave.words.slice(0, CUT)), m.VGroup(...wave.words.slice(CUT))];
    const ticks = wave.starts.map((x, i) => tick(x - WAVE_GAP / 2 + (i < CUT ? 0 : PAUSE), LINE_Y, 0.4));
    const frontEnd = box("front end", GREY, { width: 1.6, height: 0.7, fill: 0.16 });
    frontEnd.group.moveTo([5.0, ROW1]);
    const voice = box("model", GREY, { width: 1.6, height: 1.5, fill: 0.16 });
    voice.group.moveTo(MODEL);
    const top = lane("aula program", 1.7);
    const bottom = lane("browser", 0.4);
    const lanesEnd: m.Point = [(SPREAD[SPOKEN] ?? 0) - 0.05, WAVE_Y];
    const old = folder("run 1", [-3.3, 0.65]);
    const fresh = folder("run 2", [3.3, 0.65]);

    let highlight: m.Mobject;
    let webPage: m.Mobject;
    let phonemes: m.Mobject;
    let phonemesName: m.Mobject;
    let sentences: m.Mobject[] = [];
    let cut: m.Mobject;
    let arrows: m.Mobject[] = [];
    let lower: m.Mobject;
    let stored: m.Mobject;
    let alone: m.Mobject[] = [];
    let pauseName: m.Mobject;

    return [
      paragraph`the narration script is a list of cues, each with silence before and after it.`({
        sources: [TEXT_TS, SCRIPT, NARRATION],
      }),
      say`The engine turns the text into the narration script. It makes one cue for the title, one for each heading and one for each paragraph.`,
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
      say`Each cue ends in a pause of silence.`,
      show`small gaps of silence open after each cue, pushing the cues apart along the line``40%`((s) => {
        s.play(
          ...cues.map((c, i) => {
            const dx = (SPREAD[i] ?? 0) - (PACKED[i] ?? 0);
            const n = names[i];
            return n === undefined ? c.animate.shift([dx, 0]) : m.VGroup(c, n).animate.shift([dx, 0]);
          }),
        );
      }),

      paragraph`the aula program and the web page run one narration pipeline, with the same model.`({
        sources: [CLI_AULA_VOICE, AULA_VOICE, TTS, NARRATOR, NARRATION],
      }),
      say`The narrator loads a voice model, and asks it for one sentence at a time.`,
      show`a code panel slides in above the time line: one line loads the model, and one line speaks a sentence``25%`(
        (s) => {
          panel.moveTo([-6.3 + panel.width / 2, 1.5]);
          s.play(m.FadeIn(panel, { shift: m.DOWN }), ...names.map((n) => m.FadeOut(n)));
        },
      ),
      say`The aula program and the web page both run this code, with the same model.`,
      show`the line of the code panel that loads the model is boxed in amber, and a blue box with the name web page slides in under the panel, with a copy of the same amber line inside``35%`(
        (s) => {
          highlight = m.SurroundingRectangle(inferLines, { buff: 0.1 }).setStroke(CODE, { width: 3 });
          const call = inferLines.copy();
          const b = box("web page", HOST, { width: highlight.width + 0.5, height: highlight.height + 0.3 });
          b.name.nextTo(b.frame, m.RIGHT, { buff: 0.2 });
          b.group.shift([highlight.getCenter()[0] - b.frame.getCenter()[0], panel.bottom() - 0.35 - b.frame.top()]);
          call.moveTo(b.frame.getCenter());
          const own = m.SurroundingRectangle(call, { buff: 0.08 }).setStroke(CODE, { width: 3 });
          webPage = m.VGroup(b.group, own, call);
          s.play(m.Create(highlight));
          s.play(
            m.FadeIn(b.group, { shift: m.UP }),
            m.TransformFromCopy(m.VGroup(inferLines, highlight), m.VGroup(call, own)),
          );
        },
      ),

      paragraph`a small neural model turns the words of a cue into phonemes.`({
        sources: [SCRIPT, FRONT_END, G2P, AULA_VOICE],
      }),
      say`The text front end of the narrator, a small neural model, turns the words of a cue into phonemes.`,
      show`the code panel leaves; one paragraph cue lifts off the time line into a small grey front end box, and comes out as a strip of small phoneme squares``50%`(
        (s) => {
          const spoken = cues[SPOKEN] ?? line;
          s.play(m.FadeOut(panel), m.FadeOut(highlight), m.FadeOut(webPage), ...names.map((n) => m.FadeOut(n)));
          s.play(m.FadeIn(frontEnd.group));
          s.play(spoken.animate.stretchToFitWidth(frontEnd.frame.width - 0.3).moveTo(frontEnd.frame.getCenter()));
          phonemes = strip(WORDS, STRIP_X0, ROW1);
          phonemesName = label("phonemes", TEXT).nextTo(phonemes, m.UP, { buff: 0.2 }).alignTo(phonemes, m.LEFT);
          s.play(m.ReplacementTransform(spoken, phonemes), m.FadeIn(phonemesName));
        },
      ),
      say`The model reads letters, so it can read a word that it does not know.`,

      paragraph`the narrator speaks each sentence of a cue alone.`({
        sources: [SCRIPT, FRONT_END, TTS],
      }),
      say`The narrator speaks each sentence alone. So a cue with two sentences becomes two strips.`,
      show`a cut line splits the strip at the gap between its two sentences, and the second sentence moves to its own row under the first``50%`(
        (s) => {
          s.play(m.FadeOut(frontEnd.group));
          const first = m.VGroup(...phonemes.submobjects.slice(0, CUT));
          const second = m.VGroup(...phonemes.submobjects.slice(CUT));
          const x = (first.right() + second.left()) / 2;
          cut = m.Line([x, ROW1 + 0.35], [x, ROW1 - 0.35]).setStroke(INK, { width: 3 });
          s.play(m.Create(cut));
          s.play(second.animate.shift([STRIP_X0 - second.left(), ROW2 - ROW1]), m.FadeOut(cut));
          sentences = [first, second];
        },
      ),

      paragraph`one model call for each sentence gives the audio and the length of each phoneme, on the same engine in the aula program and in the browser.`(
        {
          sources: [AULA_VOICE, TTS, CLI_AULA_VOICE, NARRATOR, NARRATION],
        },
      ),
      say`Each sentence goes to the model in one call. The model gives back the audio and each phoneme's length.`,
      show`each sentence passes through a grey model box and comes out as a waveform, each phoneme square stretched to its own width``60%`(
        (s) => {
          s.play(m.FadeOut(phonemesName), ...sentences.map((b) => b.animate.shift([-1.0, 0])), m.FadeIn(voice.group));
          sentences.forEach((b, i) => {
            const part = parts[i] ?? b;
            s.play(b.animate.moveTo(MODEL).scale(0.3));
            s.play(m.ReplacementTransform(b, part));
          });
        },
      ),
      say`The aula program and the browser run this model on aula's own engine, in WebAssembly.`,
      show`the grey model box splits in two: a violet engine box for the aula program on top and a violet engine box for the browser below, each with the model inside, and both end in the same waveform``35%`(
        (s) => {
          lower = voice.frame.copy();
          s.add(lower);
          s.play(m.Transform(voice.frame, top.frame), m.Transform(lower, bottom.frame), m.FadeOut(voice.name));
          s.play(m.FadeIn(top.name), m.FadeIn(top.host));
          s.play(m.FadeIn(bottom.name), m.FadeIn(bottom.host));
          arrows = [top.frame, bottom.frame].map((f) => arrow([f.right(), f.getCenter()[1]], lanesEnd));
          s.play(...arrows.map((a) => m.GrowArrow(a)));
        },
      ),

      paragraph`the engine joins the sentences of a cue, with one second of silence between two sentences.`({
        sources: [PAUSES, NARRATION],
      }),
      say`The engine then joins the sentences of the cue, with one second of silence between them.`,
      show`the second half of the waveform slides right, away from the first, and the name one second appears over the gap``50%`(
        (s) => {
          const second = parts[1] ?? line;
          const x = second.left() - WAVE_GAP / 2;
          s.play(second.animate.shift([PAUSE, 0]));
          pauseName = label("1 s", GREY).moveTo([x + PAUSE / 2, WAVE_Y + 0.85]);
          s.play(m.FadeIn(pauseName));
        },
      ),
      say`The pause is not part of the speech, so a new length for it makes no new speech.`,

      paragraph`each word, read alone, is matched to the spoken phonemes, so the phoneme lengths give each word its start and end.`(
        { sources: [ALIGN, TOKENS, NARRATION] },
      ),
      say`aula reads each word of the text alone, and matches its phonemes to the spoken ones. So each word gets a start and an end, with no second speech model.`,
      show`the two engine boxes leave and the waveform drops onto the time line; above it, each word of the text, read alone, appears as a short row of teal phoneme squares over the stretch of audio that it matches; a white tick drops from the start of each row onto the time line``40%`(
        (s) => {
          s.play(
            m.FadeOut(voice.frame),
            m.FadeOut(lower),
            m.FadeOut(pauseName),
            ...[top.name, top.host, bottom.name, bottom.host].map((x) => m.FadeOut(x)),
            ...arrows.map((a) => m.FadeOut(a)),
          );
          s.play(m.VGroup(...wave.words).animate.shift([0, LINE_Y + 0.45 - WAVE_Y]));
          // Each word, read alone: its own row of phonemes over the audio that it matches.
          const rowY = LINE_Y + 1.3;
          alone = wave.words.map((w, i) => {
            const row = strip([WORDS[i] ?? 1], 0, rowY);
            if (row.width > w.width) row.scaleToFitWidth(w.width);
            return row.shift([w.left() - row.left(), 0]);
          });
          s.play(m.LaggedStart(...alone.map((r) => m.FadeIn(r, { shift: m.mul(m.DOWN, 0.3) })), { lagRatio: 0.15 }));
          const lift = rowY - LINE_Y - 0.1;
          ticks.forEach((t) => t.shift([0, lift]));
          s.play(...ticks.map((t) => m.FadeIn(t)));
          s.play(m.LaggedStart(...ticks.map((t) => t.animate.shift([0, -lift])), { lagRatio: 0.15 }));
        },
      ),

      paragraph`the noise of the model comes from a fixed seed, so the same text gives the same audio and the same word times on every run.`(
        { sources: [MODEL_RS, REPRODUCIBLE, NARRATION] },
      ),
      say`The model starts its noise from one fixed number, so nothing in its speech is random.`,
      show`the audio and the ticks of the spoken paragraph fold into a grey block labelled run 1; the other cues stay on the time line``35%`(
        (s) => {
          stored = m.VGroup(...wave.words, ...ticks);
          s.play(m.FadeOut(m.VGroup(...alone)), m.FadeIn(old.group));
          s.play(stored.animate.scale(4.9 / stored.width).moveTo(m.add(old.frame.getCenter(), [0, -0.1])));
        },
      ),
      say`Speak the same text again, and you get the same audio and the same word times.`,
      show`the text block of the spoken paragraph comes back to its slot on the time line; new audio with its word ticks grows from it into a second grey block labelled run 2, beside the first, equal to the first``60%`(
        (s) => {
          const x0 = SPREAD[SPOKEN] ?? 0;
          const again = cueBlock(x0, x0 + (CUES[SPOKEN] ?? 0));
          s.play(m.FadeIn(again, { shift: m.mul(m.DOWN, 0.3) }));
          s.play(m.FadeIn(fresh.group));
          // The same text gives the same audio and the same word ticks.
          const copy = stored.copy().moveTo(m.add(fresh.frame.getCenter(), [0, -0.1]));
          s.play(m.ReplacementTransform(again.copy(), copy));
        },
      ),
    ];
  },
});
