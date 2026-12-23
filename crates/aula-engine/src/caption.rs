//! The captions of a video, laid out once here for the player, the export and the SRT file.
//!
//! The blocks: the written words of each cue of a chapter, in blocks that end at the end of a
//! sentence (the sentence rule of `aula_script::sentences`: "e.g." does not end one, "…" does),
//! or before a word that would not fit on two lines. A block is one or two lines
//! ([`break_lines`]). The times are on the video timeline: a block from the start of its first
//! word to the start of the word after its last (the end of the cue for the last). An estimate
//! has no word times: the speech of a cue is shared by its words.
//!
//! The picture: one caption block as the draw commands of a frame, in the pixels of the scene
//! (854×480): the engine's text and rounded rectangle, recorded and sampled as a scene is. The
//! player paints them with Canvas 2D after the frame, and the export with vello_cpu. The size
//! scales the box and its lines; it does not break them again.
//!
//! The look: the house font at the normal weight (400), whatever the weight of the body text;
//! the size small 15, medium 18 or large 24 pixels of a picture 860 pixels high, so the medium
//! text of an export is about 2 % of the height; the line height 1.35; the lines centred; the box
//! black at the opacity 0xc7 / 255, with the padding 4 by 12 and the radius 6 in the same pixels,
//! its bottom edge 8 % of the height above the bottom of the frame, inside the caption band
//! (`CAPTION_BAND`). White text or yellow text; with a mark, the other words are dimmer.
//!
//! The size on a screen: a player of any height shows the caption at the size of a player
//! [`EXPORT_HEIGHT`] (1080) CSS pixels high, which is the export's picture. So small is about
//! 18.8, medium 22.6 and large 30.1 CSS pixels, on a phone, on a desktop and in full screen. When
//! a line is wider than 90 % of a small player, the words of the block break into more lines.

use std::cell::RefCell;
use std::collections::HashMap;
use std::ops::Range;
use std::rc::Rc;

use aula_mobject::color::{BLACK, Color};
use aula_mobject::fonts::NORMAL;
use aula_mobject::shapes::rounded_rectangle;
use aula_mobject::text::{
    EM_PER_SIZE, FaceStyle, FontError, HOUSE, TextStyle, shape_text, text_styled, text_width,
};
use aula_mobject::{PIXEL_HEIGHT, PIXEL_WIDTH, SCALE};
use aula_scene::{Recording, Sampler};
use aula_stage::Clock;
use aula_stage::narration::Narration;
use aula_stage::timeline::{Time, VideoChapter};
use aula_voice_g2p::spoken::{CLAUSE, CLOSING};

use crate::bindings::aula::engine::types::Diagnostic;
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

/// The house font at the normal weight.
fn house() -> FaceStyle {
    FaceStyle { font: Some(HOUSE.to_string()), weight: Some(NORMAL), ..Default::default() }
}

/// The width in ems of `face` of the words `from..to` on one line, each line shaped once, and
/// the widest line in ems (`limit`).
pub(crate) struct Widths<'a> {
    words: &'a [&'a str],
    face: FaceStyle,
    pub(crate) limit: f64,
    known: HashMap<(usize, usize), f64>,
}

impl<'a> Widths<'a> {
    pub(crate) fn new(words: &'a [&'a str], face: FaceStyle, limit: f64) -> Self {
        Widths { words, face, limit, known: HashMap::new() }
    }
    fn width(&mut self, from: usize, to: usize) -> Result<f64, FontError> {
        if let Some(w) = self.known.get(&(from, to)) {
            return Ok(*w);
        }
        let w = text_width(&self.words[from..to].join(" "), &self.face)?;
        self.known.insert((from, to), w);
        Ok(w)
    }
    fn fits(&mut self, from: usize, to: usize) -> Result<bool, FontError> {
        Ok(self.width(from, to)? <= self.limit)
    }
    /// True when the words `from..to` fit on one line, or on two: on two when the longest first
    /// line that fits leaves a second line that fits.
    fn fit_two(&mut self, from: usize, to: usize) -> Result<bool, FontError> {
        if self.fits(from, to)? {
            return Ok(true);
        }
        let mut at = from + 1;
        while at + 1 < to && self.fits(from, at + 1)? {
            at += 1;
        }
        Ok(at < to && self.fits(from, at)? && self.fits(at, to)?)
    }
}

/// `word` with no closing marks at its end.
fn unclosed(word: &str) -> &str {
    word.trim_end_matches(|c| CLOSING.contains(c))
}

/// True when `word` is a soft break for a length split: `,`, `;` or `:`, with closing marks.
fn soft_break(word: &str) -> bool {
    unclosed(word).ends_with(|c| CLAUSE.contains(c))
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
fn break_lines(
    w: &mut Widths,
    grammar: &[Grammar],
    from: usize,
    to: usize,
) -> Result<Vec<String>, FontError> {
    let words = w.words;
    if from == to {
        return Ok(Vec::new());
    }
    if w.fits(from, to)? {
        return Ok(vec![words[from..to].join(" ")]);
    }
    let at = split(w, Some(grammar), from, to)?;
    Ok(vec![words[from..at].join(" "), words[at..to].join(" ")])
}

/// The words of `w` in lines of at most `w.limit` ems: the longest line that fits while the rest
/// does not fit on two, then two lines: the split is at the last soft break (`,`, `;`, `:`) where
/// both fit, else at the first place where both fit. A word wider than the line is a line alone.
pub(crate) fn fill_lines(w: &mut Widths) -> Result<Vec<String>, FontError> {
    let (words, to) = (w.words, w.words.len());
    let mut lines = Vec::new();
    let mut from = 0;
    while from < to {
        if w.fits(from, to)? {
            lines.push(words[from..to].join(" "));
            break;
        }
        let at = split(w, None, from, to)?;
        lines.push(words[from..at].join(" "));
        from = at;
    }
    Ok(lines)
}

/// The first word of the second line of [`break_lines`] (with a grammar) or of [`fill_lines`]
/// (with none) for the words `from..to`, which do not fit on one line; with no split where both
/// lines fit, the end of the longest first line that fits.
fn split(
    w: &mut Widths,
    grammar: Option<&[Grammar]>,
    from: usize,
    to: usize,
) -> Result<usize, FontError> {
    let words = w.words;
    let capital =
        |word: &str| word.chars().find(|c| c.is_alphanumeric()).is_some_and(char::is_uppercase);
    let dash = |word: &str| {
        let word = unclosed(word);
        word == "-" || word.ends_with(['—', '–'])
    };
    // The best split: (forbidden, rank, difference, first line) and its index.
    let mut best: Option<((bool, u8, f64, f64), usize)> = None;
    let (mut soft, mut any) = (None, None);
    for i in from + 1..to {
        if !w.fits(from, i)? || !w.fits(i, to)? {
            continue;
        }
        let Some(g) = grammar else {
            if soft_break(words[i - 1]) {
                soft = Some(i);
            } else if any.is_none() {
                any = Some(i);
            }
            continue;
        };
        let mark = soft_break(words[i - 1]) || dash(words[i - 1]);
        let names = i - 1 > from && capital(words[i - 1]) && capital(words[i]);
        let forbidden = g[i - 1].holds(mark) || (names && !mark);
        let (one, two) = (w.width(from, i)?, w.width(i, to)?);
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
    Ok(match best.map(|(_, i)| i).or(soft).or(any) {
        Some(at) => at,
        None => {
            let mut i = from + 1;
            while i < to && w.fits(from, i + 1)? {
                i += 1;
            }
            i
        }
    })
}

/// The words of one cue in caption blocks: a block ends at a sentence end, and before a word
/// that would not fit on two lines (at the last soft break when there is one).
fn group(w: &mut Widths) -> Result<Vec<std::ops::Range<usize>>, FontError> {
    let words = w.words;
    let starts = aula_script::sentences::sentence_starts(words);
    let mut blocks = Vec::new();
    let mut from = 0;
    for i in 0..words.len() {
        if i > from && starts.contains(&i) {
            blocks.push(from..i);
            from = i;
        } else if i > from && !w.fit_two(from, i + 1)? {
            let soft = (from..i).rev().find(|&k| soft_break(words[k]));
            match soft {
                Some(k) if k + 1 < i => {
                    blocks.push(from..k + 1);
                    from = k + 1;
                    if !w.fit_two(from, i + 1)? {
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
    Ok(blocks)
}

/// The blocks of the words of one cue and their lines: the words of each block, and its one or
/// two lines.
type Layout = Rc<Vec<(Range<usize>, Vec<String>)>>;

thread_local! {
    /// The layout of each cue text in each language, for the fonts of `fonts_id`: the video
    /// timeline is made again on each change of the build, and the text of most cues has not
    /// changed.
    static LAYOUTS: RefCell<(u64, HashMap<(FrontEnd, String), Layout>)> =
        RefCell::new((0, HashMap::new()));
}

/// The blocks of the words of the cue text `text` and their lines (`group`, `break_lines`), laid
/// out once for each text, language and fonts.
fn layout(
    text: &str,
    words: &[&str],
    face: &FaceStyle,
    front_end: FrontEnd,
) -> Result<Layout, Diagnostic> {
    let fonts = aula_mobject::fonts::fonts_id();
    let key = (front_end, text.to_string());
    let known = LAYOUTS.with(|cell| {
        let mut cache = cell.borrow_mut();
        if cache.0 != fonts {
            *cache = (fonts, HashMap::new());
        }
        cache.1.get(&key).cloned()
    });
    if let Some(found) = known {
        return Ok(found);
    }
    let mut widths = Widths::new(words, face.clone(), LINE_EMS);
    let ranges = group(&mut widths).map_err(crate::caption_error)?;
    let grammar: Vec<Grammar> = words.iter().map(|word| grammar(front_end, word)).collect();
    let mut laid = Vec::new();
    for range in ranges {
        let lines = break_lines(&mut widths, &grammar, range.start, range.end)
            .map_err(crate::caption_error)?;
        laid.push((range, lines));
    }
    let laid = Rc::new(laid);
    LAYOUTS.with(|cell| cell.borrow_mut().1.insert(key, laid.clone()));
    Ok(laid)
}

/// The caption blocks of one chapter of the video timeline: `narration` is its narration on the
/// clock of its picture (or its estimate), later by the start of the chapter on `clock`, the
/// clock of the video. `front_end` is the front end of the language of the narration.
pub(crate) fn blocks(
    narration: &Narration,
    chapter: &VideoChapter,
    clock: &Clock,
    front_end: FrontEnd,
) -> Result<Vec<Block>, Diagnostic> {
    let own = Clock { rate: narration.sample_rate, fps: clock.fps };
    let time = |sample: i64| {
        let sample = chapter.start.sample + clock.of(&own, sample);
        Time { sample, seconds: clock.seconds(sample) }
    };
    let (first, last) = (clock.frame(chapter.start.sample), chapter.frames.len() as i64);
    let frame = |t: Time| (clock.frame(t.sample) - first).clamp(0, last) as u32;
    let face = house();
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
        for (range, lines) in layout(&cue.text, &words, &face, front_end)?.iter() {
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
    Ok(out)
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

/// The size of a caption.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Size {
    Small,
    Medium,
    Large,
}

/// The colours of a caption.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Colors {
    WhiteOnDark,
    YellowOnDark,
}

/// The draw commands of a caption, and the outlines that they name (path id 0), as the
/// sampler's: `u32` words, a number as the bits of an `f32`.
#[derive(Debug, Default, PartialEq)]
pub(crate) struct Commands {
    pub(crate) commands: Vec<u32>,
    pub(crate) geometry: Vec<u32>,
}

const LINE_HEIGHT: f64 = 1.35;
/// The height of the picture of a desktop player, in its pixels: the sizes, the padding and the
/// radius are in these pixels.
const PLAYER_HEIGHT: f64 = 860.0;
/// The padding of the box, across and up, in pixels of the player.
const PADDING: (f64, f64) = (12.0, 4.0);
/// The radius of the corners of the box, in pixels of the player.
const RADIUS: f64 = 6.0;
const BOX_OPACITY: f64 = 0xc7 as f64 / 255.0;
/// The pixels of the player in one unit of the frame.
const PIXELS: f64 = SCALE * PLAYER_HEIGHT / PIXEL_HEIGHT as f64;
/// The height in CSS pixels of the player that shows the caption as the export draws it (the
/// sizes of [`PLAYER_HEIGHT`] in the frame). A player of another height shows it at the same CSS
/// size.
pub(crate) const EXPORT_HEIGHT: f64 = 1080.0;
/// The widest box on a small player, as a share of the width of the frame.
const WIDEST: f64 = 0.9;

/// The text and the dim words of `colors`.
fn inks(colors: Colors) -> (Color, Color) {
    match colors {
        Colors::WhiteOnDark => (Color::hex("#ffffff"), Color::hex("#b8bcc4")),
        Colors::YellowOnDark => (Color::hex("#ffe14d"), Color::hex("#b8a64a")),
    }
}

/// The caption block of `lines` (as [`blocks`] breaks them) over the frame, in `size` and
/// `colors`, for a picture `height` CSS pixels high on the screen ([`EXPORT_HEIGHT`] for the
/// export). With `mark`, the word of that index (in the order of the words of the lines) is in
/// the colour of the text and the other words are dimmer.
pub(crate) fn picture(
    lines: &[String],
    size: Size,
    colors: Colors,
    mark: Option<u32>,
    height: f64,
) -> Result<Commands, FontError> {
    let lines: Vec<&str> = lines.iter().map(|l| l.trim()).filter(|l| !l.is_empty()).collect();
    if lines.is_empty() {
        return Ok(Commands::default());
    }
    let px = match size {
        Size::Small => 15.0,
        Size::Medium => 18.0,
        Size::Large => 24.0,
    };
    // The pixels of the 860 picture per CSS pixel of the screen, as a factor of the sizes: 1 at
    // the export's height.
    let zoom = EXPORT_HEIGHT / height.max(1.0);
    // In units of the frame, y up.
    let em = px / PIXELS * zoom;
    let padding = (PADDING.0 / PIXELS * zoom, PADDING.1 / PIXELS * zoom);
    let face = house();
    let mut shaped = lines.iter().map(|l| shape_text(l, &face)).collect::<Result<Vec<_>, _>>()?;
    // On a small player, the words break into lines that fit the frame.
    let limit = (WIDEST * PIXEL_WIDTH as f64 / SCALE - 2.0 * padding.0) / em;
    let broken;
    let mut lines = lines;
    if shaped.iter().any(|s| s.width > limit) {
        let words: Vec<&str> = lines.iter().flat_map(|l| l.split_whitespace()).collect();
        broken = fill_lines(&mut Widths::new(&words, face.clone(), limit))?;
        lines = broken.iter().map(String::as_str).collect();
        shaped = lines.iter().map(|l| shape_text(l, &face)).collect::<Result<Vec<_>, _>>()?;
    }
    let widest = shaped.iter().map(|s| s.width).fold(0.0, f64::max) * em;
    let (above, below) =
        shaped.iter().fold((0.0, 0.0), |(a, b): (f64, f64), s| (a.max(s.height), b.max(s.depth)));
    let line_height = LINE_HEIGHT * em;
    let (w, h) = (widest + 2.0 * padding.0, lines.len() as f64 * line_height + 2.0 * padding.1);
    let frame = f64::from(PIXEL_HEIGHT);
    let bottom = (0.08 - 0.5) * frame / SCALE;
    let backdrop = rounded_rectangle(w, h, RADIUS / PIXELS * zoom)
        .set_fill(BLACK, BOX_OPACITY)
        .set_stroke_parts(None, Some(0.0), Some(0.0))
        .move_to([0.0, bottom + h / 2.0]);
    let (ink, dim) = inks(colors);
    let mut mobs = vec![backdrop];
    let mut index = 0;
    for (row, (line, s)) in lines.iter().zip(&shaped).enumerate() {
        let words: Vec<(usize, &str)> = line
            .char_indices()
            .filter(|&(i, c)| !c.is_whitespace() && (i == 0 || line[..i].ends_with(' ')))
            .map(|(i, _)| (i, &line[i..]))
            .collect();
        let count = words.len() as u32;
        let marked = mark.and_then(|m| m.checked_sub(index)).filter(|&m| m < count);
        let t2c = marked
            .map(|m| {
                let (at, rest) = words[m as usize];
                let chars = |end: usize| line[..end].chars().count();
                let end = at + rest.find(' ').unwrap_or(rest.len());
                vec![(format!("[{}:{}]", chars(at), chars(end)), ink)]
            })
            .unwrap_or_default();
        let base = if mark.is_some() { dim } else { ink };
        let style = TextStyle { t2c, ..TextStyle::of(face.clone()) };
        let text = text_styled(line, em / EM_PER_SIZE, base, &style)?;
        // The ink of the lines is centred in each line, on one baseline for the lines.
        let centre = bottom + h - padding.1 - (row as f64 + 0.5) * line_height;
        let baseline = centre - (above - below) / 2.0 * em;
        mobs.push(text.move_to([0.0, baseline + (s.height - s.depth) / 2.0 * em]));
        index += count;
    }
    let mut recording = Recording::oracle();
    recording.frame(&mobs);
    let scene = recording.scene_bytes([0.0, 0.0, 0.0]);
    let frame = Sampler::new(scene).expect("a recorded scene").owned_text_frame(0);
    let (commands, geometry) = aula_scene::overlay(&frame);
    Ok(Commands { commands, geometry })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::caption_words::Class;
    use aula_scene::sample::op;

    fn lines(texts: &[&str]) -> Vec<String> {
        texts.iter().map(|t| t.to_string()).collect()
    }

    fn float(w: u32) -> f64 {
        f64::from(f32::from_bits(w))
    }

    /// The FILLs of `c`: the outline word, the transform and the colour with its opacity.
    fn fills(c: &Commands) -> Vec<(usize, [f64; 6], [f64; 4])> {
        let mut out = Vec::new();
        let mut i = 0;
        while i < c.commands.len() {
            let f = &c.commands[i..];
            assert_eq!(f[1], 0, "every outline is in the geometry of the overlay");
            if f[0] == op::FILL {
                let n = |k: usize| float(f[k]);
                out.push((
                    f[2] as usize,
                    [n(3), n(4), n(5), n(6), n(7), n(8)],
                    [n(9), n(10), n(11), n(12)],
                ));
            }
            i += if f[0] == op::FILL { 13 } else { 15 };
        }
        out
    }

    /// The x and y of the points of the outline at `at`, under the transform `m`.
    fn points(c: &Commands, at: usize, m: [f64; 6]) -> Vec<(f64, f64)> {
        let g = &c.geometry;
        let mut out = Vec::new();
        let mut i = at + 1;
        for _ in 0..g[at] {
            let n = g[i] as usize;
            out.extend((0..n).map(|k| {
                let (x, y) = (float(g[i + 2 + 2 * k]), float(g[i + 3 + 2 * k]));
                (m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5])
            }));
            i += 2 + 2 * n;
        }
        out
    }

    /// The left, top, right and bottom of the points of the FILL `f`.
    fn bounds(c: &Commands, f: &(usize, [f64; 6], [f64; 4])) -> [f64; 4] {
        points(c, f.0, f.1)
            .iter()
            .fold([f64::MAX, f64::MAX, f64::MIN, f64::MIN], |[l, t, r, b], &(x, y)| {
                [l.min(x), t.min(y), r.max(x), b.max(y)]
            })
    }

    fn near(a: f64, b: f64) -> bool {
        (a - b).abs() < 0.05
    }

    /// `px` pixels of the desktop player in pixels of the scene.
    fn player(px: f64) -> f64 {
        px * 480.0 / 860.0
    }

    #[test]
    fn one_rounded_box_centred_above_the_bottom_with_the_lines_in_it() {
        let c = picture(
            &lines(&["A square", "with sides of one."]),
            Size::Medium,
            Colors::WhiteOnDark,
            None,
            EXPORT_HEIGHT,
        )
        .unwrap();
        let f = fills(&c);
        // The box, then a fill for each glyph.
        assert_eq!(f.len(), 1 + "Asquarewithsidesofone.".len());
        assert!(near(f[0].2[3], 0xc7 as f64 / 255.0) && f[0].2[..3] == [0.0; 3]);
        let [left, top, right, bottom] = bounds(&c, &f[0]);
        // Centred, its bottom 8 % of 480 above the bottom, two line boxes and the padding high.
        assert!(near(left + right, 854.0), "{left} {right}");
        assert!(near(bottom, 480.0 - 38.4), "{bottom}");
        assert!(near(bottom - top, player(2.0 * 1.35 * 18.0 + 8.0)), "{top} {bottom}");
        for glyph in &f[1..] {
            let [l, t, r, b] = bounds(&c, glyph);
            assert!(l > left && r < right && t > top && b < bottom);
            assert_eq!(glyph.2, [1.0, 1.0, 1.0, 1.0]);
        }
        // The two lines on two baselines, a line height apart: "A" and "w" sit on them.
        let (a, w) = (bounds(&c, &f[1]), bounds(&c, &f[8]));
        assert!(near(w[3] - a[3], player(1.35 * 18.0)), "{a:?} {w:?}");
    }

    #[test]
    fn the_size_the_colours_and_the_mark_of_the_spoken_word() {
        let height = |size| {
            let c = picture(&lines(&["One line."]), size, Colors::WhiteOnDark, None, EXPORT_HEIGHT)
                .unwrap();
            let [_, top, _, bottom] = bounds(&c, &fills(&c)[0]);
            bottom - top
        };
        assert!(near(height(Size::Small), player(1.35 * 15.0 + 8.0)));
        assert!(near(height(Size::Large), player(1.35 * 24.0 + 8.0)));
        let c = picture(
            &lines(&["One two three."]),
            Size::Medium,
            Colors::YellowOnDark,
            Some(1),
            EXPORT_HEIGHT,
        )
        .unwrap();
        let colors: Vec<[f64; 3]> =
            fills(&c)[1..].iter().map(|(_, _, c)| [c[0], c[1], c[2]]).collect();
        let is = |a: [f64; 3], b: Color| {
            a.iter().zip([b.r, b.g, b.b]).all(|(x, y)| (x - y).abs() < 1e-3)
        };
        let (ink, dim) = inks(Colors::YellowOnDark);
        // "One" dim, "two" in the ink, "three." dim.
        assert!(colors[..3].iter().all(|&c| is(c, dim)));
        assert!(colors[3..6].iter().all(|&c| is(c, ink)));
        assert!(colors[6..].iter().all(|&c| is(c, dim)));
        // No text, no commands.
        assert_eq!(
            picture(&[], Size::Medium, Colors::WhiteOnDark, None, EXPORT_HEIGHT).unwrap(),
            Commands::default()
        );
    }

    #[test]
    fn the_normal_weight_whatever_the_weight_of_the_body() {
        use aula_mobject::fonts::{Defaults, RoleFont, set_fonts};
        let draw = || {
            picture(&lines(&["One line."]), Size::Medium, Colors::WhiteOnDark, None, EXPORT_HEIGHT)
        };
        let normal = draw().unwrap();
        let body = RoleFont { family: HOUSE.to_string(), weight: 700 };
        set_fonts(vec![], Defaults { body, ..Defaults::default() });
        let heavy = draw();
        set_fonts(vec![], Defaults::default());
        assert_eq!(heavy.unwrap(), normal);
    }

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
        let blocks = blocks(&n, &c, &clock, FrontEnd::British).unwrap();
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
        let alone = super::blocks(&estimate, &c, &clock, FrontEnd::British).unwrap();
        assert_eq!(alone.iter().map(|b| b.lines.clone()).collect::<Vec<_>>(), texts);
        assert_eq!((alone[1].start.sample, alone[1].end.sample), (140, 150));
        assert_eq!(alone[1].words[0].1, None);
    }

    /// The lines of `text` in the language of `front_end`, as one block.
    fn broken(front_end: FrontEnd, text: &str) -> Vec<String> {
        let words = aula_stage::words(text);
        let grammar: Vec<Grammar> = words.iter().map(|word| grammar(front_end, word)).collect();
        break_lines(&mut Widths::new(&words, house(), LINE_EMS), &grammar, 0, words.len()).unwrap()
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
    fn lines_with_no_grammar_break_at_the_first_fit() {
        let words = aula_stage::words("A square with sides of one unit has an area of one.");
        assert_eq!(
            fill_lines(&mut Widths::new(&words, house(), LINE_EMS)).unwrap(),
            ["A square", "with sides of one unit has an area of one."]
        );
    }

    #[test]
    fn a_long_sentence_is_in_blocks_of_two_lines_that_fit_and_break_at_a_comma() {
        let text = "The first part of this sentence is long, and the second part of it is long too, and then it goes on with more words for a third line";
        let starts: Vec<i64> = (0..aula_stage::words(text).len() as i64).collect();
        let (c, clock) = chapter(0, 40);
        let blocks =
            blocks(&narration(&[(text, &starts, 40)]), &c, &clock, FrontEnd::British).unwrap();
        for b in &blocks {
            assert!(b.lines.len() <= 2, "{:?}", b.lines);
            for line in &b.lines {
                assert!(shape_text(line, &house()).unwrap().width <= LINE_EMS, "{line}");
            }
        }
        assert!(blocks[0].lines[0].ends_with(','), "{:?}", blocks[0].lines);
    }

    #[test]
    fn the_box_of_two_long_lines_at_the_large_size_is_in_the_caption_band_and_the_frame() {
        // Two lines as wide as a line can be: the large size scales them, and breaks nothing.
        let mut line: Vec<&str> = Vec::new();
        loop {
            line.push("mmmmmmmmmm");
            if shape_text(&line.join(" "), &house()).unwrap().width > LINE_EMS {
                line.pop();
                break;
            }
        }
        let two = vec![line.join(" "), line.join(" ")];
        let c = picture(&two, Size::Large, Colors::WhiteOnDark, None, EXPORT_HEIGHT).unwrap();
        let f = fills(&c);
        let [left, top, right, bottom] = bounds(&c, &f[0]);
        let band = 480.0 - aula_mobject::CAPTION_BAND * SCALE;
        assert!(top >= band && bottom <= 480.0, "{top} {bottom}");
        assert!(left >= 0.0 && right <= 854.0);
        let baselines: std::collections::BTreeSet<i64> =
            f[1..].iter().map(|g| bounds(&c, g)[3].round() as i64).collect();
        assert_eq!(baselines.len(), 2, "two lines, not more");
    }

    #[test]
    fn the_text_has_the_same_css_size_on_a_phone_and_in_full_screen() {
        // The height of a line in CSS pixels: the scene pixels of the box times the CSS pixels
        // of one scene pixel at that player height. At 1080 it is today's size of a 1080 player.
        let one = lines(&["One line."]);
        let css = |height: f64| {
            let c = picture(&one, Size::Medium, Colors::WhiteOnDark, None, height).unwrap();
            let [_, top, _, bottom] = bounds(&c, &fills(&c)[0]);
            (bottom - top) * height / 480.0
        };
        let reference = 1.35 * 18.0 * 1080.0 / 860.0 + 8.0 * 1080.0 / 860.0;
        for height in [300.0, 860.0, 1080.0, 2160.0] {
            assert!((css(height) - reference).abs() < 0.05, "{height}: {}", css(height));
        }
    }

    #[test]
    fn on_a_small_player_the_words_break_into_lines_that_fit_the_frame() {
        let long = lines(&["The sun spreads through the quiet shade of the row", "and waits."]);
        let c = picture(&long, Size::Large, Colors::WhiteOnDark, None, 300.0).unwrap();
        let f = fills(&c);
        let [left, _, right, _] = bounds(&c, &f[0]);
        assert!(left >= 0.05 * 854.0 - 0.5 && right <= 0.95 * 854.0 + 0.5, "{left} {right}");
        let baselines: std::collections::BTreeSet<i64> =
            f[1..].iter().map(|g| bounds(&c, g)[3].round() as i64).collect();
        assert!(baselines.len() > 2, "{baselines:?}");
    }

    #[test]
    fn the_srt_file() {
        let (c, clock) = chapter(10, 20);
        let blocks =
            blocks(&narration(&[("One, two.", &[0, 5], 20)]), &c, &clock, FrontEnd::British)
                .unwrap();
        assert_eq!(srt(&blocks), "1\n00:00:01,000 --> 00:00:03,000\nOne, two.\n\n");
        assert_eq!(srt(&[]), "");
        assert_eq!(srt_time(3725.5), "01:02:05,500");
    }
}
