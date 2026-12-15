//! The captions of a video, laid out once here for the player, the export and the SRT file.
//!
//! The blocks: the written words of each cue of a chapter's narration, in blocks that end at the
//! end of a sentence (the sentence rule of `aula_script::sentences`: "e.g." does not end one, "…"
//! does), or before a word that would not fit on two lines. A block is one or two lines, broken
//! where the lines fit [`LINE_EMS`] ems of the house font (measured with the engine's fonts), at
//! the last `,`, `;` or `:` when there is one. The times: a block from the start of its first
//! word to the start of the word after its last (the end of the cue for the last), and an earlier
//! block ends 1 ms before the next when they would overlap.
//!
//! The picture: one caption block as draw commands over the frame, in the pixels of the scene
//! (854×480), in the format of the sampler's commands. The player paints them with Canvas 2D
//! after the frame, and the export with vello_cpu, as each paints a frame. Each is one FILL with
//! path id 0: the rounded box, then one FILL for each word, so a word can show in the colour of
//! the spoken word. The size setting scales the box and its lines; it does not break them again.
//!
//! The look: the house font; the size small 15, medium 18 or large 24 pixels; the line height
//! 1.35; the lines centred; the box black at the opacity 0xc7 / 255, with the padding 4 by 12 and
//! the radius 6, its bottom edge 8 % of the height (16 pixels at least) above the bottom of the
//! frame, inside the caption band (`CAPTION_BAND`). White text or yellow text; with a mark, the
//! other words are dimmer.

use aula_mobject::text::{FaceStyle, FontError, HOUSE, line_metrics, shape_text};
use aula_mobject::{PIXEL_HEIGHT, PIXEL_WIDTH};
use aula_stage::narration::Narration;

/// The widest line of a caption block, in ems of the house font: about 42 characters.
pub(crate) const LINE_EMS: f64 = 21.0;

/// One caption block: its start and end in seconds, its one or two lines, and each written word
/// with the start of its speech.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Block {
    pub(crate) start: f64,
    pub(crate) end: f64,
    pub(crate) lines: Vec<String>,
    pub(crate) words: Vec<(String, f64)>,
}

/// The house font.
fn house() -> FaceStyle {
    FaceStyle { font: Some(HOUSE.to_string()), ..Default::default() }
}

/// Measures words in ems of the house font, each word once.
struct Measure {
    face: FaceStyle,
    space: f64,
    widths: std::cell::RefCell<std::collections::HashMap<String, f64>>,
}

impl Measure {
    fn new() -> Result<Self, FontError> {
        let face = house();
        let space = shape_text("a a", &face)?.width - 2.0 * shape_text("a", &face)?.width;
        Ok(Measure { face, space, widths: Default::default() })
    }
    fn word(&self, word: &str) -> Result<f64, FontError> {
        if let Some(width) = self.widths.borrow().get(word) {
            return Ok(*width);
        }
        let width = shape_text(word, &self.face)?.width;
        self.widths.borrow_mut().insert(word.to_string(), width);
        Ok(width)
    }
    /// The width of `words` on one line, with a space between two.
    fn line(&self, words: &[&str]) -> Result<f64, FontError> {
        let mut sum = 0.0;
        for (i, w) in words.iter().enumerate() {
            sum += self.word(w)? + if i > 0 { self.space } else { 0.0 };
        }
        Ok(sum)
    }
    fn fits_one(&self, words: &[&str]) -> Result<bool, FontError> {
        Ok(self.line(words)? <= LINE_EMS)
    }
    /// True when `words` fit on one line, or on two.
    fn fits(&self, words: &[&str]) -> Result<bool, FontError> {
        if self.fits_one(words)? {
            return Ok(true);
        }
        for i in 1..words.len() {
            if self.fits_one(&words[..i])? && self.fits_one(&words[i..])? {
                return Ok(true);
            }
        }
        Ok(false)
    }
    /// `words` as one or two lines: the last soft break (`,`, `;`, `:`) where both lines fit,
    /// else the first place where both fit, else as many words as fit on the first line.
    fn wrap(&self, words: &[&str]) -> Result<Vec<String>, FontError> {
        if words.is_empty() {
            return Ok(Vec::new());
        }
        if self.fits_one(words)? {
            return Ok(vec![words.join(" ")]);
        }
        let (mut soft, mut any) = (None, None);
        for i in 1..words.len() {
            if !self.fits_one(&words[..i])? || !self.fits_one(&words[i..])? {
                continue;
            }
            if soft_break(words[i - 1]) {
                soft = Some(i);
            } else if any.is_none() {
                any = Some(i);
            }
        }
        let at = match soft.or(any) {
            Some(at) => at,
            None => {
                let mut i = 1;
                while i < words.len() && self.fits_one(&words[..=i])? {
                    i += 1;
                }
                i
            }
        };
        Ok(vec![words[..at].join(" "), words[at..].join(" ")])
    }
}

/// The marks that can close a clause after its mark.
const CLOSING: &[char] = &['"', '”', '’', '\'', ')', ']', '»'];

/// True when `word` is a soft break for a length split: `,`, `;` or `:`, with closing marks.
fn soft_break(word: &str) -> bool {
    word.trim_end_matches(CLOSING).ends_with([',', ';', ':'])
}

/// The words of one cue in caption blocks (indices into `words`): a block ends at a sentence
/// end, and before a word that would not fit on two lines (at the last soft break when there
/// is one).
fn group(words: &[&str], measure: &Measure) -> Result<Vec<std::ops::Range<usize>>, FontError> {
    let starts = aula_script::sentences::sentence_starts(words);
    let mut blocks = Vec::new();
    let mut from = 0;
    for i in 0..words.len() {
        if i > from && starts.contains(&i) {
            blocks.push(from..i);
            from = i;
        } else if i > from && !measure.fits(&words[from..=i])? {
            let soft = (from..i).rev().find(|&k| soft_break(words[k]));
            match soft {
                Some(k) if k + 1 < i => {
                    blocks.push(from..k + 1);
                    from = k + 1;
                    if !measure.fits(&words[from..=i])? {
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

/// The caption blocks of `texts` (the texts of the cues of a chapter) with no times, before any
/// speech: the same lines and words as [`chapter`] gives for a narration of the same cues.
pub(crate) fn texts(texts: &[String]) -> Result<Vec<(Vec<String>, Vec<String>)>, FontError> {
    let measure = Measure::new()?;
    let mut out = Vec::new();
    for text in texts {
        let words = aula_stage::words(text);
        for range in group(&words, &measure)? {
            let block = &words[range];
            out.push((measure.wrap(block)?, block.iter().map(|w| w.to_string()).collect()));
        }
    }
    Ok(out)
}

/// The caption blocks of the narration of a chapter (its waits in it), in seconds of the
/// chapter, later by `offset` seconds.
fn chapter_at(
    narration: &Narration,
    offset: f64,
    measure: &Measure,
) -> Result<Vec<Block>, FontError> {
    let rate = narration.sample_rate;
    let mut out: Vec<Block> = Vec::new();
    if rate <= 0.0 {
        return Ok(out);
    }
    for cue in &narration.cues {
        let texts: Vec<&str> = cue.words.iter().map(|w| w.text.as_str()).collect();
        let start = |k: usize| offset + cue.words[k].start_frame as f64 / rate;
        let end = |k: usize| {
            offset + cue.words.get(k + 1).map_or(cue.end_frame, |w| w.start_frame) as f64 / rate
        };
        for range in group(&texts, measure)? {
            out.push(Block {
                start: start(range.start),
                end: end(range.end - 1),
                lines: measure.wrap(&texts[range.clone()])?,
                words: range.map(|k| (texts[k].to_string(), start(k))).collect(),
            });
        }
    }
    // An earlier block ends 1 ms before the next when they would overlap.
    for i in 1..out.len() {
        let next = out[i].start;
        let current = &mut out[i - 1];
        if current.end > next {
            current.end = current.start.max(next - 0.001);
        }
    }
    Ok(out)
}

/// The caption blocks of the narration of a chapter (its waits in it), in seconds of the chapter.
pub(crate) fn chapter(narration: &Narration) -> Result<Vec<Block>, FontError> {
    chapter_at(narration, 0.0, &Measure::new()?)
}

/// The caption blocks of a whole video from the narrations of its chapters (their waits in
/// them), in seconds of the video: chapter `i` starts where the chapters before it end.
pub(crate) fn video(narrations: &[Narration]) -> Result<Vec<Block>, FontError> {
    let measure = Measure::new()?;
    let mut out = Vec::new();
    let mut offset = 0.0;
    for narration in narrations {
        out.extend(chapter_at(narration, offset, &measure)?);
        offset += narration.seconds();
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
        let (from, to) = (srt_time(block.start), srt_time(block.end));
        out.push_str(&format!("{}\n{from} --> {to}\n{}\n", i + 1, block.lines.join("\n")));
    }
    if !out.is_empty() {
        out.push('\n');
    }
    out
}

/// The ISO 639-2 code of the language of the BCP 47 tag `tag` (three letters, as the subtitle
/// track of an MP4 needs; the bibliographic code that ffmpeg writes, `fre`, `ger`, `chi`), or
/// none for a language that is not in the table.
pub(crate) fn iso639(tag: &str) -> Option<&'static str> {
    let primary = tag.split('-').next().unwrap_or("").to_ascii_lowercase();
    Some(match primary.as_str() {
        "de" => "ger",
        "en" => "eng",
        "es" => "spa",
        "fr" => "fre",
        "hi" => "hin",
        "it" => "ita",
        "ja" => "jpn",
        "pt" => "por",
        "zh" => "chi",
        _ => return None,
    })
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

const FILL: u32 = 1;
const LINE_HEIGHT: f64 = 1.35;
const PADDING: (f64, f64) = (12.0, 4.0);
const RADIUS: f64 = 6.0;
const BOX: [f64; 4] = [0.0, 0.0, 0.0, 0xc7 as f64 / 255.0];
/// The circle's handle of a quarter arc as a cubic.
const KAPPA: f64 = 0.552_284_749_830_793_6;

fn rgb(hex: u32) -> [f64; 3] {
    [hex >> 16, hex >> 8, hex].map(|c| f64::from(c & 0xff) / 255.0)
}

/// The text and the dim words of `colors`.
fn inks(colors: Colors) -> ([f64; 3], [f64; 3]) {
    match colors {
        Colors::WhiteOnDark => (rgb(0xffffff), rgb(0xb8bcc4)),
        Colors::YellowOnDark => (rgb(0xffe14d), rgb(0xb8a64a)),
    }
}

/// The outlines of an SVG path of `shape_text` (`M x y`, `C x y x y x y`, `Z`) as one outline of
/// the commands: the number of paths, then for each its number of points, 1 when closed, and
/// the points.
fn outline(glyphs: &[String], out: &mut Vec<u32>) {
    let mut paths: Vec<(bool, Vec<f32>)> = Vec::new();
    for glyph in glyphs {
        let mut numbers = String::new();
        let flush = |numbers: &mut String, paths: &mut Vec<(bool, Vec<f32>)>| {
            if let Some((_, points)) = paths.last_mut() {
                points.extend(numbers.split_whitespace().filter_map(|n| n.parse::<f32>().ok()));
            }
            numbers.clear();
        };
        for c in glyph.chars() {
            match c {
                'M' => {
                    flush(&mut numbers, &mut paths);
                    paths.push((false, Vec::new()));
                }
                'C' => {
                    flush(&mut numbers, &mut paths);
                    numbers.push(' ');
                }
                'Z' => {
                    flush(&mut numbers, &mut paths);
                    if let Some(last) = paths.last_mut() {
                        last.0 = true;
                    }
                }
                c => numbers.push(c),
            }
        }
        flush(&mut numbers, &mut paths);
    }
    out.push(paths.len() as u32);
    for (closed, points) in paths {
        out.push((points.len() / 2) as u32);
        out.push(u32::from(closed));
        out.extend(points.iter().map(|p| p.to_bits()));
    }
}

/// A rounded rectangle from (`x0`, `y0`) to (`x1`, `y1`) with corners of radius `r`, as one
/// outline (y down).
fn rounded(x0: f64, y0: f64, x1: f64, y1: f64, r: f64, out: &mut Vec<u32>) {
    let k = r * (1.0 - KAPPA);
    let points = [
        (x0 + r, y0),
        (x1 - r, y0),
        (x1 - r, y0),
        (x1 - r, y0),
        (x1 - k, y0),
        (x1, y0 + k),
        (x1, y0 + r),
        (x1, y1 - r),
        (x1, y1 - r),
        (x1, y1 - r),
        (x1, y1 - k),
        (x1 - k, y1),
        (x1 - r, y1),
        (x0 + r, y1),
        (x0 + r, y1),
        (x0 + r, y1),
        (x0 + k, y1),
        (x0, y1 - k),
        (x0, y1 - r),
        (x0, y0 + r),
        (x0, y0 + r),
        (x0, y0 + r),
        (x0, y0 + k),
        (x0 + k, y0),
        (x0 + r, y0),
    ];
    out.extend([1, points.len() as u32, 1]);
    for (x, y) in points {
        out.extend([(x as f32).to_bits(), (y as f32).to_bits()]);
    }
}

/// One FILL of the outline at `at` with the transform `m` in `color` at `opacity`.
fn fill(out: &mut Vec<u32>, at: usize, m: [f64; 6], color: [f64; 3], opacity: f64) {
    out.extend([FILL, 0, at as u32]);
    out.extend(m.iter().chain(&color).chain([&opacity]).map(|x| (*x as f32).to_bits()));
}

/// The caption block of `lines` (as [`chapter`] breaks them) over the frame, in `size` and
/// `colors`. With `mark`, the word of that index (in the order of the words of the lines) is in
/// the colour of the text and the other words are dimmer.
pub(crate) fn caption(
    lines: &[String],
    size: Size,
    colors: Colors,
    mark: Option<u32>,
) -> Result<Commands, FontError> {
    let mut out = Commands::default();
    let lines: Vec<Vec<&str>> = lines
        .iter()
        .map(|l| l.split_whitespace().collect::<Vec<_>>())
        .filter(|l| !l.is_empty())
        .collect();
    if lines.is_empty() {
        return Ok(out);
    }
    let px = match size {
        Size::Small => 15.0,
        Size::Medium => 18.0,
        Size::Large => 24.0,
    };
    let (w, h) = (f64::from(PIXEL_WIDTH), f64::from(PIXEL_HEIGHT));
    let measure = Measure::new()?;
    let (ascent, descent) = line_metrics(&measure.face)?;
    let line_height = LINE_HEIGHT * px;
    let widths =
        lines.iter().map(|l| Ok(measure.line(l)? * px)).collect::<Result<Vec<_>, FontError>>()?;
    let widest = widths.iter().copied().fold(0.0, f64::max);
    let (box_w, box_h) =
        (widest + 2.0 * PADDING.0, lines.len() as f64 * line_height + 2.0 * PADDING.1);
    let bottom = h - (0.08 * h).max(16.0);
    let (x0, y0) = ((w - box_w) / 2.0, bottom - box_h);
    rounded(x0, y0, x0 + box_w, bottom, RADIUS, &mut out.geometry);
    fill(&mut out.commands, 0, [1.0, 0.0, 0.0, 1.0, 0.0, 0.0], [BOX[0], BOX[1], BOX[2]], BOX[3]);
    let (ink, dim) = inks(colors);
    // The content box of the font (ascent + descent) is centred in each line box.
    let lead = (line_height - (ascent + descent) * px) / 2.0;
    let mut index = 0;
    for (row, (line, width)) in lines.iter().zip(&widths).enumerate() {
        let mut pen = (w - width) / 2.0;
        let baseline = y0 + PADDING.1 + row as f64 * line_height + lead + ascent * px;
        for word in line {
            let shaped = shape_text(word, &measure.face)?;
            let at = out.geometry.len();
            outline(&shaped.glyphs, &mut out.geometry);
            let color = if mark.is_none_or(|m| m == index) { ink } else { dim };
            fill(&mut out.commands, at, [px, 0.0, 0.0, -px, pen, baseline], color, 1.0);
            pen += (shaped.width + measure.space) * px;
            index += 1;
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lines(texts: &[&str]) -> Vec<String> {
        texts.iter().map(|t| t.to_string()).collect()
    }

    fn float(w: u32) -> f64 {
        f64::from(f32::from_bits(w))
    }

    /// The FILLs of `c`: the outline word, the transform and the colour with its opacity.
    fn fills(c: &Commands) -> Vec<(usize, [f64; 6], [f64; 4])> {
        c.commands
            .chunks(13)
            .map(|f| {
                assert_eq!((f[0], f[1]), (FILL, 0));
                let n = |k: usize| float(f[k]);
                (f[2] as usize, [n(3), n(4), n(5), n(6), n(7), n(8)], [n(9), n(10), n(11), n(12)])
            })
            .collect()
    }

    /// The x and y of the points of the outline at `at`.
    fn points(c: &Commands, at: usize) -> Vec<(f64, f64)> {
        let g = &c.geometry;
        let mut out = Vec::new();
        let mut i = at + 1;
        for _ in 0..g[at] {
            let n = g[i] as usize;
            out.extend((0..n).map(|k| (float(g[i + 2 + 2 * k]), float(g[i + 3 + 2 * k]))));
            i += 2 + 2 * n;
        }
        out
    }

    #[test]
    fn one_rounded_box_centred_above_the_bottom_with_a_fill_for_each_word() {
        let c = caption(
            &lines(&["A square", "with sides of one."]),
            Size::Medium,
            Colors::WhiteOnDark,
            None,
        )
        .unwrap();
        let f = fills(&c);
        // The box, then the six words.
        assert_eq!(f.len(), 7);
        assert_eq!(f[0].2, [0.0, 0.0, 0.0, f64::from((0xc7 as f32) / 255.0)]);
        let corners = points(&c, 0);
        let (xs, ys): (Vec<f64>, Vec<f64>) = corners.iter().copied().unzip();
        let (left, right) =
            (xs.iter().copied().fold(f64::MAX, f64::min), xs.iter().copied().fold(0.0, f64::max));
        let (top, bottom) =
            (ys.iter().copied().fold(f64::MAX, f64::min), ys.iter().copied().fold(0.0, f64::max));
        // Centred, its bottom 8 % of 480 above the bottom, two line boxes and the padding high.
        assert!((left + right - 854.0).abs() < 1e-3);
        assert!((bottom - (480.0 - 38.4)).abs() < 1e-3);
        assert!((bottom - top - (2.0 * 1.35 * 18.0 + 8.0)).abs() < 1e-3);
        // The words: in the colour of the text, at the size, inside the box, on two baselines.
        let baselines: Vec<f64> = f[1..].iter().map(|(_, m, _)| m[5]).collect();
        assert_eq!(baselines[0], baselines[1]);
        assert!((baselines[2] - baselines[0] - 1.35 * 18.0).abs() < 1e-3);
        for (_, m, color) in &f[1..] {
            assert_eq!((m[0], m[3]), (18.0, -18.0));
            assert!(m[4] > left && m[5] < bottom && m[5] > top);
            assert_eq!(*color, [1.0, 1.0, 1.0, 1.0]);
        }
    }

    #[test]
    fn the_size_the_colours_and_the_mark_of_the_spoken_word() {
        let height = |size| {
            let c = caption(&lines(&["One line."]), size, Colors::WhiteOnDark, None).unwrap();
            let ys: Vec<f64> = points(&c, 0).iter().map(|p| p.1).collect();
            ys.iter().copied().fold(0.0, f64::max) - ys.iter().copied().fold(f64::MAX, f64::min)
        };
        assert!((height(Size::Small) - (1.35 * 15.0 + 8.0)).abs() < 1e-3);
        assert!((height(Size::Large) - (1.35 * 24.0 + 8.0)).abs() < 1e-3);
        let c = caption(&lines(&["One two three."]), Size::Medium, Colors::YellowOnDark, Some(1))
            .unwrap();
        let colors: Vec<[f64; 3]> =
            fills(&c)[1..].iter().map(|(_, _, c)| [c[0], c[1], c[2]]).collect();
        let near = |a: [f64; 3], b: [f64; 3]| a.iter().zip(b).all(|(x, y)| (x - y).abs() < 1e-6);
        assert!(near(colors[1], rgb(0xffe14d)));
        assert!(near(colors[0], rgb(0xb8a64a)) && near(colors[2], rgb(0xb8a64a)));
        // No text, no commands.
        assert_eq!(
            caption(&[], Size::Medium, Colors::WhiteOnDark, None).unwrap(),
            Commands::default()
        );
    }

    fn narration(cues: &[(&str, &[i64], i64)]) -> Narration {
        use aula_stage::narration::{Cue, Word};
        Narration {
            sample_rate: 10.0,
            end_frame: cues.last().map_or(0, |c| c.2),
            cues: cues
                .iter()
                .map(|(text, starts, end)| Cue {
                    text: text.to_string(),
                    start_frame: starts[0],
                    speech_start_frame: starts[0],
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

    #[test]
    fn a_block_ends_at_the_end_of_a_sentence_of_the_engine_rule() {
        // "e.g." before a small letter does not end a sentence; "…" does.
        let n = narration(&[("Some, e.g. the ones. Wait… Now.", &[0, 10, 20, 30, 40, 50], 70)]);
        let blocks = chapter(&n).unwrap();
        let texts: Vec<Vec<String>> = blocks.iter().map(|b| b.lines.clone()).collect();
        assert_eq!(texts, [vec!["Some, e.g. the ones."], vec!["Wait…"], vec!["Now."]]);
        assert_eq!((blocks[0].start, blocks[0].end), (0.0, 4.0));
        assert_eq!((blocks[2].start, blocks[2].end), (5.0, 7.0));
        assert_eq!(blocks[1].words, [("Wait…".to_string(), 4.0)]);
        // The same blocks from the text alone.
        let alone = texts_of(&["Some, e.g. the ones. Wait… Now."]);
        assert_eq!(alone.iter().map(|b| b.0.clone()).collect::<Vec<_>>(), texts);
    }

    fn texts_of(cues: &[&str]) -> Vec<(Vec<String>, Vec<String>)> {
        texts(&cues.iter().map(|c| c.to_string()).collect::<Vec<_>>()).unwrap()
    }

    #[test]
    fn a_long_sentence_is_in_blocks_of_two_lines_that_fit_and_break_at_a_comma() {
        let text = "The first part of this sentence is long, and the second part of it is long too, and then it goes on with more words for a third line";
        let measure = Measure::new().unwrap();
        for (lines, _) in texts_of(&[text]) {
            assert!(lines.len() <= 2, "{lines:?}");
            for line in &lines {
                let words: Vec<&str> = line.split(' ').collect();
                assert!(measure.line(&words).unwrap() <= LINE_EMS, "{line}");
            }
        }
        let first = &texts_of(&[text])[0].0;
        assert!(first[0].ends_with(','), "{first:?}");
    }

    #[test]
    fn the_box_of_two_long_lines_at_the_large_size_is_in_the_caption_band_and_the_frame() {
        // Two lines as wide as a line can be: the large size scales them, and breaks nothing.
        let wide = "mmmmmmmmmm ".repeat(3);
        let measure = Measure::new().unwrap();
        let mut line = Vec::new();
        for w in wide.split_whitespace().cycle() {
            line.push(w);
            if measure.line(&line).unwrap() > LINE_EMS {
                line.pop();
                break;
            }
        }
        let two = vec![line.join(" "), line.join(" ")];
        let c = caption(&two, Size::Large, Colors::WhiteOnDark, None).unwrap();
        let fills = fills(&c);
        let baselines: std::collections::BTreeSet<i64> =
            fills[1..].iter().map(|f| f.1[5].round() as i64).collect();
        assert_eq!(baselines.len(), 2, "two lines, not more");
        let (xs, ys): (Vec<f64>, Vec<f64>) = points(&c, 0).into_iter().unzip();
        let unit = f64::from(PIXEL_HEIGHT) / aula_mobject::FRAME_HEIGHT;
        let band = f64::from(PIXEL_HEIGHT) - aula_mobject::CAPTION_BAND * unit;
        assert!(ys.iter().all(|&y| y >= band && y <= f64::from(PIXEL_HEIGHT)), "{ys:?}");
        assert!(xs.iter().all(|&x| x >= 0.0 && x <= f64::from(PIXEL_WIDTH)));
    }

    #[test]
    fn the_srt_file_and_the_video_blocks() {
        let a = narration(&[("Go.", &[0], 10)]);
        let b = narration(&[("One, two.", &[0, 5], 20)]);
        let blocks = video(&[a, b]).unwrap();
        assert_eq!(blocks[1].start, 1.0);
        assert_eq!(blocks[1].words, [("One,".to_string(), 1.0), ("two.".to_string(), 1.5)]);
        assert_eq!(
            srt(&blocks),
            "1\n00:00:00,000 --> 00:00:01,000\nGo.\n\n2\n00:00:01,000 --> 00:00:03,000\nOne, two.\n\n"
        );
        assert_eq!(srt(&[]), "");
        assert_eq!(srt_time(3725.5), "01:02:05,500");
        assert_eq!((iso639("pt-BR"), iso639("en"), iso639("xx")), (Some("por"), Some("eng"), None));
    }
}
