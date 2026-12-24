//! The captions of a video, laid out once here for the player, the export and the SRT file.
//!
//! The blocks: the written words of each cue of a chapter, in blocks that end at the end of a
//! sentence (the sentence rule of `aula_script::sentences`: "e.g." does not end one, "…" does),
//! or before a word that would not fit on two lines. A block is one or two lines
//! ([`break_lines`]). The times are on the video timeline: a block from the start of its first
//! word to the start of the word after its last (the end of the cue for the last). An estimate
//! has no word times: the speech of a cue is shared by its words.
//!
//! The picture of a block is [`aula_caption::picture`].

use std::cell::RefCell;
use std::collections::HashMap;
use std::ops::Range;
use std::rc::Rc;

use aula_caption::{Widths, soft_break, unclosed};
use aula_mobject::fonts::house_normal;
use aula_stage::Clock;
use aula_stage::narration::Narration;
use aula_stage::timeline::{Time, VideoChapter};

use crate::caption_words::{Grammar, grammar};
use crate::lexicon::FrontEnd;

/// The widest line of a caption block, in ems of the house font: about 42 characters.
pub(crate) const LINE_EMS: f64 = 21.0;

/// One caption block: its start and end on the video timeline, the video frames of its chapter
/// that show it (`from..to`, indices of `VideoChapter::frames`), its one or two lines, and each
/// written word with the start of its speech (none in an estimate).
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Block {
    pub(crate) start: Time,
    pub(crate) end: Time,
    pub(crate) from: u32,
    pub(crate) to: u32,
    pub(crate) lines: Vec<String>,
    pub(crate) words: Vec<(String, Option<Time>)>,
}

/// The words `from..to` as one or two lines, at the best split where both lines fit, else as
/// many words as fit on the first line. The only line-break rule of the captions.
///
/// With the grammar of the words (`grammar`, indexed as `w.words`), the best split is the best
/// grammatical boundary. A split is forbidden after a word that holds the next
/// ([`Grammar::holds`]), and between two capitalized words of which none is the first of the
/// block and that have no mark between them. The rank of a split: 1 after a mark (`,` `;` `:`
/// or a dash); 2 before a verb or its negation; 3 before a link; 4 any other, and 2 or 3 whose
/// shorter line has less than half of the characters of the longer. The best rank wins, then
/// the smallest difference of the widths of the lines, then the shorter first line; a forbidden
/// split only when each split that fits is forbidden.
fn break_lines(w: &mut Widths, grammar: &[Grammar], from: usize, to: usize) -> Vec<String> {
    let words = w.words;
    if from == to {
        return Vec::new();
    }
    if w.fits(from, to) {
        return vec![words[from..to].join(" ")];
    }
    let at = split(w, grammar, from, to);
    vec![words[from..at].join(" "), words[at..to].join(" ")]
}

/// The first word of the second line of [`break_lines`] for the words `from..to`, which do not fit
/// on one line; with no split where both lines fit, the end of the longest first line that fits.
fn split(w: &mut Widths, g: &[Grammar], from: usize, to: usize) -> usize {
    let words = w.words;
    let capital =
        |word: &str| word.chars().find(|c| c.is_alphanumeric()).is_some_and(char::is_uppercase);
    let dash = |word: &str| {
        let word = unclosed(word);
        word == "-" || word.ends_with(['—', '–'])
    };
    // The best split: (forbidden, rank, difference, first line) and its index.
    let mut best: Option<((bool, u8, f64, f64), usize)> = None;
    for i in from + 1..to {
        if !w.fits(from, i) || !w.fits(i, to) {
            continue;
        }
        let mark = soft_break(words[i - 1]) || dash(words[i - 1]);
        let names = i - 1 > from && capital(words[i - 1]) && capital(words[i]);
        let forbidden = g[i - 1].holds(mark) || (names && !mark);
        let (one, two) = (w.width(from, i), w.width(i, to));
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
        let (a, b) = (chars(from..i), chars(i..to));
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
    best.map_or_else(|| w.longest(from, to), |(_, i)| i)
}

/// True when the words `from..to` fit on one line, or on two: on two when the longest first line
/// that fits leaves a second line that fits.
fn fit_two(w: &mut Widths, from: usize, to: usize) -> bool {
    if w.fits(from, to) {
        return true;
    }
    let at = w.longest(from, to);
    at < to && w.fits(from, at) && w.fits(at, to)
}

/// The words of one cue in caption blocks: a block ends at a sentence end, and before a word
/// that would not fit on two lines (at the last soft break when there is one).
fn group(w: &mut Widths) -> Vec<std::ops::Range<usize>> {
    let words = w.words;
    let starts = aula_script::sentences::sentence_starts(words);
    let mut blocks = Vec::new();
    let mut from = 0;
    for i in 0..words.len() {
        if i > from && starts.contains(&i) {
            blocks.push(from..i);
            from = i;
        } else if i > from && !fit_two(w, from, i + 1) {
            let soft = (from..i).rev().find(|&k| soft_break(words[k]));
            match soft {
                Some(k) if k + 1 < i => {
                    blocks.push(from..k + 1);
                    from = k + 1;
                    if !fit_two(w, from, i + 1) {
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

/// The blocks of the words of one cue and their lines: the words of each block, and its one or
/// two lines.
type Layout = Rc<Vec<(Range<usize>, Vec<String>)>>;

thread_local! {
    /// The layout of each cue text in each language: the video timeline is made again on each
    /// change of the build, and the text of most cues has not changed.
    static LAYOUTS: RefCell<HashMap<(FrontEnd, String), Layout>> = RefCell::new(HashMap::new());
}

/// The blocks of the words of the cue text `text` and their lines (`group`, `break_lines`), laid
/// out once for each text and language.
fn layout(text: &str, words: &[&str], front_end: FrontEnd) -> Layout {
    let key = (front_end, text.to_string());
    if let Some(found) = LAYOUTS.with(|cache| cache.borrow().get(&key).cloned()) {
        return found;
    }
    let mut widths = Widths::new(words, house_normal(), LINE_EMS);
    let grammar: Vec<Grammar> = words.iter().map(|word| grammar(front_end, word)).collect();
    let laid = group(&mut widths)
        .into_iter()
        .map(|range| {
            let lines = break_lines(&mut widths, &grammar, range.start, range.end);
            (range, lines)
        })
        .collect::<Vec<_>>();
    let laid = Rc::new(laid);
    LAYOUTS.with(|cache| cache.borrow_mut().insert(key, laid.clone()));
    laid
}

/// The caption blocks of one chapter of the video timeline: `narration` is its narration on the
/// clock of its picture (or its estimate), later by the start of the chapter on `clock`, the
/// clock of the video. `front_end` is the front end of the language of the narration.
pub(crate) fn blocks(
    narration: &Narration,
    chapter: &VideoChapter,
    clock: &Clock,
    front_end: FrontEnd,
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
        for (range, lines) in layout(&cue.text, &words, front_end).iter() {
            let (start, end) = (time(at(range.start)), time(at(range.end)));
            out.push(Block {
                start,
                end,
                from: frame(start),
                to: frame(end),
                lines: lines.clone(),
                words: range
                    .clone()
                    .map(|k| (words[k].to_string(), timed.then(|| time(at(k)))))
                    .collect(),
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
pub(crate) fn srt(blocks: &[Block]) -> String {
    let mut out = String::new();
    for (i, block) in blocks.iter().enumerate() {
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
    use aula_mobject::text::text_width;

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
        let blocks = blocks(&n, &c, &clock, FrontEnd::British);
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
        let alone = super::blocks(&estimate, &c, &clock, FrontEnd::British);
        assert_eq!(alone.iter().map(|b| b.lines.clone()).collect::<Vec<_>>(), texts);
        assert_eq!((alone[1].start.sample, alone[1].end.sample), (140, 150));
        assert_eq!(alone[1].words[0].1, None);
    }

    /// The lines of `text` in the language of `front_end`, as one block.
    fn broken(front_end: FrontEnd, text: &str) -> Vec<String> {
        let words = aula_stage::words(text);
        let grammar: Vec<Grammar> = words.iter().map(|word| grammar(front_end, word)).collect();
        break_lines(&mut Widths::new(&words, house_normal(), LINE_EMS), &grammar, 0, words.len())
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
        let blocks = blocks(&narration(&[(text, &starts, 40)]), &c, &clock, FrontEnd::British);
        for b in &blocks {
            assert!(b.lines.len() <= 2, "{:?}", b.lines);
            for line in &b.lines {
                assert!(text_width(line, house_normal()) <= LINE_EMS, "{line}");
            }
        }
        assert!(blocks[0].lines[0].ends_with(','), "{:?}", blocks[0].lines);
    }

    #[test]
    fn the_srt_file() {
        let (c, clock) = chapter(10, 20);
        let blocks =
            blocks(&narration(&[("One, two.", &[0, 5], 20)]), &c, &clock, FrontEnd::British);
        assert_eq!(srt(&blocks), "1\n00:00:01,000 --> 00:00:03,000\nOne, two.\n\n");
        assert_eq!(srt(&[]), "");
        assert_eq!(srt_time(3725.5), "01:02:05,500");
    }
}
