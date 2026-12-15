//! Text as glyph outlines, shaped with rustybuzz (kerning on, ligatures off, as Manim's
//! `Text` asks Pango). The default face is the vendored house font, Nunito Sans (SIL OFL, the
//! same files in `crates/aula-mobject/fonts/`). `m.Code` uses the same path with the vendored
//! monospace font, JetBrains Mono (SIL OFL). A text can use another family: the built-in
//! `"Monospace"` or a font file of the project (see [`crate::fonts`]).
//!
//! A character that a built-in face has no glyph for (the IPA letters, Greek letters and
//! arrows) is drawn with a fallback face, a subset of Noto Sans (SIL OFL) in the same weight,
//! scaled to the x-height of the font. A face of the project has no fallback.
//! [`Mob::missing_glyphs`] lists the characters that no face of the text has.
//!
//! [`text`] makes a [`Kind::Text`] node whose children are one filled shape per glyph,
//! centred on the origin. Sizes match Manim's `Text(font_size=...)`: `EM_PER_SIZE` is
//! calibrated so that a capital H at size 21 is as tall as in Manim.

use rustybuzz::ttf_parser::OutlineBuilder;
use rustybuzz::{Face, Feature, UnicodeBuffer};

use crate::color::Color;
pub use crate::fonts::{BOLD, FontError, HOUSE, NORMAL, Role, SLANT, Slant};
use crate::fonts::{Chosen, choose, fonts_id};
use crate::geometry::P;
use crate::mobject::{Kind, Mob, Style, TextInfo};
use crate::path::{Path, Subpath, straight};

/// Frame units per em, per point of font size. Manim's `T("H", 21)` is 0.2057 units
/// tall; Nunito Sans caps are 705/1000 em.
pub const EM_PER_SIZE: f64 = 0.2057 / 21.0 / 0.705;

/// The characters of `content` that neither the face nor the fallback face of `chosen`
/// draws: they would show as a missing-glyph box. Whitespace and control characters are not
/// drawn, so they are not listed.
pub(crate) fn lacking(chosen: Chosen, content: &str) -> impl Iterator<Item = char> + '_ {
    content.chars().filter(move |&c| {
        !c.is_whitespace()
            && !c.is_control()
            && chosen.face().glyph_index(c).is_none()
            && chosen.fallback().is_none_or(|f| f.glyph_index(c).is_none())
    })
}

/// Adds the characters of `content` that `chosen` lacks to `missing`, once each.
pub(crate) fn note_lacking(chosen: Chosen, content: &str, missing: &mut Vec<char>) {
    for c in lacking(chosen, content) {
        if !missing.contains(&c) {
            missing.push(c);
        }
    }
}

/// The filled style of glyphs in `color`.
pub(crate) fn glyph_style(color: Color) -> Style {
    Style {
        fill: color,
        fill_opacity: 1.0,
        stroke: color,
        stroke_opacity: 1.0,
        stroke_width: 0.0,
        ..Style::default()
    }
}

/// One line shaped in the face of `chosen` at `em` (frame units per em), its pen starting at
/// `origin` on the baseline: for each glyph that is not whitespace, the byte index of its
/// character in `line` and its outline.
pub(crate) fn shape_line(chosen: Chosen, line: &str, em: f64, origin: P) -> Vec<(usize, Path)> {
    shape_run(chosen, line, em, origin, true).0
}

/// A combining mark: it is drawn with the character before it.
fn combining(c: char) -> bool {
    ('\u{300}'..='\u{36f}').contains(&c)
}

/// `line` in pieces `(start, end, face)` of byte indexes: each is drawn with `face`, or with
/// `fallback` where `face` has no glyph for a cluster (a character and its combining marks)
/// and `fallback` has.
fn pieces<'f>(
    face: &'f Face<'f>,
    fallback: Option<&'f Face<'f>>,
    line: &str,
) -> Vec<(usize, usize, &'f Face<'f>)> {
    let mut pieces: Vec<(usize, usize, &Face<'_>)> = Vec::new();
    let mut chars = line.char_indices().peekable();
    while let Some((start, _)) = chars.next() {
        let mut end = line.len();
        while let Some(&(at, c)) = chars.peek() {
            if !combining(c) {
                end = at;
                break;
            }
            chars.next();
        }
        let has = |f: &Face<'_>| line[start..end].chars().all(|c| f.glyph_index(c).is_some());
        let chosen = match fallback {
            Some(f) if !has(face) && has(f) => f,
            _ => face,
        };
        match pieces.last_mut() {
            Some((_, last_end, f)) if std::ptr::eq(*f, chosen) => *last_end = end,
            _ => pieces.push((start, end, chosen)),
        }
    }
    pieces
}

/// [`shape_line`] with the slant of `chosen` (the tangent of the shear of a faux italic about
/// the baseline), and the advance of the pen; with no glyphs when not `outlines`. Each face is
/// scaled by its own units per em; a piece in the fallback face is scaled to the x-height of the
/// face.
pub(crate) fn shape_run(
    chosen: Chosen,
    line: &str,
    em: f64,
    origin: P,
    outlines: bool,
) -> (Vec<(usize, Path)>, f64) {
    let (face, fallback, slant) = (chosen.face(), chosen.fallback(), chosen.slant());
    let scale = em / face.units_per_em() as f64;
    // No ligatures; no contextual alternates either, which join `===` in a monospace font.
    let off = |tag: &[u8; 4]| Feature::new(rustybuzz::ttf_parser::Tag::from_bytes(tag), 0, ..);
    let features = [off(b"liga"), off(b"calt")];
    let mut pen = 0.0f64;
    let mut glyphs = Vec::new();
    for (start, end, piece_face) in pieces(face, fallback, line) {
        let piece = &line[start..end];
        let scale = match (std::ptr::eq(piece_face, face), face.x_height(), piece_face.x_height()) {
            (true, _, _) => scale,
            (false, Some(x), Some(fx)) => scale * x as f64 / fx as f64,
            (false, _, _) => em / piece_face.units_per_em() as f64,
        };
        let mut buffer = UnicodeBuffer::new();
        buffer.push_str(piece);
        let shaped = rustybuzz::shape(piece_face, &features, buffer);
        let mut advance = 0.0f64;
        for (info, pos) in shaped.glyph_infos().iter().zip(shaped.glyph_positions()) {
            let at = info.cluster as usize;
            let character = piece[at..].chars().next().unwrap_or(' ');
            if outlines && !character.is_whitespace() {
                let mut outline = Outline {
                    scale,
                    slant,
                    origin: [
                        origin[0] + pen + (advance + pos.x_offset as f64) * scale,
                        origin[1] + pos.y_offset as f64 * scale,
                    ],
                    subpaths: vec![],
                    current: None,
                };
                let id = rustybuzz::ttf_parser::GlyphId(info.glyph_id as u16);
                if piece_face.outline_glyph(id, &mut outline).is_some() {
                    if let Some(s) = outline.current.take() {
                        outline.subpaths.push(s);
                    }
                    glyphs.push((start + at, Path { subpaths: outline.subpaths }));
                }
            }
            advance += pos.x_advance as f64;
        }
        pen += advance * scale;
    }
    (glyphs, pen)
}

struct Outline {
    scale: f64,
    slant: f64,
    origin: P,
    subpaths: Vec<Subpath>,
    current: Option<Subpath>,
}

impl Outline {
    fn at(&self, x: f32, y: f32) -> P {
        let (x, y) = (x as f64 * self.scale, y as f64 * self.scale);
        [self.origin[0] + x + y * self.slant, self.origin[1] + y]
    }
    fn last(&self) -> P {
        self.current.as_ref().map_or([0.0, 0.0], |s| s.end())
    }
}

impl OutlineBuilder for Outline {
    fn move_to(&mut self, x: f32, y: f32) {
        if let Some(s) = self.current.take() {
            self.subpaths.push(s);
        }
        self.current = Some(Subpath { start: self.at(x, y), curves: vec![], closed: false });
    }
    fn line_to(&mut self, x: f32, y: f32) {
        let (a, b) = (self.last(), self.at(x, y));
        if let Some(s) = self.current.as_mut() {
            s.curves.push(straight(a, b));
        }
    }
    fn quad_to(&mut self, x1: f32, y1: f32, x: f32, y: f32) {
        let (a, c, b) = (self.last(), self.at(x1, y1), self.at(x, y));
        let h0 = [a[0] + 2.0 / 3.0 * (c[0] - a[0]), a[1] + 2.0 / 3.0 * (c[1] - a[1])];
        let h1 = [b[0] + 2.0 / 3.0 * (c[0] - b[0]), b[1] + 2.0 / 3.0 * (c[1] - b[1])];
        if let Some(s) = self.current.as_mut() {
            s.curves.push([h0, h1, b]);
        }
    }
    fn curve_to(&mut self, x1: f32, y1: f32, x2: f32, y2: f32, x: f32, y: f32) {
        let curve = [self.at(x1, y1), self.at(x2, y2), self.at(x, y)];
        if let Some(s) = self.current.as_mut() {
            s.curves.push(curve);
        }
    }
    fn close(&mut self) {
        if let Some(mut s) = self.current.take() {
            let (a, b) = (s.end(), s.start);
            if a != b {
                s.curves.push(straight(a, b));
            }
            s.closed = true;
            self.subpaths.push(s);
        }
    }
}

/// Text (Manim `Text`) of the body role, in the normal weight: glyph shapes in `color`,
/// centred on the origin. An error when the body family of the project has no face for it.
pub fn text(content: &str, size: f64, color: Color) -> Result<Mob, FontError> {
    text_styled(content, size, color, &TextStyle::default())
}

/// A text shaped for the text parts of a formula ([`shape_text`]).
#[derive(Clone, Debug, PartialEq)]
pub struct ShapedText {
    /// The outline of each glyph as an SVG path, in ems, y up, from the pen origin.
    pub glyphs: Vec<String>,
    /// The advance of the pen, in ems.
    pub width: f64,
    /// The top of the glyphs above the baseline, in ems.
    pub height: f64,
    /// The bottom of the glyphs below the baseline, in ems.
    pub depth: f64,
    /// The characters that the face has no glyph for.
    pub missing: Vec<char>,
}

/// One line of text in the face that `face` asks the resolver for, at one em: the text parts
/// of `m.Tex` and `m.MathTex` (MathJax lays them out; the engine gives their glyphs).
pub fn shape_text(content: &str, face: &FaceStyle) -> Result<ShapedText, FontError> {
    let chosen = face.choose()?;
    let line = content.replace('\n', " ");
    let (shaped, width) = shape_run(chosen, &line, 1.0, [0.0, 0.0], true);
    let mut missing = Vec::new();
    note_lacking(chosen, &line, &mut missing);
    let (mut height, mut depth) = (0.0f64, 0.0f64);
    let mut glyphs = Vec::new();
    for (_, path) in shaped {
        let mut d = String::new();
        for sub in &path.subpaths {
            let [x, y] = sub.start;
            d.push_str(&format!("M{x} {y}"));
            for [h0, h1, b] in &sub.curves {
                for p in [h0, h1, b] {
                    height = height.max(p[1]);
                    depth = depth.max(-p[1]);
                }
                d.push_str(&format!("C{} {} {} {} {} {}", h0[0], h0[1], h1[0], h1[1], b[0], b[1]));
            }
            if sub.closed {
                d.push('Z');
            }
        }
        glyphs.push(d);
    }
    Ok(ShapedText { glyphs, width, height, depth, missing })
}

/// The advance of one line of `content` in the face that `face` asks the resolver for, in ems:
/// the width of [`shape_text`], with no outlines.
pub fn text_width(content: &str, face: &FaceStyle) -> Result<f64, FontError> {
    Ok(shape_run(face.choose()?, &content.replace('\n', " "), 1.0, [0.0, 0.0], false).1)
}

/// The byte ranges of `content` that a Manim `t2c` key selects: each occurrence of the key,
/// or for `"[start:end]"` the characters from `start` to `end` (negative from the end,
/// either one may be left out), whitespace included (Manim's `_find_indexes`).
pub fn t2c_ranges(key: &str, content: &str) -> Vec<(usize, usize)> {
    let slice = key.strip_prefix('[').and_then(|k| k.strip_suffix(']')).and_then(|k| {
        let (a, b) = k.split_once(':')?;
        let index =
            |x: &str| x.is_empty().then_some(None).or_else(|| x.parse::<i64>().ok().map(Some));
        Some((index(a)?, index(b)?))
    });
    if let Some((a, b)) = slice {
        let starts: Vec<usize> =
            content.char_indices().map(|(i, _)| i).chain([content.len()]).collect();
        let n = starts.len() as i64 - 1;
        let at = |x: Option<i64>, default: i64| {
            let x = x.unwrap_or(default);
            starts[(if x < 0 { n + x } else { x }).clamp(0, n) as usize]
        };
        let (start, end) = (at(a, 0), at(b, n));
        return if start < end { vec![(start, end)] } else { vec![] };
    }
    if key.is_empty() {
        return vec![];
    }
    content.match_indices(key).map(|(i, k)| (i, i + k.len())).collect()
}

/// The options of Manim's `Text` besides the size and the colour. Each `t2*` key selects
/// characters as in [`t2c_ranges`], and a later key wins.
#[derive(Clone, Debug)]
pub struct TextStyle {
    /// The family (Manim's `font`); none for the family of `role`.
    pub font: Option<String>,
    /// The role of the text: the project family that it gets when `font` is none.
    pub role: Role,
    /// The weight (400 normal, 700 bold) for every character that no `t2w` key selects; none
    /// for the weight of the role.
    pub weight: Option<u16>,
    /// The slant of every character that no `t2s` key selects.
    pub slant: Slant,
    /// The distance between baselines as a factor of the font's line height.
    pub line_spacing: Option<f64>,
    /// A colour, by key.
    pub t2c: Vec<(String, Color)>,
    /// A weight, by key.
    pub t2w: Vec<(String, u16)>,
    /// A slant, by key.
    pub t2s: Vec<(String, Slant)>,
}

/// The face that a text asks for: its family, role, weight and slant. A text keeps it, so
/// that a number shaped again keeps its face.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct FaceStyle {
    /// The family; none for the family of `role`.
    pub font: Option<String>,
    /// The role of the text.
    pub role: Role,
    /// The weight; none for the weight of the role.
    pub weight: Option<u16>,
    /// The slant.
    pub slant: Slant,
}

impl FaceStyle {
    /// The face of a text of `role` that names no family, weight or slant.
    pub fn of_role(role: Role) -> Self {
        FaceStyle { role, ..FaceStyle::default() }
    }
    /// The face of this style, from the resolver.
    pub fn choose(&self) -> Result<Chosen, FontError> {
        choose(self.font.as_deref(), self.role, self.weight, self.slant)
    }
}

impl TextStyle {
    /// The style of a text with the face `face` and no other option.
    pub fn of(face: FaceStyle) -> Self {
        let FaceStyle { font, role, weight, slant } = face;
        TextStyle { font, role, weight, slant, ..TextStyle::default() }
    }
    /// The face that the text asks for.
    pub fn face(&self) -> FaceStyle {
        FaceStyle {
            font: self.font.clone(),
            role: self.role,
            weight: self.weight,
            slant: self.slant,
        }
    }
}

impl Default for TextStyle {
    fn default() -> Self {
        TextStyle {
            font: None,
            role: Role::Body,
            weight: None,
            slant: Slant::Upright,
            line_spacing: None,
            t2c: vec![],
            t2w: vec![],
            t2s: vec![],
        }
    }
}

/// The characters that each key selects, with its value.
fn keyed_ranges<T: Copy>(keys: &[(String, T)], content: &str) -> Vec<(Vec<(usize, usize)>, T)> {
    keys.iter().map(|(key, v)| (t2c_ranges(key, content), *v)).collect()
}

/// The value of the last key whose characters include byte `at`, else `default`.
fn keyed<T: Copy>(ranges: &[(Vec<(usize, usize)>, T)], at: usize, default: T) -> T {
    ranges
        .iter()
        .rev()
        .find(|(rs, _)| rs.iter().any(|&(a, b)| (a..b).contains(&at)))
        .map_or(default, |(_, v)| *v)
}

/// Text (Manim `Text`) with its family, colour, weight, slant and line spacing options.
/// Each line is shaped in runs of one weight and slant; the pen goes on across runs. A
/// family or a weight that does not exist is an error.
pub fn text_styled(
    content: &str,
    size: f64,
    color: Color,
    o: &TextStyle,
) -> Result<Mob, FontError> {
    let font = o.font.as_deref();
    let base = choose(font, o.role, o.weight, o.slant)?.face();
    let em = EM_PER_SIZE * size;
    let line_height = (base.ascender() - base.descender() + base.line_gap()) as f64 * em
        / base.units_per_em() as f64
        * o.line_spacing.unwrap_or(1.0);
    let style = glyph_style(color);
    let colours = keyed_ranges(&o.t2c, content);
    let weights: Vec<(Vec<(usize, usize)>, Option<u16>)> =
        keyed_ranges(&o.t2w, content).into_iter().map(|(r, w)| (r, Some(w))).collect();
    let slants = keyed_ranges(&o.t2s, content);
    let mut offset = 0;
    let mut glyphs: Vec<Mob> = Vec::new();
    let mut missing: Vec<char> = Vec::new();
    for (row, line) in content.split('\n').enumerate() {
        let start = offset;
        offset += line.len() + 1;
        let baseline = -(row as f64) * line_height;
        let mut pen = 0.0;
        let mut run_start = 0;
        let chars: Vec<(usize, char)> = line.char_indices().collect();
        let look =
            |i: usize| (keyed(&weights, start + i, o.weight), keyed(&slants, start + i, o.slant));
        for k in 0..chars.len() {
            let end = chars.get(k + 1).map_or(line.len(), |c| c.0);
            if end < line.len() && look(end) == look(run_start) {
                continue;
            }
            let (weight, slant) = look(run_start);
            let run = &line[run_start..end];
            let chosen = choose(font, o.role, weight, slant)?;
            note_lacking(chosen, run, &mut missing);
            let (shaped, advance) = shape_run(chosen, run, em, [pen, baseline], true);
            for (at, path) in shaped {
                let at = start + run_start + at;
                let mob = Mob::new(Kind::Shape, path, glyph_style(keyed(&colours, at, color)));
                glyphs.push(mob.named("VMobjectFromSVGPath"));
            }
            pen += advance;
            run_start = end;
        }
    }
    let info = TextInfo {
        text: content.chars().filter(|c| !c.is_whitespace()).collect(),
        content: content.to_string(),
        size,
        initial_height: 0.0,
        number: None,
        missing,
        face: o.face(),
        fonts: fonts_id(),
    };
    let t = Mob::new(Kind::Text(info), Path::default(), style);
    t.node_mut().set_children(glyphs);
    t.move_to([0.0, 0.0]);
    let height = t.height();
    if let Kind::Text(info) = &mut t.node_mut().kind {
        info.initial_height = height;
    }
    Ok(t)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::color::WHITE;
    use crate::fonts::tests::{SERIF, file, fixture_fonts, without_builtin_faces};
    use crate::fonts::{Defaults, set_fonts};

    /// Text of the body role at `size` in white, bold (weight 700) or normal.
    fn weighted(content: &str, size: f64, bold: bool) -> Mob {
        let weight = Some(if bold { BOLD } else { NORMAL });
        text_styled(content, size, WHITE, &TextStyle { weight, ..TextStyle::default() })
            .expect("the house font")
    }

    /// `text_styled` at size 21 in white, for a family that exists.
    fn styled(content: &str, style: &TextStyle) -> Mob {
        text_styled(content, 21.0, WHITE, style).expect("a family that exists")
    }

    // Manim measurements of `Text` (Nunito Sans, size 21).
    #[test]
    fn sizes_match_manim() {
        let h = text("H", 21.0, WHITE).expect("the house font");
        assert!((h.height() - 0.2057).abs() < 0.005, "H height {}", h.height());
        let loans = text("loans", 21.0, WHITE).expect("the house font");
        assert!((loans.width() - 0.6718).abs() < 0.005, "loans width {}", loans.width());
        assert!((loans.height() - 0.2082).abs() < 0.01, "loans height {}", loans.height());
        let title = weighted("A bank in two columns", 52.0, true);
        assert!((title.width() - 7.4908).abs() < 0.01, "title width {}", title.width());
        assert_eq!(title.text(), "Abankintwocolumns");
        assert!((title.font_size() - 52.0).abs() < 1e-9);
        let eq = text("Hxg equity", 21.0, WHITE).expect("the house font");
        assert!((eq.width() - 1.4003).abs() < 0.005, "width {}", eq.width());
        assert!((eq.height() - 0.2607).abs() < 0.01, "height {}", eq.height());
    }

    #[test]
    fn t2c_keys_as_manim() {
        assert_eq!(t2c_ranges("o", "Hello world"), vec![(4, 5), (7, 8)]);
        assert_eq!(t2c_ranges("[3:7]", "Hello World"), vec![(3, 7)]);
        assert_eq!(t2c_ranges("[:1]", "abc"), vec![(0, 1)]);
        assert_eq!(t2c_ranges("[-2:]", "日本へ"), vec![(3, 9)]);
        assert_eq!(t2c_ranges("[2:1]", "abc"), vec![]);
        let yellow = crate::color::YELLOW;
        let style = TextStyle { t2c: vec![("b".into(), yellow)], ..TextStyle::default() };
        let t = styled("a b\nb", &style);
        let fills: Vec<bool> = t.children().iter().map(|g| g.fill_color() == yellow).collect();
        assert_eq!(fills, vec![false, true, true]);
    }

    #[test]
    fn runs_keep_the_pen_and_the_glyph_count() {
        let plain = text("ab cd", 21.0, WHITE).expect("the house font");
        let style = TextStyle { t2w: vec![("cd".into(), BOLD)], ..TextStyle::default() };
        let mixed = styled("ab cd", &style);
        assert_eq!(mixed.children().len(), 4);
        assert!(mixed.width() > plain.width());
        let italic = styled("H", &TextStyle { slant: Slant::Italic, ..TextStyle::default() });
        assert!(italic.width() > text("H", 21.0, WHITE).expect("the house font").width());
        let spaced = styled("a\na", &TextStyle { line_spacing: Some(2.0), ..TextStyle::default() });
        assert!(
            spaced.height() > text("a\na", 21.0, WHITE).expect("the house font").height() * 1.5
        );
    }

    /// Every non-ASCII symbol of Kokoro's token table (misaki's phonemes), and the sounds of
    /// "She keeps the fresh bread on the top shelf." from the issue of the missing boxes.
    const SYMBOLS: &str =
        "—…“”\u{303}ʣʥʦʨᵝꭧᵊɑɐɒæβɔɕçɖðʤəɚɛɜɟɡɥɨɪʝɯɰŋɳɲɴøɸθœɹɾɻʁɽʂʃʈʧʊʋʌɣɤχʎʒʔˈˌːʰʲ↓→↗↘ᵻ";
    const SENTENCE: &str = "ʃˌiː kˈiːps ðə fɹˈɛʃ bɹˈɛd ˌɒn ðə tˈɒp ʃˈɛlf.";

    /// The root of #551: a character that the font has no glyph for was drawn with the
    /// font's `.notdef` glyph, a box. No character that a video about speech needs may be
    /// drawn as the box, which is what U+FFFF (a character in no font) is drawn as.
    #[test]
    fn no_symbol_draws_the_missing_glyph_box() {
        let size = |s: &str, bold| {
            let t = weighted(s, 60.0, bold);
            (t.width(), t.height())
        };
        let ipa = |a: u32, b: u32| (a..=b).filter_map(char::from_u32).collect::<String>();
        let greek = "αβγδεζηθικλμνξοπρστυφχψωΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩ";
        let groups = [
            SYMBOLS.to_string(),
            SENTENCE.to_string(),
            ipa(0x250, 0x2af),
            ipa(0x2b0, 0x2ff),
            ipa(0x1d00, 0x1dbf),
            greek.to_string(),
        ];
        for bold in [false, true] {
            let notdef = size("\u{ffff}", bold);
            for c in groups.iter().flat_map(|g| g.chars()).filter(|c| !c.is_whitespace()) {
                assert_ne!(size(&c.to_string(), bold), notdef, "U+{:04X} {c} is a box", c as u32);
            }
        }
    }

    #[test]
    fn phoneme_symbols_have_glyphs() {
        for content in [SYMBOLS, SENTENCE] {
            assert_eq!(
                text(content, 21.0, WHITE).expect("the house font").missing_glyphs(),
                Vec::<char>::new()
            );
            for bold in [false, true] {
                let weight = if bold { BOLD } else { NORMAL };
                let chosen = choose(None, Role::Body, Some(weight), Slant::Upright).ok().unwrap();
                let ps = pieces(chosen.face(), chosen.fallback(), content);
                let drawn: usize = ps.iter().map(|&(a, b, _)| content[a..b].chars().count()).sum();
                assert_eq!(drawn, content.chars().count());
                for (a, b, f) in ps {
                    assert!(content[a..b].chars().all(|c| f.glyph_index(c).is_some()));
                }
            }
        }
    }

    #[test]
    fn fallback_glyphs_take_the_pen_and_the_weight() {
        let glyphs = |s: &str, bold| weighted(s, 60.0, bold).children().len();
        assert_eq!(glyphs("ʃ ɹ ɛ ɒ ə ð l f", false), 8);
        assert_eq!(glyphs(SENTENCE, true), SENTENCE.chars().filter(|c| *c != ' ').count());
        let (ash, fallback_ash) = (
            text("a", 60.0, WHITE).expect("the house font"),
            text("ɑ", 60.0, WHITE).expect("the house font"),
        );
        assert!((fallback_ash.height() - ash.height()).abs() < 0.1 * ash.height());
        let word = text("fɹˈɛʃ", 60.0, WHITE).expect("the house font");
        let parts = text("f", 60.0, WHITE).expect("the house font").width()
            + text("ɹˈɛʃ", 60.0, WHITE).expect("the house font").width();
        assert!(word.width() > parts * 0.9, "{} {}", word.width(), parts);
        assert!(
            weighted("ɛ", 60.0, true).width()
                > text("ɛ", 60.0, WHITE).expect("the house font").width()
        );
        assert_eq!(glyphs("ɑ\u{303}", false), 2);
    }

    #[test]
    fn characters_with_no_face_are_missing() {
        let missing = |s: &str| text(s, 21.0, WHITE).expect("the house font").missing_glyphs();
        assert_eq!(missing("a b\né日日😀"), vec!['日', '😀']);
        assert!(missing("Hello, world: ə").is_empty());
    }

    /// The left edge of each glyph of a one-line text, left to right.
    fn lefts(t: &Mob) -> Vec<f64> {
        t.children().iter().map(|g| g.get_left()[0]).collect()
    }

    #[test]
    fn monospace_glyphs_have_equal_advances() {
        let font = Some("Monospace".to_string());
        let mono = styled("iiiii", &TextStyle { font: font.clone(), ..TextStyle::default() });
        let wide = styled("WWWWW", &TextStyle { font, ..TextStyle::default() });
        assert!((mono.width() - wide.width()).abs() > 0.0);
        let step = |t: &Mob| {
            let l = lefts(t);
            l.windows(2).map(|w| w[1] - w[0]).collect::<Vec<_>>()
        };
        for d in step(&mono).iter().chain(step(&wide).iter()) {
            assert!((d - step(&mono)[0]).abs() < 1e-9, "{d}");
        }
        // The house font is proportional.
        let house_i = text("iiiii", 21.0, WHITE).expect("the house font").width();
        let house_w = text("WWWWW", 21.0, WHITE).expect("the house font").width();
        assert!(house_w > 2.0 * house_i);
    }

    #[test]
    fn a_project_font_draws_other_glyphs_and_an_unknown_one_is_an_error() {
        let serif = file("Noto Serif", Some(400), false, SERIF);
        assert!(set_fonts(vec![serif], Defaults::default()).is_empty());
        let font = Some("Noto Serif".to_string());
        let serif = styled("Hamburg", &TextStyle { font: font.clone(), ..TextStyle::default() });
        let sans = text("Hamburg", 21.0, WHITE).expect("the house font");
        assert_eq!(serif.children().len(), sans.children().len());
        assert!((serif.width() - sans.width()).abs() > 0.01, "{} {}", serif.width(), sans.width());
        // A project face has no fallback: the characters that it lacks are listed.
        let ipa = styled("ʃé日", &TextStyle { font: font.clone(), ..TextStyle::default() });
        assert_eq!(ipa.missing_glyphs(), vec!['ʃ', '日']);
        let bold = TextStyle { font, weight: Some(BOLD), ..TextStyle::default() };
        let err = text_styled("H", 21.0, WHITE, &bold).err().unwrap();
        assert_eq!(err.code(), "missing-font-weight");
        let poppins = TextStyle { font: Some("Poppins".into()), ..TextStyle::default() };
        assert_eq!(text_styled("H", 21.0, WHITE, &poppins).err().unwrap().code(), "unknown-font");
        set_fonts(vec![], Defaults::default());
    }

    /// The bold face of the fixture has 2048 units per em and the regular face 1000: each
    /// run is scaled by the units of its own face.
    #[test]
    fn each_face_is_scaled_by_its_own_units_per_em() {
        assert_eq!(fixture_fonts(), Vec::<String>::new());
        let height = |s: &TextStyle| styled("H", s).height();
        let regular = height(&TextStyle::default());
        let bold = height(&TextStyle { weight: Some(BOLD), ..TextStyle::default() });
        assert!((bold / regular - 1.0).abs() < 0.05, "{bold} {regular}");
        let mixed =
            styled("HH", &TextStyle { t2w: vec![("[1:]".into(), BOLD)], ..TextStyle::default() });
        let (a, b) = (mixed.children()[0].height(), mixed.children()[1].height());
        assert!((b / a - 1.0).abs() < 0.05, "{a} {b}");
        set_fonts(vec![], Defaults::default());
    }

    /// With project fonts for every role, no text kind of the engine reaches a built-in face:
    /// a use of one fails this test.
    #[test]
    fn project_fonts_reach_every_text_kind() {
        use crate::code::{Background, CodeOptions, Panel, code};
        use crate::graphing::{NumberLineOpts, number_line};
        use crate::numbers::{Number, decimal_number};
        assert_eq!(fixture_fonts(), Vec::<String>::new());
        without_builtin_faces(|| {
            let words = "Café — “quoted” 3 × 4°…";
            let t = styled(words, &TextStyle::default());
            assert_eq!(t.missing_glyphs(), Vec::<char>::new());
            let rich = TextStyle {
                t2w: vec![("Café".into(), BOLD)],
                t2s: vec![("quoted".into(), Slant::Italic), ("3".into(), Slant::Oblique)],
                ..TextStyle::default()
            };
            styled(words, &rich);
            styled("Heading", &TextStyle { role: Role::Heading, ..TextStyle::default() });
            styled("x = 1", &TextStyle { font: Some("Monospace".into()), ..TextStyle::default() });
            let mono = FaceStyle::of_role(Role::Mono);
            let panel = Panel {
                buff: 0.3,
                fill: WHITE,
                fill_opacity: 1.0,
                stroke: WHITE,
                stroke_width: 1.0,
                corner_radius: 0.0,
            };
            let options = CodeOptions {
                face: mono,
                font_size: 24.0,
                line_spacing: 0.5,
                line_numbers_from: 1,
                line_numbers: Some(WHITE),
                background: Background::Window,
                panel,
            };
            let lines = vec![vec![("let é = 1; // —".to_string(), WHITE)], vec![]];
            code(&lines, &options).expect("the mono role");
            let number = Number {
                value: 1234.5,
                num_decimal_places: 1,
                include_sign: true,
                group_with_commas: true,
                unit: Some("°".into()),
                edge_to_fix: [-1.0, 0.0],
            };
            let d =
                decimal_number(number, 24.0, WHITE, &FaceStyle::default()).expect("the body role");
            assert!(d.set_value(-5.0).expect("the body role"));
            let nl = NumberLineOpts { include_numbers: true, ..crate::graphing::tests::opts() };
            number_line(&nl).expect("the body role");
            // The text parts of a formula, as MathJax asks for them.
            for face in [
                FaceStyle::default(),
                FaceStyle { weight: Some(BOLD), ..FaceStyle::default() },
                FaceStyle { slant: Slant::Italic, ..FaceStyle::default() },
                FaceStyle::of_role(Role::Mono),
            ] {
                let s = shape_text("Café — 3 × 4", &face).expect("a face of the project");
                assert!(s.missing.is_empty() && s.width > 0.0 && s.glyphs.len() == 8, "{s:?}");
            }
        });
        set_fonts(vec![], Defaults::default());
    }

    /// A number shaped again keeps the face that it was made with.
    #[test]
    fn set_value_keeps_the_face() {
        use crate::numbers::{Number, decimal_number};
        assert_eq!(fixture_fonts(), Vec::<String>::new());
        let number = |v| Number {
            value: v,
            num_decimal_places: 0,
            include_sign: false,
            group_with_commas: false,
            unit: None,
            edge_to_fix: [-1.0, 0.0],
        };
        let mono = FaceStyle::of_role(Role::Mono);
        let d = decimal_number(number(1.0), 24.0, WHITE, &mono).expect("the mono role");
        let fresh = decimal_number(number(11.0), 24.0, WHITE, &mono).expect("the mono role");
        d.set_value(11.0).expect("the mono role");
        assert!((d.width() - fresh.width()).abs() < 1e-9, "{} {}", d.width(), fresh.width());
        set_fonts(vec![], Defaults::default());
    }
}
