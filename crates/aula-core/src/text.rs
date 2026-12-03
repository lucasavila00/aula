//! Text as glyph outlines in the vendored house font, Nunito Sans (SIL OFL, the same
//! files in `crates/aula-core/fonts/`), shaped with rustybuzz
//! (kerning on, ligatures off, as Manim's `Text` asks Pango). `m.Code` uses the same path
//! with the vendored monospace font, JetBrains Mono (SIL OFL).
//!
//! A character that the font has no glyph for (the IPA letters, Greek letters and arrows)
//! is drawn with a fallback face, a subset of Noto Sans (SIL OFL) in the same weight, scaled
//! to the x-height of the font. [`missing_glyphs`] lists the characters that no face has.
//!
//! [`text`] makes a [`Kind::Text`] node whose children are one filled shape per glyph,
//! centred on the origin. Sizes match Manim's `Text(font_size=...)`: [`EM_PER_SIZE`] is
//! calibrated so that a capital H at size 21 is as tall as in Manim.

use std::sync::OnceLock;

use rustybuzz::ttf_parser::OutlineBuilder;
use rustybuzz::{Face, Feature, UnicodeBuffer};

use crate::color::Color;
use crate::geometry::P;
use crate::mobject::{Kind, Mob, Style, TextInfo};
use crate::path::{Path, Subpath, straight};

static REGULAR: &[u8] = include_bytes!("../fonts/NunitoSans-Regular.ttf");
static SEMIBOLD: &[u8] = include_bytes!("../fonts/NunitoSans-SemiBold.ttf");
static MONO: &[u8] = include_bytes!("../fonts/JetBrainsMono-Regular.ttf");
static FALLBACK_REGULAR: &[u8] = include_bytes!("../fonts/NotoSans-Fallback-Regular.ttf");
static FALLBACK_SEMIBOLD: &[u8] = include_bytes!("../fonts/NotoSans-Fallback-SemiBold.ttf");

/// Frame units per em, per point of font size. Manim's `T("H", 21)` is 0.2057 units
/// tall; Nunito Sans caps are 705/1000 em.
pub(crate) const EM_PER_SIZE: f64 = 0.2057 / 21.0 / 0.705;

fn face(bold: bool) -> &'static Face<'static> {
    static FACES: OnceLock<(Face<'static>, Face<'static>)> = OnceLock::new();
    let faces = FACES.get_or_init(|| {
        (
            Face::from_slice(REGULAR, 0).expect("Nunito Sans Regular"),
            Face::from_slice(SEMIBOLD, 0).expect("Nunito Sans SemiBold"),
        )
    });
    if bold { &faces.1 } else { &faces.0 }
}

/// The face for the characters that the house font lacks, in the weight of `bold`.
fn fallback(bold: bool) -> &'static Face<'static> {
    static FACES: OnceLock<(Face<'static>, Face<'static>)> = OnceLock::new();
    let faces = FACES.get_or_init(|| {
        (
            Face::from_slice(FALLBACK_REGULAR, 0).expect("Noto Sans fallback Regular"),
            Face::from_slice(FALLBACK_SEMIBOLD, 0).expect("Noto Sans fallback SemiBold"),
        )
    });
    if bold { &faces.1 } else { &faces.0 }
}

/// The characters of `content` that no face of the text draws (the house font, the
/// monospace font of `m.Code` and the fallback face): they would show as a missing-glyph
/// box. Whitespace and control characters are not drawn, so they are not listed. Each
/// character is listed once, in order.
pub fn missing_glyphs(content: &str) -> Vec<char> {
    let mut missing: Vec<char> = Vec::new();
    for c in content.chars().filter(|c| !c.is_whitespace() && !c.is_control()) {
        let has = |f: &Face<'_>| f.glyph_index(c).is_some();
        if !(has(face(false)) || has(mono()) || has(fallback(false))) && !missing.contains(&c) {
            missing.push(c);
        }
    }
    missing
}

/// The monospace face of `m.Code`.
pub(crate) fn mono() -> &'static Face<'static> {
    static FACE: OnceLock<Face<'static>> = OnceLock::new();
    FACE.get_or_init(|| Face::from_slice(MONO, 0).expect("JetBrains Mono Regular"))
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

/// One line shaped in `face` at `scale` (frame units per font unit), its pen starting at
/// `origin` on the baseline: for each glyph that is not whitespace, the byte index of its
/// character in `line` and its outline.
pub(crate) fn shape_line(face: &Face<'_>, line: &str, scale: f64, origin: P) -> Vec<(usize, Path)> {
    shape_run(face, fallback(false), line, scale, origin, 0.0).0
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
    fallback: &'f Face<'f>,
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
        let chosen = if !has(face) && has(fallback) { fallback } else { face };
        match pieces.last_mut() {
            Some((_, last_end, f)) if std::ptr::eq(*f, chosen) => *last_end = end,
            _ => pieces.push((start, end, chosen)),
        }
    }
    pieces
}

/// [`shape_line`] with a slant (the tangent of the shear of a faux italic about the
/// baseline), and the advance of the pen. A piece in `fallback` is scaled to the x-height
/// of `face`.
fn shape_run(
    face: &Face<'_>,
    fallback: &Face<'_>,
    line: &str,
    scale: f64,
    origin: P,
    slant: f64,
) -> (Vec<(usize, Path)>, f64) {
    // No ligatures; no contextual alternates either, which join `===` in a monospace font.
    let off = |tag: &[u8; 4]| Feature::new(rustybuzz::ttf_parser::Tag::from_bytes(tag), 0, ..);
    let features = [off(b"liga"), off(b"calt")];
    let mut pen = 0.0f64;
    let mut glyphs = Vec::new();
    for (start, end, piece_face) in pieces(face, fallback, line) {
        let piece = &line[start..end];
        let scale = match (std::ptr::eq(piece_face, fallback), face.x_height(), fallback.x_height())
        {
            (true, Some(x), Some(fx)) => scale * x as f64 / fx as f64,
            _ => scale,
        };
        let mut buffer = UnicodeBuffer::new();
        buffer.push_str(piece);
        let shaped = rustybuzz::shape(piece_face, &features, buffer);
        let mut advance = 0.0f64;
        for (info, pos) in shaped.glyph_infos().iter().zip(shaped.glyph_positions()) {
            let at = info.cluster as usize;
            let character = piece[at..].chars().next().unwrap_or(' ');
            if !character.is_whitespace() {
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

/// Text (Manim `Text`): glyph shapes in `color`, centred on the origin.
pub fn text(content: &str, size: f64, color: Color, bold: bool) -> Mob {
    text_colored(content, size, color, bold, &[])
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

/// Text with Manim's `t2c`: the glyphs of the characters that a key selects (see
/// [`t2c_ranges`]) take its colour; a later key wins.
pub fn text_colored(
    content: &str,
    size: f64,
    color: Color,
    bold: bool,
    t2c: &[(String, Color)],
) -> Mob {
    let style = TextStyle { bold, t2c: t2c.to_vec(), ..TextStyle::default() };
    text_styled(content, size, color, &style)
}

/// The tangent of the shear of a faux italic: the house font has no italic face.
pub const SLANT: f64 = 0.2;

/// The options of Manim's `Text` besides the size and the colour. Each `t2*` key selects
/// characters as in [`t2c_ranges`], and a later key wins.
#[derive(Clone, Debug, Default)]
pub struct TextStyle {
    /// The semibold face for every character that no `t2w` key selects.
    pub bold: bool,
    /// A faux italic for every character that no `t2s` key selects.
    pub italic: bool,
    /// The distance between baselines as a factor of the font's line height.
    pub line_spacing: Option<f64>,
    /// A colour, by key.
    pub t2c: Vec<(String, Color)>,
    /// Bold (the semibold face) or regular, by key.
    pub t2w: Vec<(String, bool)>,
    /// Italic (slanted) or upright, by key.
    pub t2s: Vec<(String, bool)>,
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

/// Text (Manim `Text`) with its colour, weight, slant and line spacing options. Each
/// line is shaped in runs of one weight and slant; the pen goes on across runs.
pub fn text_styled(content: &str, size: f64, color: Color, o: &TextStyle) -> Mob {
    let regular = face(false);
    let scale = EM_PER_SIZE * size / regular.units_per_em() as f64;
    let line_height = (regular.ascender() - regular.descender() + regular.line_gap()) as f64
        * scale
        * o.line_spacing.unwrap_or(1.0);
    let style = glyph_style(color);
    let colours = keyed_ranges(&o.t2c, content);
    let weights = keyed_ranges(&o.t2w, content);
    let slants = keyed_ranges(&o.t2s, content);
    let mut offset = 0;
    let mut glyphs: Vec<Mob> = Vec::new();
    for (row, line) in content.split('\n').enumerate() {
        let start = offset;
        offset += line.len() + 1;
        let baseline = -(row as f64) * line_height;
        let mut pen = 0.0;
        let mut run_start = 0;
        let chars: Vec<(usize, char)> = line.char_indices().collect();
        let look =
            |i: usize| (keyed(&weights, start + i, o.bold), keyed(&slants, start + i, o.italic));
        for k in 0..chars.len() {
            let end = chars.get(k + 1).map_or(line.len(), |c| c.0);
            if end < line.len() && look(end) == look(run_start) {
                continue;
            }
            let (bold, italic) = look(run_start);
            let run = &line[run_start..end];
            let slant = if italic { SLANT } else { 0.0 };
            let (shaped, advance) =
                shape_run(face(bold), fallback(bold), run, scale, [pen, baseline], slant);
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
    };
    let t = Mob::new(Kind::Text(info), Path::default(), style);
    t.node_mut().children = glyphs;
    t.move_to([0.0, 0.0]);
    let height = t.height();
    if let Kind::Text(info) = &mut t.node_mut().kind {
        info.initial_height = height;
    }
    t
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::color::WHITE;

    // Manim measurements of `Text` (Nunito Sans, size 21).
    #[test]
    fn sizes_match_manim() {
        let h = text("H", 21.0, WHITE, false);
        assert!((h.height() - 0.2057).abs() < 0.005, "H height {}", h.height());
        let loans = text("loans", 21.0, WHITE, false);
        assert!((loans.width() - 0.6718).abs() < 0.005, "loans width {}", loans.width());
        assert!((loans.height() - 0.2082).abs() < 0.01, "loans height {}", loans.height());
        let title = text("A bank in two columns", 52.0, WHITE, true);
        assert!((title.width() - 7.4908).abs() < 0.01, "title width {}", title.width());
        assert_eq!(title.text(), "Abankintwocolumns");
        assert!((title.font_size() - 52.0).abs() < 1e-9);
        let eq = text("Hxg equity", 21.0, WHITE, false);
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
        let t = text_colored("a b\nb", 21.0, WHITE, false, &[("b".into(), yellow)]);
        let fills: Vec<bool> = t.children().iter().map(|g| g.fill_color() == yellow).collect();
        assert_eq!(fills, vec![false, true, true]);
    }

    #[test]
    fn runs_keep_the_pen_and_the_glyph_count() {
        let plain = text("ab cd", 21.0, WHITE, false);
        let style = TextStyle { t2w: vec![("cd".into(), true)], ..TextStyle::default() };
        let mixed = text_styled("ab cd", 21.0, WHITE, &style);
        assert_eq!(mixed.children().len(), 4);
        assert!(mixed.width() > plain.width());
        let italic =
            text_styled("H", 21.0, WHITE, &TextStyle { italic: true, ..TextStyle::default() });
        assert!(italic.width() > text("H", 21.0, WHITE, false).width());
        let spaced = text_styled(
            "a\na",
            21.0,
            WHITE,
            &TextStyle { line_spacing: Some(2.0), ..TextStyle::default() },
        );
        assert!(spaced.height() > text("a\na", 21.0, WHITE, false).height() * 1.5);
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
            let t = text(s, 60.0, WHITE, bold);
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
            assert_eq!(missing_glyphs(content), Vec::<char>::new());
            for bold in [false, true] {
                let ps = pieces(face(bold), fallback(bold), content);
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
        let glyphs = |s: &str, bold| text(s, 60.0, WHITE, bold).children().len();
        assert_eq!(glyphs("ʃ ɹ ɛ ɒ ə ð l f", false), 8);
        assert_eq!(glyphs(SENTENCE, true), SENTENCE.chars().filter(|c| *c != ' ').count());
        let (ash, fallback_ash) = (text("a", 60.0, WHITE, false), text("ɑ", 60.0, WHITE, false));
        assert!((fallback_ash.height() - ash.height()).abs() < 0.1 * ash.height());
        let word = text("fɹˈɛʃ", 60.0, WHITE, false);
        let parts =
            text("f", 60.0, WHITE, false).width() + text("ɹˈɛʃ", 60.0, WHITE, false).width();
        assert!(word.width() > parts * 0.9, "{} {}", word.width(), parts);
        assert!(text("ɛ", 60.0, WHITE, true).width() > text("ɛ", 60.0, WHITE, false).width());
        assert_eq!(glyphs("ɑ\u{303}", false), 2);
    }

    #[test]
    fn characters_with_no_face_are_missing() {
        assert_eq!(missing_glyphs("a b\né日日😀"), vec!['日', '😀']);
        assert!(missing_glyphs("Hello, world: ə").is_empty());
    }
}
