//! The layout audits of `engine.py`, with the same rules and messages: `audit` after
//! every animation, `audit_still` on held frames, `audit_duplicates`, the canvas checks
//! (`measure`, `judge_canvas`) and the BRIEF check (`note_removed`).

use std::collections::HashMap;

use lonim_core::geometry::{crosses_box, near_box, straight_pieces};
use lonim_core::{Mob, P, Vec2Ext};

use crate::labels::{MAX_LABEL_WORDS, echoes, py_repr, words};
use crate::scene::Scene;
use crate::text::Place;

/// Text must stay inside |x| ≤ FRAME_X and |y| ≤ FRAME_Y.
pub const FRAME_X: f64 = 7.05;
/// See [`FRAME_X`].
pub const FRAME_Y: f64 = 3.95;
/// Text nearer than this to other text is a collision.
pub const TEXT_GAP: f64 = 0.06;
/// A line ending this close to a label is its leader.
pub const LEADER: f64 = 0.2;
/// Smallest font size.
pub const MIN_FONT: f64 = 14.0;
/// Seconds text must stay readable.
pub const MIN_VISIBLE: f64 = 1.5;
/// Most labels on screen at once.
pub const MAX_LABELS: usize = 8;
/// Width and height a full canvas should reach.
pub const MIN_CANVAS: (f64, f64) = (8.0, 3.6);
/// A canvas centre below this leaves the upper frame empty.
pub const LOWEST_CENTER: f64 = -1.2;
/// Opacity range that reads as a leftover ghost.
pub const GHOST: (f64, f64) = (0.05, 0.6);

/// Width, height and centre y of the fullest frame of the current canvas.
pub type Extent = (f64, f64, f64);

/// LAYOUT messages by key, in first-insertion order (Python's dict).
/// Each message starts with the scene line of the call that raised it.
#[derive(Default, Debug)]
pub struct Layout {
    entries: Vec<(String, Place, String)>,
    /// The scene line of the current call (the `play` or `hold` being audited).
    pub place: Place,
}

/// The stable code of a layout finding, from the kind in its key (`overlap|…`).
fn code(key: &str) -> &'static str {
    match key.split('|').next().unwrap_or("") {
        "brief" => "W-LINT-BRIEF",
        "small" => "W-LINT-SMALL",
        "low" => "W-LINT-LOW",
        "crowded" => "W-LINT-CROWDED",
        "raw" => "W-LINT-RAW-TEXT",
        "long" => "W-LINT-LONG-LABEL",
        "echo" => "W-LINT-ECHO",
        "tiny" => "W-LINT-TINY-TEXT",
        "frame" => "W-LINT-OFF-FRAME",
        "arrow" => "W-LINT-ARROW-CROSSES-TEXT",
        "line" => "W-LINT-LINE-CROSSES-TEXT",
        "through" => "W-LINT-ARROW-THROUGH-BOX",
        "overlap" => "W-LINT-OVERLAP",
        "sheet" => "W-LINT-COMPONENT",
        "ghost" => "W-LINT-GHOST",
        "straddle" => "W-LINT-STRADDLE",
        "duplicate" => "W-LINT-DUPLICATE",
        "label" => "W-LINT-LABEL",
        _ => "W-LINT-LAYOUT",
    }
}

impl Layout {
    /// Keeps the first message of a key (`dict.setdefault`).
    pub fn setdefault(&mut self, key: String, message: String) {
        if !self.entries.iter().any(|(k, _, _)| *k == key) {
            self.entries.push((key, self.place.clone(), message));
        }
    }
    /// Sets the message of a key, keeping its place (`dict[key] = ...`).
    pub fn set(&mut self, key: String, message: String) {
        match self.entries.iter_mut().find(|(k, _, _)| *k == key) {
            Some(entry) => {
                entry.1 = self.place.clone();
                entry.2 = message;
            }
            None => self.entries.push((key, self.place.clone(), message)),
        }
    }
    /// The findings, in order, each at the line of the call that showed it.
    pub fn diagnostics(&self) -> Vec<lonim_diagnostic::Diagnostic> {
        self.entries
            .iter()
            .map(|(key, place, message)| {
                lonim_diagnostic::Diagnostic::warning(code(key), message.trim_start())
                    .at(place.clone())
            })
            .collect()
    }
}

/// The bounds of one object, measured once per audit (engine.py `Box`).
#[derive(Clone, Copy, Debug)]
pub struct Bx {
    /// Centre x.
    pub x: f64,
    /// Centre y.
    pub y: f64,
    /// Width.
    pub width: f64,
    /// Height.
    pub height: f64,
}

impl Bx {
    fn of(m: &Mob) -> Bx {
        match m.bounds() {
            None => Bx { x: 0.0, y: 0.0, width: 0.0, height: 0.0 },
            Some((lo, hi)) => Bx {
                x: (lo[0] + hi[0]) / 2.0,
                y: (lo[1] + hi[1]) / 2.0,
                width: hi[0] - lo[0],
                height: hi[1] - lo[1],
            },
        }
    }
    fn left(&self) -> f64 {
        self.x - self.width / 2.0
    }
    fn right(&self) -> f64 {
        self.x + self.width / 2.0
    }
    fn bottom(&self) -> f64 {
        self.y - self.height / 2.0
    }
    fn top(&self) -> f64 {
        self.y + self.height / 2.0
    }
}

/// `Boxes`: one [`Bx`] per object for one audit of an unchanging frame.
#[derive(Default)]
struct Boxes(HashMap<usize, Bx>);

impl Boxes {
    fn get(&mut self, m: &Mob) -> Bx {
        *self.0.entry(m.id()).or_insert_with(|| Bx::of(m))
    }
}

/// `a` and `b` overlap by more than `margin`.
pub fn overlaps(a: &Bx, b: &Bx, margin: f64) -> bool {
    (a.x - b.x).abs() < (a.width + b.width) / 2.0 - margin
        && (a.y - b.y).abs() < (a.height + b.height) / 2.0 - margin
}

/// `inner` lies inside `outer` (with 0.01 slack).
pub fn contains(outer: &Bx, inner: &Bx) -> bool {
    inner.left() >= outer.left() - 0.01
        && inner.right() <= outer.right() + 0.01
        && inner.bottom() >= outer.bottom() - 0.01
        && inner.top() <= outer.top() + 0.01
}

/// `point` lies inside `b` grown by `margin`.
pub fn inside(point: P, b: &Bx, margin: f64) -> bool {
    (point[0] - b.x).abs() < b.width / 2.0 + margin
        && (point[1] - b.y).abs() < b.height / 2.0 + margin
}

fn stamp(time: f64) -> String {
    format!("{time:6.1}s")
}

fn texts_in(m: &Mob) -> Vec<String> {
    m.family().iter().filter(|p| p.is_text()).map(Mob::text).collect()
}

fn source_or_text(t: &Mob) -> String {
    let info = t.text_info().unwrap_or_else(|| panic!("not text"));
    info.source.unwrap_or(info.text)
}

fn round1(x: f64) -> String {
    crate::labels::py_float(crate::labels::py_round(x, 1))
}

impl Scene {
    /// The text on screen that a viewer reads: drawn, and not chrome (`exempt`).
    pub(crate) fn screen_texts(&self) -> Vec<String> {
        self.family_members()
            .into_iter()
            .filter(|p| p.is_text() && p.drawn_fill_opacity() > 0.2 && !p.flags().exempt)
            .map(|t| source_or_text(&t))
            .collect()
    }

    fn family_members(&self) -> Vec<Mob> {
        self.stage.family()
    }

    fn arrows(&self) -> Vec<Mob> {
        self.family_members()
            .into_iter()
            .filter(|p| p.is_arrow() && p.stroke_opacity() > 0.2)
            .collect()
    }

    fn nodes(&self) -> Vec<Mob> {
        self.family_members()
            .into_iter()
            .filter(|p| p.flags().node && p.stroke_opacity() > 0.2)
            .collect()
    }

    /// Straight stroked pieces on screen (lines, box edges, dashes) as `(start, end,
    /// owner)`. Arrows and text are audited separately; curves are left out.
    fn strokes(&self) -> Vec<(P, P, Mob)> {
        let mut out = Vec::new();
        let mut stack = self.stage.mobjects.clone();
        while let Some(m) = stack.pop() {
            if m.is_arrow() || m.is_text() {
                continue;
            }
            let f = m.flags();
            if f.dim_ok || f.exempt || f.strike {
                continue;
            }
            stack.extend(m.children());
            if m.has_points() && m.stroke_opacity() > 0.2 && m.stroke_width() > 0.0 {
                for (a, b) in straight_pieces(&m.bezier_tuples(), 0.01) {
                    out.push((a, b, m.clone()));
                }
            }
        }
        out
    }

    /// Leaves on screen; `allow_dim=false` skips anything under a `dim_ok` (or
    /// `exempt`) parent. Text is one leaf.
    fn visible_leaves(&self, allow_dim: bool) -> Vec<Mob> {
        let mut out = Vec::new();
        let mut stack: Vec<(Mob, bool)> =
            self.stage.mobjects.iter().map(|m| (m.clone(), false)).collect();
        while let Some((m, dim)) = stack.pop() {
            let f = m.flags();
            let dim = dim || f.dim_ok || f.exempt;
            if dim && !allow_dim {
                continue;
            }
            let children = m.children();
            if !children.is_empty() && !m.is_text() {
                stack.extend(children.into_iter().map(|c| (c, dim)));
            } else if (m.has_points() || m.is_text())
                && m.fill_opacity().max(m.stroke_opacity()) > 0.05
            {
                out.push(m);
            }
        }
        out
    }

    /// Flags anything taken off screen before a viewer could read it.
    pub(crate) fn note_removed(&mut self, m: &Mob) {
        let Some((since, _)) = self.shown_at.remove(&m.id()) else { return };
        let shown = self.time() - since;
        let words = texts_in(m);
        if let Some(first) = words.first()
            && shown < MIN_VISIBLE
        {
            let message =
                format!("{} brief: {} visible {shown:.1}s", stamp(self.time()), py_repr(first));
            self.layout.set(format!("brief|{}", m.id()), message);
        }
    }

    /// Tracks the fullest frame of the current canvas (header and notes excluded).
    pub(crate) fn measure(&mut self) {
        let mut parts = Vec::new();
        for m in self.canvas().children() {
            if m.flags().exempt {
                continue;
            }
            for p in m.family() {
                if p.node().children.is_empty()
                    && p.has_points()
                    && !p.flags().exempt
                    && p.fill_opacity().max(p.stroke_opacity()) > 0.05
                    && p.x().abs() < 9.0
                    && p.y().abs() < 6.0
                {
                    parts.push(p);
                }
            }
        }
        if parts.is_empty() {
            return;
        }
        let left = parts.iter().map(Mob::left).fold(f64::INFINITY, f64::min);
        let right = parts.iter().map(Mob::right).fold(f64::NEG_INFINITY, f64::max);
        let bottom = parts.iter().map(Mob::bottom).fold(f64::INFINITY, f64::min);
        let top = parts.iter().map(Mob::top).fold(f64::NEG_INFINITY, f64::max);
        let frame = (right - left, top - bottom, (top + bottom) / 2.0);
        if self.extent.is_none_or(|e| frame.0 * frame.1 > e.0 * e.1) {
            self.extent = Some(frame);
        }
    }

    /// A finished canvas must use the frame: large enough, not crowded low.
    pub(crate) fn judge_canvas(&mut self) {
        let Some((width, height, centre)) = self.extent.take() else { return };
        let s = stamp(self.time());
        let second = self.time().round_ties_even() as i64;
        if width < MIN_CANVAS.0 && height < MIN_CANVAS.1 {
            self.layout.set(
                format!("small|{second}"),
                format!(
                    "{s} small canvas {width:.1}×{height:.1} (reach {}×{}): scale the diagram up",
                    crate::labels::py_float(MIN_CANVAS.0),
                    crate::labels::py_float(MIN_CANVAS.1)
                ),
            );
        }
        if centre < LOWEST_CENTER {
            self.layout.set(
                format!("low|{second}"),
                format!("{s} canvas sits low (centre y={centre:.1}): move it up"),
            );
        }
    }

    /// The checks after every animation (engine.py `audit`).
    pub(crate) fn audit(&mut self) {
        let mut boxes = Boxes::default();
        let time = self.time();
        let s = stamp(time);
        let texts: Vec<Mob> = self
            .family_members()
            .into_iter()
            .filter(|p| p.is_text() && p.drawn_fill_opacity() > 0.2)
            .filter(|p| boxes.get(p).width > 0.05)
            .collect();
        // Text that fades out (rather than being removed) also needs reading time.
        let visible: Vec<&Mob> = texts.iter().filter(|t| !t.flags().exempt).collect();
        let visible_ids: Vec<usize> = visible.iter().map(|t| t.id()).collect();
        let mut kept = Vec::new();
        for (key, since, text) in std::mem::take(&mut self.text_since) {
            if visible_ids.contains(&key) {
                kept.push((key, since, text));
            } else if time - since < MIN_VISIBLE && time > since {
                self.layout.setdefault(
                    format!("brief|{key}"),
                    format!("{s} brief: {} readable {:.1}s", py_repr(&text), time - since),
                );
            }
        }
        self.text_since = kept;
        for t in &visible {
            if !self.text_since.iter().any(|(k, _, _)| *k == t.id()) {
                self.text_since.push((t.id(), self.last_play_start, t.text()));
            }
        }
        let narration: String =
            self.cues.iter().map(|c| c.text.as_str()).collect::<Vec<_>>().join(" ");
        let labels: Vec<Mob> = texts.iter().filter(|t| !t.flags().exempt).cloned().collect();
        if labels.len() > MAX_LABELS {
            self.layout.setdefault(
                format!("crowded|{}", time.round_ties_even() as i64),
                format!("{s} {} labels on screen (max {MAX_LABELS}): retire some", labels.len()),
            );
        }
        for t in &labels {
            let info = t.text_info().unwrap();
            let Some(source) = info.source else {
                self.layout.setdefault(
                    format!("raw|{}", info.text),
                    format!("{s} raw Text, use kit.T: {}", py_repr(&info.text)),
                );
                continue;
            };
            if words(&source).len() > MAX_LABEL_WORDS {
                self.layout.setdefault(
                    format!("long|{source}"),
                    format!("{s} label over {MAX_LABEL_WORDS} words: {}", py_repr(&source)),
                );
            }
            if echoes(&source, &narration) {
                self.layout.setdefault(
                    format!("echo|{source}"),
                    format!("{s} label repeats narration: {}", py_repr(&source)),
                );
            }
        }
        for t in &texts {
            let size = t.font_size();
            if size < MIN_FONT {
                self.layout.setdefault(
                    format!("tiny|{}", t.text()),
                    format!("{s} tiny text ({size:.0}): {}", py_repr(&t.text())),
                );
            }
            let b = boxes.get(t);
            if b.x.abs() + b.width / 2.0 > FRAME_X || b.y.abs() + b.height / 2.0 > FRAME_Y {
                self.layout.setdefault(
                    format!("frame|{}", t.text()),
                    format!("{s} off-frame: {}", py_repr(&t.text())),
                );
            }
        }
        let arrows = self.arrows();
        for line in &arrows {
            let (start, end) = (line.start(), line.end());
            for t in &texts {
                let b = boxes.get(t);
                if (2..23).any(|k| inside(start.add(end.sub(start).mul(k as f64 / 24.0)), &b, 0.02))
                {
                    let key = format!("arrow|{}|{:.2}|{:.2}", t.text(), start[0], start[1]);
                    self.layout
                        .setdefault(key, format!("{s} arrow crosses text: {}", py_repr(&t.text())));
                }
            }
        }
        // A Text's own opacity can lag its glyphs after a Transform; the glyphs show.
        let shown: Vec<Mob> = labels
            .iter()
            .filter(|t| {
                t.family_with_points().iter().map(Mob::fill_opacity).fold(0.0, f64::max) > 0.2
            })
            .cloned()
            .collect();
        for (start, end, owner) in self.strokes() {
            let ob = boxes.get(&owner);
            for t in &shown {
                let b = boxes.get(t);
                if contains(&ob, &b) {
                    continue; // the label's own container
                }
                let rect = (b.x, b.y, b.width / 2.0 - 0.02, b.height / 2.0 - 0.02);
                if !owner.is_closed()
                    && (near_box(start, rect, LEADER) || near_box(end, rect, LEADER))
                {
                    continue; // a leader line ending at the label
                }
                if crosses_box(start, end, rect) {
                    let key = format!("line|{}|{}", t.text(), owner.id());
                    self.layout
                        .setdefault(key, format!("{s} line crosses text: {}", py_repr(&t.text())));
                }
            }
        }
        let nodes = self.nodes();
        for line in &arrows {
            let (start, end) = (line.start(), line.end());
            for n in &nodes {
                let b = boxes.get(n);
                if inside(start, &b, 0.12) || inside(end, &b, 0.12) {
                    continue;
                }
                if (2..23)
                    .any(|k| inside(start.add(end.sub(start).mul(k as f64 / 24.0)), &b, -0.03))
                {
                    let name = match texts_in(n).first() {
                        Some(w) => py_repr(w),
                        None => format!("({}, {})", round1(b.x), round1(b.y)),
                    };
                    let key = format!("through|{}|{:.2}|{:.2}", n.id(), start[0], start[1]);
                    self.layout.setdefault(key, format!("{s} arrow passes through box {name}"));
                }
            }
        }
        for (i, a) in texts.iter().enumerate() {
            for b in &texts[i + 1..] {
                let (p, q) = (boxes.get(a), boxes.get(b));
                let dx = (p.width + q.width) / 2.0 - (p.x - q.x).abs();
                let dy = (p.height + q.height) / 2.0 - (p.y - q.y).abs();
                if dx > -TEXT_GAP && dy > -TEXT_GAP {
                    let (ta, tb) = (a.text(), b.text());
                    let (lo, hi) = if ta <= tb { (&ta, &tb) } else { (&tb, &ta) };
                    self.layout.setdefault(
                        format!("overlap|{lo}|{hi}"),
                        format!("{s} text overlap: {} / {}", py_repr(&ta), py_repr(&tb)),
                    );
                }
            }
        }
    }

    /// Checks for a frame that stays on screen for `seconds`: component problems
    /// (balance sheets), ghosts, labels straddling boxes, duplicate labels.
    pub(crate) fn audit_still(&mut self, seconds: f64) {
        let mut boxes = Boxes::default();
        let s = stamp(self.time());
        for m in self.family_members() {
            if let Some(problem) = m.component().and_then(|c| c.still_problem()) {
                self.layout.setdefault(
                    format!("sheet|{}|{problem}", m.id()),
                    format!("{s} {problem} for {seconds:.1}s"),
                );
            }
        }
        if seconds >= 1.0 {
            for leaf in self.visible_leaves(false) {
                let opacity = leaf.fill_opacity().max(leaf.stroke_opacity());
                if GHOST.0 < opacity && opacity < GHOST.1 {
                    let name = match leaf.text_info() {
                        Some(info) => info.source.unwrap_or(info.text),
                        None => leaf.class_name().to_string(),
                    };
                    self.layout.setdefault(
                        format!("ghost|{}", leaf.id()),
                        format!(
                            "{s} ghost at opacity {opacity:.2}: {} (remove it, or mark it dim_ok)",
                            py_repr(&name)
                        ),
                    );
                }
            }
        }
        let nodes = self.nodes();
        let texts: Vec<Mob> = self
            .visible_leaves(true)
            .into_iter()
            .filter(|t| t.is_text() && !t.flags().exempt)
            .collect();
        self.audit_duplicates(&s, &mut boxes);
        for t in &texts {
            for n in &nodes {
                if n.contains(t) {
                    continue;
                }
                let (bt, bn) = (boxes.get(t), boxes.get(n));
                if overlaps(&bt, &bn, 0.02) && !contains(&bn, &bt) {
                    let name = texts_in(n).first().cloned().unwrap_or_default();
                    self.layout.setdefault(
                        format!("straddle|{}|{}", t.id(), n.id()),
                        format!(
                            "{s} label {} collides with box {}",
                            py_repr(&source_or_text(t)),
                            py_repr(&name)
                        ),
                    );
                }
            }
        }
    }

    /// One word, one object: the same label text on two visible objects at once. A
    /// value repeated down one column (same centre x, same height) is a table entry.
    fn audit_duplicates(&mut self, s: &str, boxes: &mut Boxes) {
        let mut seen: Vec<(String, Vec<Mob>)> = Vec::new();
        for t in self.visible_leaves(false) {
            if !t.is_text() || t.fill_opacity() <= 0.2 || boxes.get(&t).width <= 0.05 {
                continue;
            }
            let name =
                source_or_text(&t).to_lowercase().split_whitespace().collect::<Vec<_>>().join(" ");
            let bt = boxes.get(&t);
            if let Some((_, others)) = seen.iter().find(|(n, _)| *n == name) {
                for other in others {
                    let bo = boxes.get(other);
                    let column = (bo.x - bt.x).abs() < 0.05 && (bo.height - bt.height).abs() < 0.01;
                    if !column && !overlaps(&bo, &bt, 0.02) {
                        self.layout.setdefault(
                            format!("duplicate|{name}"),
                            format!("{s} duplicate label: {} names two objects", py_repr(&name)),
                        );
                    }
                }
            }
            match seen.iter_mut().find(|(n, _)| *n == name) {
                Some((_, list)) => list.push(t),
                None => seen.push((name, vec![t])),
            }
        }
    }
}
