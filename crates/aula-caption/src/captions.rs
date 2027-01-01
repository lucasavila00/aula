//! The captions of a video, laid out once here.
//!
//! The blocks: the written words of each cue of a chapter, in blocks that end at the end of a
//! sentence (the sentence rule of `aula_script::sentences`: "e.g." does not end one, "…" does),
//! or before a word that would not fit on two lines. A block is one or two lines
//! (`first_line`). The times are on the video timeline: a block from the start of its first
//! word to the start of the word after its last (the end of the cue for the last). An estimate
//! has no word times: the speech of a cue is shared by its words.
//!
//! The words of the blocks are shaped here ([`shape`]), and [`crate::picture`] draws a block from that.

use std::cell::RefCell;
use std::collections::HashMap;
use std::ops::Range;
use std::rc::Rc;

use aula_mobject::fonts::house_normal;
use aula_timing::Clock;
use aula_timing::narration::Narration;
use aula_timing::timeline::{ChapterTimeline, Time, Video, VideoChapter, video};

use crate::words::{Outlines, Span, Word, longest, shape, width};

/// The widest line of a caption block, in ems of the house font: about 42 characters.
const LINE_EMS: f64 = 21.0;

/// One caption block: its start and end on the video timeline, its one or two lines, and each
/// written word with the start of its speech (none in an estimate).
#[derive(Clone, Debug, PartialEq)]
pub struct Block {
    /// Where it starts.
    pub start: Time,
    /// Where it ends.
    pub end: Time,
    /// Its one or two lines.
    pub lines: Vec<String>,
    /// The shape of its lines: numbers that only [`crate::picture`] reads.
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
    /// The outlines of the glyphs of the captions, each one time: numbers that only
    /// [`crate::picture`] reads.
    pub outlines: Vec<i32>,
}

/// The timeline of a video of `chapters` at `fps` video frames a second, with its captions.
#[must_use]
pub fn captioned(chapters: &[ChapterTimeline], fps: f64) -> CaptionedVideo {
    let video = video(chapters, fps);
    let mut outlines = Outlines::default();
    let of = |(chapter, place): (&ChapterTimeline, &VideoChapter)| {
        blocks(&chapter.narration, place, &video.clock, &mut outlines)
    };
    let captions = chapters.iter().zip(&video.chapters).map(of).collect();
    CaptionedVideo { video, captions, outlines: outlines.into_numbers() }
}

/// The number of words of the first line of `words`: all of them when they fit on one line, else
/// the longest line that fits, so that the rest fits on one line when it does. The width decides;
/// it does not guess at the meaning of a word.
fn first_line(spans: &[Span]) -> usize {
    longest(spans, LINE_EMS)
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
    /// The layout of each cue text: the video timeline is made again on each change of the
    /// build, and the text of most cues has not changed.
    static LAYOUTS: RefCell<HashMap<String, Layout>> = RefCell::new(HashMap::new());
}

/// The blocks of the words of the cue text `text` and their lines (`group`, `first_line`), laid
/// out once for each text.
fn layout(text: &str, words: &[&str]) -> Layout {
    if let Some(found) = LAYOUTS.with(|cache| cache.borrow().get(text).cloned()) {
        return found;
    }
    let shaped = shape(words, house_normal());
    let spans: Vec<Span> = shaped.iter().map(|word| word.span).collect();
    let lines = |block: Range<usize>| {
        let one = first_line(&spans[block.clone()]);
        let at = block.start + one;
        let lines = [block.start..at, at..block.end];
        lines.into_iter().filter(|line| !line.is_empty()).collect()
    };
    let blocks = group(words, &spans).into_iter().map(lines).collect();
    let laid = Rc::new((shaped, blocks));
    LAYOUTS.with(|cache| cache.borrow_mut().insert(text.to_string(), laid.clone()));
    laid
}

/// The caption blocks of one chapter of the video timeline: `narration` is its narration on the
/// clock of its picture (or its estimate), later by the start of the chapter on `clock`, the
/// clock of the video. The outlines of the glyphs go in `outlines`.
fn blocks(
    narration: &Narration,
    chapter: &VideoChapter,
    clock: &Clock,
    outlines: &mut Outlines,
) -> Vec<Block> {
    let own = Clock { rate: narration.sample_rate, fps: clock.fps };
    let time = |sample: i64| {
        let sample = chapter.start.sample + clock.of(&own, sample);
        Time { sample, seconds: clock.seconds(sample) }
    };
    let mut out: Vec<Block> = Vec::new();
    for cue in &narration.cues {
        let words = aula_timing::words(&cue.text);
        let n = words.len() as i64;
        // The start of each word: its time, or in an estimate the speech shared by the words.
        let timed = cue.words.len() == words.len();
        let at = |k: usize| match cue.words.get(k) {
            Some(word) if timed => word.start,
            _ if k as i64 >= n => cue.end,
            _ => cue.speech_start + (cue.end - cue.speech_start) * k as i64 / n,
        };
        let laid = layout(&cue.text, &words);
        let (shaped, blocks) = &*laid;
        for lines in blocks {
            let range = lines[0].start..lines[lines.len() - 1].end;
            let (start, end) = (time(at(range.start)), time(at(range.end)));
            out.push(Block {
                start,
                end,
                lines: lines.iter().map(|line| words[line.clone()].join(" ")).collect(),
                shape: outlines
                    .block(&lines.iter().map(|line| &shaped[line.clone()]).collect::<Vec<_>>()),
                words: range.map(|k| (words[k].to_string(), timed.then(|| time(at(k))))).collect(),
            });
        }
    }
    // An earlier block ends where the next starts when they would overlap.
    for i in 1..out.len() {
        let next = out[i].start;
        let current = &mut out[i - 1];
        if current.end.sample > next.sample {
            current.end = if current.start.sample > next.sample { current.start } else { next };
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The narration of the cues (text, word starts, end) at 10 samples a second.
    fn narration(cues: &[(&str, &[i64], i64)]) -> Narration {
        use aula_timing::narration::{Cue, Word};
        Narration {
            sample_rate: 10.0,
            end: cues.last().map_or(0, |c| c.2),
            cues: cues
                .iter()
                .map(|(text, starts, end)| Cue {
                    text: text.to_string(),
                    speech_start: starts.first().copied().unwrap_or(0),
                    end: *end,
                    words: aula_timing::words(text)
                        .iter()
                        .zip(*starts)
                        .map(|(w, s)| Word { text: w.to_string(), start: *s })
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
        let blocks = blocks(&n, &c, &clock, &mut Outlines::default());
        let texts: Vec<Vec<String>> = blocks.iter().map(|b| b.lines.clone()).collect();
        assert_eq!(texts, [vec!["Some, e.g. the ones."], vec!["Wait…"], vec!["Now."]]);
        // On the video timeline, later by the start of the chapter.
        assert_eq!((blocks[0].start.sample, blocks[0].end.sample), (100, 140));
        assert_eq!((blocks[2].start.seconds, blocks[2].end.seconds), (15.0, 17.0));
        assert_eq!(blocks[1].words[0].0, "Wait…");
        assert_eq!(blocks[1].words[0].1.map(|t| t.sample), Some(140));
        // An estimate has no word times: the same lines, the speech shared by the words.
        let estimate = narration(&[("Some, e.g. the ones. Wait… Now.", &[], 60)]);
        let alone = super::blocks(&estimate, &c, &clock, &mut Outlines::default());
        assert_eq!(alone.iter().map(|b| b.lines.clone()).collect::<Vec<_>>(), texts);
        assert_eq!((alone[1].start.sample, alone[1].end.sample), (140, 150));
        assert_eq!(alone[1].words[0].1, None);
    }

    /// The widths of `words`.
    fn spans(words: &[&str]) -> Vec<Span> {
        shape(words, house_normal()).iter().map(|word| word.span).collect()
    }

    #[test]
    fn a_line_breaks_at_the_longest_line_that_fits() {
        // The width decides where a line ends, not a guess at a word's meaning.
        let text = "La suma de los ángulos es siempre ciento ochenta grados.";
        let chapter = ChapterTimeline {
            clock: Clock { rate: 10.0, fps: 10.0 },
            samples: 80,
            frames: 80,
            narration: narration(&[(text, &[], 80)]),
            cues: vec![],
            clips: vec![],
            moves: vec![],
            lights: vec![],
        };
        let video = captioned(&[chapter], 10.0);
        let words = aula_timing::words(text);
        let spans = spans(&words);
        let at = longest(&spans, LINE_EMS);
        assert!(at > 0 && at < words.len());
        let expected = vec![words[..at].join(" "), words[at..].join(" ")];
        assert_eq!(video.captions[0][0].lines, expected);
    }

    #[test]
    fn a_long_sentence_is_in_blocks_of_two_lines_that_fit_and_break_at_a_comma() {
        let text = "The first part of this sentence is long, and the second part of it is long too, and then it goes on with more words for a third line";
        let starts: Vec<i64> = (0..aula_timing::words(text).len() as i64).collect();
        let (c, clock) = chapter(0, 40);
        let blocks =
            blocks(&narration(&[(text, &starts, 40)]), &c, &clock, &mut Outlines::default());
        for b in &blocks {
            assert!(b.lines.len() <= 2, "{:?}", b.lines);
            for line in &b.lines {
                assert!(fits(&spans(&aula_timing::words(line))), "{line}");
            }
        }
        assert!(blocks[0].words.last().unwrap().0.ends_with(','), "{:?}", blocks[0].lines);
    }
}
