//! The captions of a video, laid out once here for the player, the export and the SRT file.
//!
//! The blocks: the written words of each cue of a chapter, in blocks that end at the end of a
//! sentence (the sentence rule of `aula_script::sentences`: "e.g." does not end one, "…" does),
//! or before a word that would not fit on two lines. A block is one or two lines
//! ([`first_line`]). The times are on the video timeline: a block from the start of its first
//! word to the start of the word after its last (the end of the cue for the last). An estimate
//! has no word times: the speech of a cue is shared by its words.
//!
//! The words of the blocks are shaped here ([`aula_caption::shape`]), and [`aula_caption::picture`]
//! draws a block from that.

use std::cell::RefCell;
use std::collections::HashMap;
use std::ops::Range;
use std::rc::Rc;

use aula_caption::{Outlines, Span, Word, longest, shape, unclosed, width};
use aula_mobject::fonts::house_normal;
use aula_stage::Clock;
use aula_stage::narration::Narration;
use aula_stage::timeline::{Time, Timed, Video, VideoChapter, video};

use crate::caption_words::{Grammar, grammar};
use crate::lexicon::FrontEnd;

/// The widest line of a caption block, in ems of the house font: about 42 characters.
const LINE_EMS: f64 = 21.0;

/// One caption block: its start and end on the video timeline, the video frames of its chapter
/// that show it (`from..to`, indices of `VideoChapter::frames`), its one or two lines, and each
/// written word with the start of its speech (none in an estimate).
#[derive(Clone, Debug, PartialEq)]
pub struct Block {
    /// Where it starts.
    pub start: Time,
    /// Where it ends.
    pub end: Time,
    /// Its first video frame in the chapter.
    pub from: u32,
    /// The video frame after its last one.
    pub to: u32,
    /// Its one or two lines.
    pub lines: Vec<String>,
    /// The shape of its lines ([`Outlines::block`]).
    pub shape: Vec<i32>,
    /// Each written word, and the start of its speech.
    pub words: Vec<(String, Option<Time>)>,
}

/// The timeline of a video with its captions.
#[derive(Clone, Debug)]
pub struct CaptionedVideo {
    /// The timeline.
    pub video: Video,
    /// The caption blocks of each chapter.
    pub captions: Vec<Vec<Block>>,
    /// The outlines of the glyphs of the captions, each one time.
    pub outlines: Vec<i32>,
}

/// The timeline of a video of `chapters` at `fps` video frames a second, with its captions. `front_end` is the front end of
/// the language of the narration.
#[must_use]
pub fn captioned(chapters: &[Timed], fps: f64, front_end: FrontEnd) -> CaptionedVideo {
    let video = video(chapters, fps);
    let mut outlines = Outlines::default();
    let of = |(chapter, place): (&Timed, &VideoChapter)| {
        blocks(chapter.narration(), place, &video.clock, front_end, &mut outlines)
    };
    let captions = chapters.iter().zip(&video.chapters).map(of).collect();
    CaptionedVideo { video, captions, outlines: outlines.into_numbers() }
}

/// The number of words of the first line of `words`: all of them when they fit on one line, else
/// those before the best split where both lines fit, else as many as fit. The only line-break
/// rule of the captions.
///
/// With the grammar of the words (`grammar`, indexed as `words`), the best split is the best
/// grammatical boundary. A split is forbidden after a word that holds the next
/// ([`Grammar::holds`]), and between two capitalized words of which none is the first of the
/// block and that have no mark between them. The rank of a split: 1 after a mark (`,` `;` `:`
/// or a dash); 2 before a verb or its negation; 3 before a link; 4 any other, and 2 or 3 whose
/// shorter line has less than half of the characters of the longer. The best rank wins, then
/// the smallest difference of the widths of the lines, then the shorter first line; a forbidden
/// split only when each split that fits is forbidden.
fn first_line(words: &[&str], spans: &[Span], g: &[Grammar]) -> usize {
    if fits(spans) {
        return words.len();
    }
    let capital =
        |word: &str| word.chars().find(|c| c.is_alphanumeric()).is_some_and(char::is_uppercase);
    let dash = |word: &str| {
        let word = unclosed(word);
        word == "-" || word.ends_with(['—', '–'])
    };
    // The best split: (forbidden, rank, difference, first line) and its index.
    let mut best: Option<((bool, u8, f64, f64), usize)> = None;
    for i in 1..words.len() {
        let (one, two) = spans.split_at(i);
        if !fits(one) || !fits(two) {
            continue;
        }
        let mark = spans[i - 1].soft || dash(words[i - 1]);
        let names = i > 1 && capital(words[i - 1]) && capital(words[i]);
        let forbidden = g[i - 1].holds(mark) || (names && !mark);
        let (one, two) = (width(one), width(two));
        let rank = if mark {
            1
        } else if g[i].starts_verb() {
            2
        } else if g[i].starts_link() {
            3
        } else {
            4
        };
        // The half rule counts characters, as the line limit of the guidelines does.
        let chars = |range: Range<usize>| words[range].join(" ").chars().count();
        let (a, b) = (chars(0..i), chars(i..words.len()));
        let rank = if (rank == 2 || rank == 3) && 2 * a.min(b) < a.max(b) { 4 } else { rank };
        let key = (forbidden, rank, (one - two).abs(), one);
        let better = best.is_none_or(|(b, _)| {
            (key.0, key.1).cmp(&(b.0, b.1)).then(key.2.total_cmp(&b.2)).then(key.3.total_cmp(&b.3))
                == std::cmp::Ordering::Less
        });
        if better {
            best = Some((key, i));
        }
    }
    best.map_or_else(|| longest(spans, LINE_EMS), |(_, i)| i)
}

/// True when the words `spans` fit on one line.
fn fits(spans: &[Span]) -> bool {
    width(spans) <= LINE_EMS
}

/// True when the words `spans` fit on one line, or on two: on two when the longest first line that
/// fits leaves a second line that fits.
fn fit_two(spans: &[Span]) -> bool {
    let (one, two) = spans.split_at(longest(spans, LINE_EMS));
    fits(one) && fits(two)
}

/// The words of one cue in caption blocks: a block ends at a sentence end, and before a word
/// that would not fit on two lines (at the last soft break when there is one).
fn group(words: &[&str], spans: &[Span]) -> Vec<std::ops::Range<usize>> {
    let starts = aula_script::sentences::sentence_starts(words);
    let mut blocks = Vec::new();
    let mut from = 0;
    for i in 0..words.len() {
        if i > from && starts.contains(&i) {
            blocks.push(from..i);
            from = i;
        } else if i > from && !fit_two(&spans[from..=i]) {
            let soft = (from..i).rev().find(|&k| spans[k].soft);
            match soft {
                Some(k) if k + 1 < i => {
                    blocks.push(from..k + 1);
                    from = k + 1;
                    if !fit_two(&spans[from..=i]) {
                        blocks.push(from..i);
                        from = i;
                    }
                }
                _ => {
                    blocks.push(from..i);
                    from = i;
                }
            }
        }
    }
    if from < words.len() {
        blocks.push(from..words.len());
    }
    blocks
}

/// The blocks of the words of one cue: the shaped words, and the words of each of the one or two
/// lines of each block.
type Layout = Rc<(Vec<Word>, Vec<Vec<Range<usize>>>)>;

thread_local! {
    /// The layout of each cue text in each language: the video timeline is made again on each
    /// change of the build, and the text of most cues has not changed.
    static LAYOUTS: RefCell<HashMap<(FrontEnd, String), Layout>> = RefCell::new(HashMap::new());
}

/// The blocks of the words of the cue text `text` and their lines (`group`, `first_line`), laid
/// out once for each text and language.
fn layout(text: &str, words: &[&str], front_end: FrontEnd) -> Layout {
    let key = (front_end, text.to_string());
    if let Some(found) = LAYOUTS.with(|cache| cache.borrow().get(&key).cloned()) {
        return found;
    }
    let shaped = shape(words, house_normal());
    let spans: Vec<Span> = shaped.iter().map(|word| word.span).collect();
    let grammar: Vec<Grammar> = words.iter().map(|word| grammar(front_end, word)).collect();
    let lines = |block: Range<usize>| {
        let one = first_line(&words[block.clone()], &spans[block.clone()], &grammar[block.clone()]);
        let at = block.start + one;
        let lines = [block.start..at, at..block.end];
        lines.into_iter().filter(|line| !line.is_empty()).collect()
    };
    let blocks = group(words, &spans).into_iter().map(lines).collect();
    let laid = Rc::new((shaped, blocks));
    LAYOUTS.with(|cache| cache.borrow_mut().insert(key, laid.clone()));
    laid
}

/// The caption blocks of one chapter of the video timeline: `narration` is its narration on the
/// clock of its picture (or its estimate), later by the start of the chapter on `clock`, the
/// clock of the video. `front_end` is the front end of the language of the narration. The outlines
/// of the glyphs go in `outlines`.
fn blocks(
    narration: &Narration,
    chapter: &VideoChapter,
    clock: &Clock,
    front_end: FrontEnd,
    outlines: &mut Outlines,
) -> Vec<Block> {
    let own = Clock { rate: narration.sample_rate, fps: clock.fps };
    let time = |sample: i64| {
        let sample = chapter.start.sample + clock.of(&own, sample);
        Time { sample, seconds: clock.seconds(sample) }
    };
    let (first, last) = (clock.frame(chapter.start.sample), chapter.frames.len() as i64);
    let frame = |t: Time| (clock.frame(t.sample) - first).clamp(0, last) as u32;
    let mut out: Vec<Block> = Vec::new();
    for cue in &narration.cues {
        let words = aula_stage::words(&cue.text);
        let n = words.len() as i64;
        // The start of each word: its time, or in an estimate the speech shared by the words.
        let timed = cue.words.len() == words.len();
        let at = |k: usize| match cue.words.get(k) {
            Some(word) if timed => word.start_frame,
            _ if k as i64 >= n => cue.end_frame,
            _ => cue.speech_start_frame + (cue.end_frame - cue.speech_start_frame) * k as i64 / n,
        };
        let laid = layout(&cue.text, &words, front_end);
        let (shaped, blocks) = &*laid;
        for lines in blocks {
            let range = lines[0].start..lines[lines.len() - 1].end;
            let (start, end) = (time(at(range.start)), time(at(range.end)));
            out.push(Block {
                start,
                end,
                from: frame(start),
                to: frame(end),
                lines: lines.iter().map(|line| words[line.clone()].join(" ")).collect(),
                shape: outlines
                    .block(&lines.iter().map(|line| &shaped[line.clone()]).collect::<Vec<_>>()),
                words: range.map(|k| (words[k].to_string(), timed.then(|| time(at(k))))).collect(),
            });
        }
    }
    // An earlier block ends where the next starts when they would overlap.
    for i in 1..out.len() {
        let (next, to) = (out[i].start, out[i].from);
        let current = &mut out[i - 1];
        if current.end.sample > next.sample {
            current.end = if current.start.sample > next.sample { current.start } else { next };
            current.to = to.max(current.from);
        }
    }
    out
}

/// `HH:MM:SS,mmm`, down to the millisecond.
fn srt_time(seconds: f64) -> String {
    let ms = (seconds * 1000.0).floor().max(0.0) as u64;
    let (h, m, s) = (ms / 3_600_000, ms / 60_000 % 60, ms / 1000 % 60);
    format!("{h:02}:{m:02}:{s:02},{:03}", ms % 1000)
}

/// The SRT file of `blocks` (UTF-8, with no BOM): empty for no blocks.
#[must_use]
pub fn srt<'a>(blocks: impl IntoIterator<Item = &'a Block>) -> String {
    let mut out = String::new();
    for (i, block) in blocks.into_iter().enumerate() {
        if i > 0 {
            out.push('\n');
        }
        let (from, to) = (srt_time(block.start.seconds), srt_time(block.end.seconds));
        out.push_str(&format!("{}\n{from} --> {to}\n{}\n", i + 1, block.lines.join("\n")));
    }
    if !out.is_empty() {
        out.push('\n');
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::caption_words::Class;

    /// The narration of the cues (text, word starts, end) at 10 samples a second.
    fn narration(cues: &[(&str, &[i64], i64)]) -> Narration {
        use aula_stage::narration::{Cue, Word};
        Narration {
            sample_rate: 10.0,
            end_frame: cues.last().map_or(0, |c| c.2),
            cues: cues
                .iter()
                .map(|(text, starts, end)| Cue {
                    text: text.to_string(),
                    start_frame: starts.first().copied().unwrap_or(0),
                    speech_start_frame: starts.first().copied().unwrap_or(0),
                    end_frame: *end,
                    words: aula_stage::words(text)
                        .iter()
                        .zip(*starts)
                        .map(|(w, s)| Word { text: w.to_string(), start_frame: *s })
                        .collect(),
                    spoken: None,
                    sentences: Vec::new(),
                })
                .collect(),
        }
    }

    /// A chapter of a video at 10 samples and 10 frames a second that starts at `start`.
    fn chapter(start: i64, frames: usize) -> (VideoChapter, Clock) {
        let clock = Clock { rate: 10.0, fps: 10.0 };
        let time = |sample| Time { sample, seconds: clock.seconds(sample) };
        let chapter = VideoChapter {
            start: time(start),
            end: time(start + frames as i64),
            frames: (0..frames as i64).collect(),
            cues: vec![],
            clips: vec![],
        };
        (chapter, clock)
    }

    #[test]
    fn a_block_ends_at_the_end_of_a_sentence_of_the_engine_rule() {
        // "e.g." before a small letter does not end a sentence; "…" does.
        let n = narration(&[("Some, e.g. the ones. Wait… Now.", &[0, 10, 20, 30, 40, 50], 70)]);
        let (c, clock) = chapter(100, 70);
        let blocks = blocks(&n, &c, &clock, FrontEnd::British, &mut Outlines::default());
        let texts: Vec<Vec<String>> = blocks.iter().map(|b| b.lines.clone()).collect();
        assert_eq!(texts, [vec!["Some, e.g. the ones."], vec!["Wait…"], vec!["Now."]]);
        // On the video timeline, later by the start of the chapter; the frames of the chapter.
        assert_eq!((blocks[0].start.sample, blocks[0].end.sample), (100, 140));
        assert_eq!((blocks[0].from, blocks[0].to), (0, 40));
        assert_eq!((blocks[2].start.seconds, blocks[2].end.seconds), (15.0, 17.0));
        assert_eq!(blocks[1].words[0].0, "Wait…");
        assert_eq!(blocks[1].words[0].1.map(|t| t.sample), Some(140));
        // An estimate has no word times: the same lines, the speech shared by the words.
        let estimate = narration(&[("Some, e.g. the ones. Wait… Now.", &[], 60)]);
        let alone =
            super::blocks(&estimate, &c, &clock, FrontEnd::British, &mut Outlines::default());
        assert_eq!(alone.iter().map(|b| b.lines.clone()).collect::<Vec<_>>(), texts);
        assert_eq!((alone[1].start.sample, alone[1].end.sample), (140, 150));
        assert_eq!(alone[1].words[0].1, None);
    }

    /// The widths of `words`.
    fn spans(words: &[&str]) -> Vec<Span> {
        shape(words, house_normal()).iter().map(|word| word.span).collect()
    }

    /// The lines of `text` in the language of `front_end`, as one block.
    fn broken(front_end: FrontEnd, text: &str) -> Vec<String> {
        let words = aula_stage::words(text);
        let grammar: Vec<Grammar> = words.iter().map(|word| grammar(front_end, word)).collect();
        let spans = spans(&words);
        let (one, two) = words.split_at(first_line(&words, &spans, &grammar));
        vec![one.join(" "), two.join(" ")]
    }

    #[test]
    fn the_lines_break_at_the_best_grammatical_boundary() {
        for (front_end, one, two) in [
            // Before a verb, before a negation, before a link and after a comma.
            (FrontEnd::British, "A square with sides of one unit", "has an area of one."),
            (FrontEnd::British, "The area of the square", "never grows with its colour."),
            (FrontEnd::British, "The square has sides of one unit", "and an area of exactly one."),
            (FrontEnd::British, "When the angle grows,", "the opposite side grows with it."),
            (FrontEnd::Portuguese, "Um quadrado com lados de uma unidade", "tem área igual a um."),
            (FrontEnd::Portuguese, "O valor da área do quadrado", "não pode ser negativo."),
            (FrontEnd::Portuguese, "O gráfico sobe sempre devagar", "e depois desce muito rápido."),
            (FrontEnd::Portuguese, "Quando o ângulo cresce,", "o lado oposto cresce com ele."),
            (FrontEnd::Spanish, "La suma de los ángulos", "es siempre ciento ochenta grados."),
            (FrontEnd::Spanish, "El valor del área del cuadrado", "no puede ser negativo."),
            (FrontEnd::Spanish, "La derivada mide la rapidez", "con la que cambia una función."),
            (FrontEnd::Spanish, "Cuando el ángulo crece,", "el lado opuesto crece con él."),
            // A mark ends the phrase of a word that holds the next.
            (FrontEnd::British, "When a square gets to it,", "the circle turns red slowly."),
            // A first name and a last name stay on one line.
            (FrontEnd::British, "This whole program was written", "one winter by Ada Lovelace"),
        ] {
            assert_eq!(broken(front_end, &format!("{one} {two}")), [one, two]);
        }
    }

    #[test]
    fn no_line_ends_after_a_word_that_holds_the_next() {
        for front_end in [FrontEnd::British, FrontEnd::Portuguese, FrontEnd::Spanish] {
            let mut seen = std::collections::HashSet::new();
            for (class, word) in crate::caption_words::listed(front_end) {
                assert!(seen.insert(word), "{word} is in two groups");
                // The most even break is after the word.
                let half = "xxxxxxxx ".repeat(3);
                let lines = broken(front_end, &format!("{half}{word} {half}"));
                let ends = lines[0].ends_with(&format!(" {word}"));
                assert!(!ends || class == Class::Verb, "{lines:?}");
            }
        }
    }

    #[test]
    fn the_case_and_the_marks_of_a_word_do_not_count() {
        let of = |word| grammar(FrontEnd::British, word);
        assert_eq!(of("“The"), of("the"));
        assert_eq!(of("don’t,"), of("don't"));
        assert!(of("don't").starts_verb() && of("don't").holds(false));
        assert!(!of("it's").starts_verb() && of("it's").holds(false));
        assert!(!of("circle's").holds(false));
        assert!(of("3.5").holds(false));
    }

    #[test]
    fn a_long_sentence_is_in_blocks_of_two_lines_that_fit_and_break_at_a_comma() {
        let text = "The first part of this sentence is long, and the second part of it is long too, and then it goes on with more words for a third line";
        let starts: Vec<i64> = (0..aula_stage::words(text).len() as i64).collect();
        let (c, clock) = chapter(0, 40);
        let blocks = blocks(
            &narration(&[(text, &starts, 40)]),
            &c,
            &clock,
            FrontEnd::British,
            &mut Outlines::default(),
        );
        for b in &blocks {
            assert!(b.lines.len() <= 2, "{:?}", b.lines);
            for line in &b.lines {
                assert!(fits(&spans(&aula_stage::words(line))), "{line}");
            }
        }
        assert!(blocks[0].lines[0].ends_with(','), "{:?}", blocks[0].lines);
    }

    #[test]
    fn the_srt_file() {
        let (c, clock) = chapter(10, 20);
        let blocks = blocks(
            &narration(&[("One, two.", &[0, 5], 20)]),
            &c,
            &clock,
            FrontEnd::British,
            &mut Outlines::default(),
        );
        assert_eq!(srt(&blocks), "1\n00:00:01,000 --> 00:00:03,000\nOne, two.\n\n");
        assert_eq!(srt(&[]), "");
        assert_eq!(srt_time(3725.5), "01:02:05,500");
    }
}
