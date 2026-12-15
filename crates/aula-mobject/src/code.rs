//! Source code (Manim `Code`): highlighted lines in the monospace font, line numbers and a
//! background panel.
//!
//! [`code`] takes lines that are already coloured (crates/aula-highlight) and makes a
//! `Code` group whose children are, as in Manim, the background, the line numbers (when
//! asked) and the code lines. The line numbers and the code lines are texts; their children
//! are the lines, and the children of a line are its glyphs (one per character that is not
//! whitespace). The block sits where Manim's does: the code lines, with the alignment
//! glyphs of Manim (` pA1` after the first and the last line) still in them, are centred
//! on the origin, so the block is left of the origin by the width of its line numbers.

use crate::color::{Color, WHITE};
use crate::fonts::{Chosen, FontError};
use crate::geometry::P;
use crate::mobject::{Kind, Mob, TextInfo};
use crate::path::Path;
use crate::shapes::{dot, rectangle, rounded_rectangle};
use crate::text::{EM_PER_SIZE, FaceStyle, glyph_style, note_lacking, shape_line};
use crate::{LEFT, ORIGIN, RIGHT, UP};

/// The background of a code block (Manim's `background`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Background {
    /// A (rounded) rectangle around the code.
    Rectangle,
    /// A rectangle with three window buttons at its top left.
    Window,
}

/// The background panel (Manim's `background_config`).
#[derive(Clone, Copy, Debug)]
pub struct Panel {
    /// Space between the code and the panel edge.
    pub buff: f64,
    /// Fill colour.
    pub fill: Color,
    /// Fill opacity.
    pub fill_opacity: f64,
    /// Border colour.
    pub stroke: Color,
    /// Border width (Manim stroke width).
    pub stroke_width: f64,
    /// Corner radius; 0 for square corners.
    pub corner_radius: f64,
}

/// The options of [`code`].
#[derive(Clone, Debug)]
pub struct CodeOptions {
    /// The face of the code: the mono role unless it names another family or role.
    pub face: FaceStyle,
    /// Font size of the code and the line numbers.
    pub font_size: f64,
    /// Extra space between lines, in ems (Manim's `line_spacing`: 0.5 puts baselines 1.5
    /// ems apart).
    pub line_spacing: f64,
    /// The first line number (Manim's `line_numbers_from`).
    pub line_numbers_from: i64,
    /// The colour of the line numbers; `None` for no line numbers.
    pub line_numbers: Option<Color>,
    /// The kind of background.
    pub background: Background,
    /// The panel.
    pub panel: Panel,
}

/// Gap between the glyphs of the line numbers and of the code (Manim's `next_to` default
/// buff).
const GUTTER_GAP: f64 = 0.25;

/// `code` with each tab replaced by spaces up to the next multiple of `width` columns
/// (Python's `str.expandtabs`, as Manim's `tab_width`).
pub fn expand_tabs(code: &str, width: usize) -> String {
    let mut out = String::with_capacity(code.len());
    let mut column = 0;
    for c in code.chars() {
        match c {
            '\t' if width > 0 => {
                let n = width - column % width;
                out.extend(std::iter::repeat_n(' ', n));
                column += n;
            }
            '\t' => {}
            '\n' => {
                out.push(c);
                column = 0;
            }
            _ => {
                out.push(c);
                column += 1;
            }
        }
    }
    out
}

/// The lines of a paragraph: one group of glyphs for each line, on baselines `step` apart.
/// Each line is runs of coloured text; `x` gives the pen start of each line. Each row comes
/// with the byte index in its line of each of its glyphs.
fn rows(
    face: Chosen,
    lines: &[Vec<(String, Color)>],
    size: f64,
    step: f64,
    x: impl Fn(&str) -> f64,
) -> Vec<(Mob, Vec<usize>)> {
    let em = EM_PER_SIZE * size;
    lines
        .iter()
        .enumerate()
        .map(|(row, runs)| {
            let text: String = runs.iter().map(|(t, _)| t.as_str()).collect();
            // The colour of each byte of the line.
            let colors: Vec<Color> =
                runs.iter().flat_map(|(t, c)| std::iter::repeat_n(*c, t.len())).collect();
            let origin = [x(&text), -(row as f64) * step];
            let line = Mob::group([]).named("VGroup");
            let shaped = shape_line(face, &text, em, origin);
            let at: Vec<usize> = shaped.iter().map(|(at, _)| *at).collect();
            *line.node_mut().children_mut() = shaped
                .into_iter()
                .map(|(at, path)| {
                    let style = glyph_style(colors.get(at).copied().unwrap_or(WHITE));
                    Mob::new(Kind::Shape, path, style).named("VMobjectFromSVGPath")
                })
                .collect();
            (line, at)
        })
        .collect()
}

/// A paragraph: a text of `lines` in `face` (asked for as `style`) whose children are the
/// `rows` of glyphs.
fn paragraph(
    face: Chosen,
    style: &FaceStyle,
    lines: &[Vec<(String, Color)>],
    rows: Vec<Mob>,
    size: f64,
) -> Mob {
    let line_text =
        |runs: &Vec<(String, Color)>| runs.iter().map(|(t, _)| t.as_str()).collect::<String>();
    let written: Vec<String> = lines.iter().map(line_text).collect();
    let first = lines.first().and_then(|l| l.first()).map(|(_, c)| *c).unwrap_or(WHITE);
    let info = TextInfo {
        text: written.iter().flat_map(|t| t.chars()).filter(|c| !c.is_whitespace()).collect(),
        content: written.join("\n"),
        size,
        initial_height: 0.0,
        number: None,
        missing: {
            let mut missing: Vec<char> = Vec::new();
            for t in &written {
                note_lacking(face, t, &mut missing);
            }
            missing
        },
        face: style.clone(),
        fonts: crate::fonts::fonts_id(),
    };
    let p = Mob::new(Kind::Text(info), Path::default(), glyph_style(first)).named("Paragraph");
    p.node_mut().set_children(rows);
    let height = p.height();
    if let Kind::Text(info) = &mut p.node_mut().kind {
        info.initial_height = height;
    }
    p
}

/// The panel around `m`: a rectangle `buff` larger, with rounded corners when asked.
fn panel(m: &Mob, p: &Panel) -> Mob {
    let (w, h) = (m.width() + 2.0 * p.buff, m.height() + 2.0 * p.buff);
    let r = if p.corner_radius > 0.0 {
        rounded_rectangle(w, h, p.corner_radius)
    } else {
        rectangle(w, h)
    };
    r.move_to_mob(m)
        .set_fill(p.fill, p.fill_opacity)
        .set_stroke(p.stroke, p.stroke_width, 1.0)
        .named("SurroundingRectangle")
}

/// A code block (Manim `Code`) from highlighted lines, in the face of the mono role (the
/// theme's `monoFont`, else JetBrains Mono).
pub fn code(lines: &[Vec<(String, Color)>], o: &CodeOptions) -> Result<Mob, FontError> {
    let face = o.face.choose()?;
    let em = EM_PER_SIZE * o.font_size;
    let step = em * (1.0 + o.line_spacing);
    let empty = [vec![]];
    let lines = if lines.is_empty() { &empty[..] } else { lines };
    // Manim adds ` pA<first number>` to the first and the last line, so that the bounds of
    // every listing have an ascender and a descender, and centres these lines.
    let suffix = format!(" pA{}", o.line_numbers_from);
    let last = lines.len() - 1;
    let aligned: Vec<Vec<(String, Color)>> = lines
        .iter()
        .enumerate()
        .map(|(i, runs)| {
            let mut runs = runs.clone();
            if i == 0 || i == last {
                runs.push((suffix.clone(), WHITE));
            }
            runs
        })
        .collect();
    let shaped = rows(face, &aligned, o.font_size, step, |_| 0.0);
    // The glyphs of the suffix: those whose characters are in it.
    let suffix_start: Vec<usize> = aligned
        .iter()
        .enumerate()
        .map(|(i, runs)| {
            let len: usize = runs.iter().map(|(t, _)| t.len()).sum();
            if i == 0 || i == last { len - suffix.len() } else { len }
        })
        .collect();
    let first_of_suffix: Vec<usize> = shaped
        .iter()
        .zip(&suffix_start)
        .map(|((_, at), &start)| at.iter().filter(|&&a| a < start).count())
        .collect();
    let code_rows: Vec<Mob> = shaped.into_iter().map(|(row, _)| row).collect();
    let all = Mob::group(code_rows.iter().cloned());
    let center = all.get_center();
    all.shift([-center[0], -center[1]]);
    let mut parts = vec![];
    if let Some(color) = o.line_numbers {
        let numbers: Vec<Vec<(String, Color)>> = (0..lines.len())
            .map(|i| vec![((o.line_numbers_from + i as i64).to_string(), color)])
            .collect();
        // Right-aligned on their glyphs, on the baselines of the code, GUTTER_GAP left of
        // the glyphs of the code (alignment glyphs included).
        let number_rows: Vec<Mob> =
            rows(face, &numbers, o.font_size, step, |_| 0.0).into_iter().map(|(r, _)| r).collect();
        for r in &number_rows {
            r.shift([-r.right(), -center[1]]);
        }
        let p = paragraph(face, &o.face, &numbers, number_rows, o.font_size);
        p.shift([all.left() - GUTTER_GAP - p.right(), 0.0]);
        parts.push(p);
    }
    // Manim takes the alignment glyphs out and keeps them, squashed to no width at their
    // left, for the bounds of the background. Their left is the space before them: Manim
    // puts a space at the centre of the glyph before it, or of the first glyph.
    let mut before: Option<P> = None;
    let mut alignment = vec![];
    for (i, row) in code_rows.iter().enumerate() {
        let glyphs = row.children();
        if i == 0 || i == last {
            let at = first_of_suffix[i];
            let space = match (at, glyphs.get(at)) {
                (0, Some(g)) => before.unwrap_or_else(|| g.get_center()),
                (0, None) => before.unwrap_or([0.0, 0.0]),
                _ => glyphs[at - 1].get_center(),
            };
            row.node_mut().children_mut().truncate(at);
            alignment.push(dot(space, 0.0, WHITE));
            alignment.extend(glyphs[at..].iter().cloned());
        }
        if let Some(g) = glyphs.last() {
            before = Some(g.get_center());
        }
    }
    let alignment = Mob::group(alignment).stretch(0.0, 0, LEFT);
    parts.push(paragraph(face, &o.face, lines, code_rows, o.font_size));
    let body = Mob::group(parts.iter().cloned().chain([alignment]));
    let background = match o.background {
        Background::Rectangle => panel(&body, &o.panel),
        Background::Window => {
            let buttons = Mob::group(
                ["#ff5f56", "#ffbd2e", "#27c93f"].map(|c| dot([0.0, 0.0], 0.1, Color::hex(c))),
            )
            .arrange(RIGHT, 0.1, true, ORIGIN)
            .next_to(&body, UP, 0.1)
            .align_to(&body, LEFT)
            .shift([-0.1, 0.0]);
            let background = panel(&Mob::group([body.clone(), buttons.clone()]), &o.panel);
            buttons.shift([-0.1, 0.1]);
            background.add(&buttons);
            background
        }
    };
    let block = Mob::group([]).named("Code");
    *block.node_mut().children_mut() = std::iter::once(background).chain(parts).collect();
    Ok(block)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::color::WHITE;

    fn options(background: Background, numbers: bool) -> CodeOptions {
        CodeOptions {
            face: FaceStyle::of_role(crate::fonts::Role::Mono),
            font_size: 24.0,
            line_spacing: 0.5,
            line_numbers_from: 1,
            line_numbers: numbers.then_some(WHITE),
            background,
            panel: Panel {
                buff: 0.3,
                fill: Color::hex("#222222"),
                fill_opacity: 1.0,
                stroke: WHITE,
                stroke_width: 1.0,
                corner_radius: 0.2,
            },
        }
    }

    fn line(s: &str) -> Vec<(String, Color)> {
        vec![(s.to_string(), WHITE)]
    }

    #[test]
    fn tabs_expand_to_the_next_stop() {
        assert_eq!(expand_tabs("\tx\n a\tb", 4), "    x\n a  b");
        assert_eq!(expand_tabs("a\tb", 0), "ab");
    }

    #[test]
    fn parts_are_background_numbers_and_lines_of_glyphs() {
        let c = code(
            &[line("let x = 1;"), vec![], line("  f(x)")],
            &options(Background::Rectangle, true),
        )
        .expect("the built-in mono face");
        assert_eq!(c.class_name(), "Code");
        assert_eq!(c.children().len(), 3);
        let (bg, numbers, lines) = (c.child(0), c.child(1), c.child(2));
        assert_eq!(bg.class_name(), "SurroundingRectangle");
        assert_eq!(numbers.text(), "123");
        assert_eq!(lines.text(), "letx=1;f(x)");
        assert!((lines.font_size() - 24.0).abs() < 1e-9);
        let glyphs: Vec<usize> = lines.children().iter().map(|l| l.children().len()).collect();
        assert_eq!(glyphs, [7, 0, 4]);
        // Monospace: the "f" of line 3 is two columns right of the "l" of line 1.
        let column = lines.child(0).child(1).x() - lines.child(0).child(0).x();
        assert!(column > 0.15 && column < 0.25, "column {column}");
        // The numbers are left of the code and on its baselines.
        assert!(numbers.right() < lines.left());
        assert!((numbers.child(2).bottom() - lines.child(2).child(0).bottom()).abs() < 0.05);
        // The numbers sit GUTTER_GAP left of the glyphs of the code.
        assert!((lines.left() - numbers.right() - GUTTER_GAP).abs() < 1e-9);
        assert!(bg.width() > lines.width() + numbers.width() + 0.5);
    }

    #[test]
    fn the_window_has_three_buttons_on_its_panel() {
        let c = code(&[line("x")], &options(Background::Window, false))
            .expect("the built-in mono face");
        assert_eq!(c.children().len(), 2);
        let bg = c.child(0);
        let buttons = bg.child(0);
        assert_eq!(buttons.children().len(), 3);
        assert!(buttons.top() < bg.top() && buttons.bottom() > c.child(1).top());
        assert!(buttons.left() > bg.left());
    }
}
