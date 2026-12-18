//! Manim CE's tables and matrices: the grid of a table (`arrange_in_grid` with a buff for each
//! direction), `Table`, `Matrix` and the shape options that a table's lines and cells take.

use crate::color::Color;
use crate::geometry::{P, Vec2Ext};
use crate::mobject::Mob;
use crate::shapes::line;
use crate::{LEFT, ORIGIN, RIGHT};

/// The stroke and fill options of a shape (Manim's `StyleOptions`).
pub struct StyleOptions {
    /// The fill and stroke colour.
    pub color: Option<Color>,
    /// The fill colour.
    pub fill_color: Option<Color>,
    /// The fill opacity.
    pub fill_opacity: Option<f64>,
    /// The stroke colour.
    pub stroke_color: Option<Color>,
    /// The stroke width.
    pub stroke_width: Option<f64>,
    /// The stroke opacity.
    pub stroke_opacity: Option<f64>,
}

impl StyleOptions {
    /// Applies the options in Manim's order: the colour, the fill, then the stroke.
    fn apply(&self, mob: &Mob) {
        if let Some(c) = self.color {
            mob.set_color(c);
        }
        mob.restyle(true, |s| {
            if let Some(c) = self.fill_color {
                s.fill = c;
            }
            if let Some(o) = self.fill_opacity {
                s.fill_opacity = o;
            }
        });
        mob.restyle(true, |s| {
            if let Some(c) = self.stroke_color {
                s.stroke = c;
            }
            if let Some(w) = self.stroke_width {
                s.stroke_width = w;
            }
            if let Some(o) = self.stroke_opacity {
                s.stroke_opacity = o;
            }
        });
    }
}

/// The options of the grid of a table (Manim's `arrange_in_grid` keyword arguments).
pub struct GridOptions {
    /// The edge or corner of each cell that its entry goes to (the centre when it gives none).
    pub cell_alignment: P,
    /// One letter for each row: `u` (up), `c` (centre) or `d` (down).
    pub row_alignments: Option<String>,
    /// One letter for each column: `l` (left), `c` (centre) or `r` (right).
    pub col_alignments: Option<String>,
    /// The height of each row; None gives the tallest entry.
    pub row_heights: Option<Vec<Option<f64>>>,
    /// The width of each column; None gives the widest entry.
    pub col_widths: Option<Vec<Option<f64>>>,
    /// The gap between columns.
    pub h_buff: f64,
    /// The gap between rows.
    pub v_buff: f64,
}

/// The number of items of `m.split()`: the node itself when it has points, then its children.
fn length(m: &Mob) -> usize {
    usize::from(m.has_points()) + m.children().len()
}

/// `f(m)`, or 0 for a mobject with nothing to measure.
fn measure(m: &Mob, f: impl FnOnce(&Mob) -> f64) -> f64 {
    if m.has_points() || length(m) > 0 { f(m) } else { 0.0 }
}

fn char_at(s: Option<&String>, i: usize) -> Option<char> {
    s.and_then(|s| s.chars().nth(i))
}

/// Manim's `arrange_in_grid` with a buff for each direction: each cell as wide as its column
/// and as high as its row; an entry goes to the `cellAlignment` of its cell.
fn grid(table: &[Vec<Mob>], h_buff: f64, v_buff: f64, config: &GridOptions) {
    let rows = table.len();
    let cols = table.first().map_or(0, Vec::len);
    let heights: Vec<f64> = (0..rows)
        .map(|i| {
            config.row_heights.as_ref().and_then(|v| v.get(i).copied().flatten()).unwrap_or_else(
                || {
                    table
                        .get(i)
                        .map(|row| {
                            row.iter().map(|m| measure(m, |x| x.height())).fold(0.0, f64::max)
                        })
                        .unwrap_or(0.0)
                },
            )
        })
        .collect();
    let widths: Vec<f64> = (0..cols)
        .map(|j| {
            config.col_widths.as_ref().and_then(|v| v.get(j).copied().flatten()).unwrap_or_else(
                || {
                    table
                        .iter()
                        .map(|r| r.get(j).map_or(0.0, |m| measure(m, |x| x.width())))
                        .fold(0.0, f64::max)
                },
            )
        })
        .collect();
    let cell = config.cell_alignment;
    let mut y = 0.0;
    for (i, row) in table.iter().enumerate() {
        let h = heights[i];
        let mut x = 0.0;
        for (j, mob) in row.iter().enumerate() {
            let w = widths[j];
            let ax = match char_at(config.col_alignments.as_ref(), j) {
                Some('l') => -1.0,
                Some('c') => 0.0,
                Some('r') => 1.0,
                _ => cell[0],
            };
            let ay = match char_at(config.row_alignments.as_ref(), i) {
                Some('u') => 1.0,
                Some('c') => 0.0,
                Some('d') => -1.0,
                _ => cell[1],
            };
            let anchor: P = [x + w / 2.0 + (ax * w) / 2.0, y - h / 2.0 + (ay * h) / 2.0];
            if mob.has_points() || length(mob) > 0 {
                mob.shift(anchor.sub(mob.critical([ax, ay])));
            }
            x += w + h_buff;
        }
        y -= h + v_buff;
    }
}

/// The parts of a table made by [`table`].
pub struct TableResult {
    /// The table's group: the elements, then the horizontal lines and the vertical lines.
    pub root: Mob,
    /// The elements, labels included.
    pub elements: Mob,
    /// The entries without labels.
    pub elements_without_labels: Mob,
    /// The horizontal lines, as a group.
    pub horizontal_lines: Mob,
    /// The vertical lines, as a group.
    pub vertical_lines: Mob,
}

/// Manim's `Table`: arranges the entries in a grid with lines between the rows and the columns
/// and returns the table's groups and lines.
pub fn table(
    table: &[Vec<Mob>],
    original_row_lengths: &[u32],
    without_labels: &[Mob],
    h_buff: f64,
    v_buff: f64,
    grid_options: &GridOptions,
    include_outer_lines: bool,
    include_inner_lines: bool,
    line_style: &StyleOptions,
) -> Result<TableResult, String> {
    if let Some(&first) = original_row_lengths.first()
        && original_row_lengths.iter().any(|&n| n != first)
    {
        return Err("not all rows of the table have the same length".into());
    }
    let elements_without_labels = Mob::group(without_labels.iter().cloned());
    grid(table, h_buff, v_buff, grid_options);
    let all: Vec<Mob> = table.iter().flat_map(|row| row.iter().cloned()).collect();
    let drop_first = all.first().is_some_and(|m| !m.has_points() && length(m) == 0);
    let elements = Mob::group(if drop_first { all[1..].to_vec() } else { all });
    elements.move_to(ORIGIN);
    let row_groups: Vec<Mob> = table.iter().map(|row| Mob::group(row.clone())).collect();
    let cols = table.first().map_or(0, Vec::len);
    let col_groups: Vec<Mob> = (0..cols)
        .map(|j| {
            let cells: Vec<Mob> = table.iter().filter_map(|row| row.get(j).cloned()).collect();
            Mob::group(cells)
        })
        .collect();
    let left = elements.left() - h_buff / 2.0;
    let right = elements.right() + h_buff / 2.0;
    let make_line = |start: P, end: P| {
        let l = line(start, end);
        line_style.apply(&l);
        l
    };
    let mut horizontal: Vec<Mob> = Vec::new();
    if include_outer_lines
        && let (Some(first), Some(last)) = (row_groups.first(), row_groups.last())
    {
        horizontal.push(make_line(
            [left, first.top() + v_buff / 2.0],
            [right, first.top() + v_buff / 2.0],
        ));
        horizontal.push(make_line(
            [left, last.bottom() - v_buff / 2.0],
            [right, last.bottom() - v_buff / 2.0],
        ));
    }
    if include_inner_lines {
        for pair in row_groups.windows(2) {
            if let [a, b] = pair {
                let y = b.top() + (a.bottom() - b.top()) / 2.0;
                horizontal.push(make_line([left, y], [right, y]));
            }
        }
    }
    let top = elements.top() + v_buff / 2.0;
    let bottom = elements.bottom() - v_buff / 2.0;
    let mut vertical: Vec<Mob> = Vec::new();
    if include_outer_lines
        && let (Some(first), Some(last)) = (col_groups.first(), col_groups.last())
    {
        let x0 = first.left() - h_buff / 2.0;
        let x1 = last.right() + h_buff / 2.0;
        vertical.push(make_line([x0, top], [x0, bottom]));
        vertical.push(make_line([x1, top], [x1, bottom]));
    }
    if include_inner_lines {
        for pair in col_groups.windows(2) {
            if let [a, b] = pair {
                let x = b.left() + (a.right() - b.left()) / 2.0;
                vertical.push(make_line([x, bottom], [x, top]));
            }
        }
    }
    let horizontal_lines = Mob::group(horizontal.clone());
    let vertical_lines = Mob::group(vertical.clone());
    let mut root_children = Vec::with_capacity(1 + horizontal.len() + vertical.len());
    root_children.push(elements.clone());
    root_children.extend(horizontal);
    root_children.extend(vertical);
    let root = Mob::group(root_children);
    Ok(TableResult { root, elements, elements_without_labels, horizontal_lines, vertical_lines })
}

fn js_number(x: f64) -> String {
    if x == 0.0 {
        "0".into()
    } else if x.is_nan() {
        "NaN".into()
    } else if x.is_infinite() {
        if x > 0.0 { "Infinity".into() } else { "-Infinity".into() }
    } else {
        format!("{x}")
    }
}

/// The four corners of the cell at `pos` (`[row, column]`, from 1), with half of the table's
/// buffs around the entries (Manim `Table.get_cell`).
pub fn table_cell_points(
    table: &[Vec<Mob>],
    pos: (f64, f64),
    h_buff: f64,
    v_buff: f64,
) -> Result<Vec<P>, String> {
    let index = |v: f64| -> Option<usize> {
        if v.is_finite() && v >= 0.0 && v.fract() == 0.0 { Some(v as usize) } else { None }
    };
    let row_index = index(pos.0 - 1.0).filter(|&i| i < table.len());
    let cols = table.first().map_or(0, Vec::len);
    let col_index = index(pos.1 - 1.0).filter(|&j| j < cols);
    let (Some(ri), Some(ci)) = (row_index, col_index) else {
        return Err(format!(
            "the table has no cell at [{}, {}]",
            js_number(pos.0),
            js_number(pos.1)
        ));
    };
    let row = Mob::group(table.get(ri).cloned().unwrap_or_default());
    let cells: Vec<Mob> = table.iter().filter_map(|r| r.get(ci).cloned()).collect();
    let col = Mob::group(cells);
    let left = col.left() - h_buff / 2.0;
    let right = col.right() + h_buff / 2.0;
    let top = row.top() + v_buff / 2.0;
    let bottom = row.bottom() - v_buff / 2.0;
    Ok(vec![[left, top], [right, top], [right, bottom], [left, bottom]])
}

/// Places the entries of a matrix in a grid and returns them as a group, their height and the
/// number of rows of the brackets' LaTeX (Manim `Matrix`).
pub fn matrix_arrange(
    rows: &[Vec<Mob>],
    h_buff: f64,
    v_buff: f64,
    alignment: P,
) -> (Mob, f64, u32) {
    for (i, row) in rows.iter().enumerate() {
        for (j, mob) in row.iter().enumerate() {
            let target: P = [j as f64 * h_buff, -(i as f64) * v_buff];
            mob.shift(target.sub(mob.critical(alignment)));
        }
    }
    let entries: Vec<Mob> = rows.iter().flat_map(|row| row.iter().cloned()).collect();
    let elements = Mob::group(entries);
    let height = elements.height();
    let n = (height / 0.5977).floor() as u32 + 1;
    (elements, height, n)
}

/// Places the brackets of a matrix around its entries and returns the matrix's group (Manim
/// `Matrix`).
pub fn matrix_brackets(
    elements: &Mob,
    left: &Mob,
    right: &Mob,
    brackets: &Mob,
    height: f64,
    stretch: bool,
    bracket_v_buff: f64,
    bracket_h_buff: f64,
) -> Mob {
    if stretch {
        brackets.stretch_to_fit_height(height + 2.0 * bracket_v_buff, ORIGIN);
    }
    left.next_to(elements, LEFT, bracket_h_buff);
    right.next_to(elements, RIGHT, bracket_h_buff);
    let root = Mob::group([elements.clone(), left.clone(), right.clone()]);
    root.move_to(ORIGIN);
    root
}
