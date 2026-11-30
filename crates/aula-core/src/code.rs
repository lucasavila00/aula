//! Source code (Manim `Code`): highlighted lines in the monospace font, line numbers and a
//! background panel.
//!
//! [`code`] takes lines that are already coloured (crates/aula-highlight) and makes a
//! `Code` group whose children are, as in Manim, the background, the line numbers (when
//! asked) and the code lines. The line numbers and the code lines are texts; their children
//! are the lines, and the children of a line are its glyphs (one per character that is not
//! whitespace). The group is centred on the origin.

use crate::color::{Color, WHITE};
use crate::mobject::{Kind, Mob, TextInfo};
use crate::path::Path;
use crate::shapes::{dot, rectangle, rounded_rectangle};
use crate::text::{EM_PER_SIZE, glyph_style, mono, shape_line};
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
#[derive(Clone, Copy, Debug)]
pub struct CodeOptions {
    /// Font size of the code and the line numbers.
    pub font_size: f64,
    /// Extra space between lines, in ems (Manim's `line_spacing`: 0.5 puts baselines 1.5
    /// ems apart).
    pub line_spacing: f64,
    /// The first line number and the colour of the numbers; `None` for no line numbers.
    pub line_numbers: Option<(i64, Color)>,
    /// The kind of background.
    pub background: Background,
    /// The panel.
    pub panel: Panel,
}

/// Gap between the line numbers and the code (Manim's `next_to` default buff).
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

/// A paragraph: a text whose children are its lines, laid out on baselines `step` apart.
/// Each line is runs of coloured text; `x` gives the pen start of each line.
fn paragraph(lines: &[Vec<(String, Color)>], size: f64, step: f64, x: impl Fn(&str) -> f64) -> Mob {
    let face = mono();
    let scale = EM_PER_SIZE * size / face.units_per_em() as f64;
    let mut all = String::new();
    let mut written = Vec::new();
    let rows: Vec<Mob> = lines
        .iter()
        .enumerate()
        .map(|(row, runs)| {
            let text: String = runs.iter().map(|(t, _)| t.as_str()).collect();
            // The colour of each byte of the line.
            let colors: Vec<Color> =
                runs.iter().flat_map(|(t, c)| std::iter::repeat_n(*c, t.len())).collect();
            all.extend(text.chars().filter(|c| !c.is_whitespace()));
            written.push(text.clone());
            let origin = [x(&text), -(row as f64) * step];
            let line = Mob::group([]).named("VGroup");
            line.node_mut().children = shape_line(face, &text, scale, origin)
                .into_iter()
                .map(|(at, path)| {
                    let style = glyph_style(colors.get(at).copied().unwrap_or(WHITE));
                    Mob::new(Kind::Shape, path, style).named("VMobjectFromSVGPath")
                })
                .collect();
            line
        })
        .collect();
    let first = lines.first().and_then(|l| l.first()).map(|(_, c)| *c).unwrap_or(WHITE);
    let info = TextInfo {
        text: all,
        content: written.join("\n"),
        size,
        initial_height: 0.0,
        number: None,
    };
    let p = Mob::new(Kind::Text(info), Path::default(), glyph_style(first)).named("Paragraph");
    p.node_mut().children = rows;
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

/// A code block (Manim `Code`) from highlighted lines.
pub fn code(lines: &[Vec<(String, Color)>], o: &CodeOptions) -> Mob {
    let em = EM_PER_SIZE * o.font_size;
    let step = em * (1.0 + o.line_spacing);
    let code_lines = paragraph(lines, o.font_size, step, |_| 0.0);
    let mut parts = vec![];
    if let Some((from, color)) = o.line_numbers {
        let face = mono();
        let advance =
            face.glyph_hor_advance(face.glyph_index('0').unwrap_or_default()).unwrap_or(600) as f64
                * em
                / face.units_per_em() as f64;
        let numbers: Vec<Vec<(String, Color)>> =
            (0..lines.len()).map(|i| vec![((from + i as i64).to_string(), color)]).collect();
        // Right-aligned, on the baselines of the code, GUTTER_GAP left of the code's pen.
        parts.push(paragraph(&numbers, o.font_size, step, |n| {
            -GUTTER_GAP - n.chars().count() as f64 * advance
        }));
    }
    parts.push(code_lines);
    let body = Mob::group(parts.iter().cloned());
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
    block.node_mut().children = std::iter::once(background).chain(parts).collect();
    block.move_to([0.0, 0.0])
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::color::WHITE;

    fn options(background: Background, numbers: bool) -> CodeOptions {
        CodeOptions {
            font_size: 24.0,
            line_spacing: 0.5,
            line_numbers: numbers.then_some((1, WHITE)),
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
        );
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
        assert!(c.get_center()[0].abs() < 1e-9 && c.get_center()[1].abs() < 1e-9);
        assert!(bg.width() > lines.width() + numbers.width() + 0.5);
    }

    #[test]
    fn the_window_has_three_buttons_on_its_panel() {
        let c = code(&[line("x")], &options(Background::Window, false));
        assert_eq!(c.children().len(), 2);
        let bg = c.child(0);
        let buttons = bg.child(0);
        assert_eq!(buttons.children().len(), 3);
        assert!(buttons.top() < bg.top() && buttons.bottom() > c.child(1).top());
        assert!(buttons.left() > bg.left());
    }
}
