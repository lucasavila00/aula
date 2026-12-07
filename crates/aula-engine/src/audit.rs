//! The layout audits of the order pass: `audit` after every animation, and the BRIEF check
//! (`note_removed`). The order pass has no clock: a text is brief when it leaves in the move
//! that shows it, so it is never on screen at the end of a move.

use std::collections::HashMap;

use aula_core::text::missing_glyphs;
use aula_core::{Mob, P, Vec2Ext};

use crate::camera::View;
use crate::chapter::Chapter;

/// A text in a message: quoted, with escapes.
fn debug(text: &str) -> String {
    format!("{text:?}")
}
use crate::text::Place;

/// Text must stay inside |x| ≤ FRAME_X and |y| ≤ FRAME_Y.
pub(crate) const FRAME_X: f64 = 7.05;
/// See [`FRAME_X`].
pub(crate) const FRAME_Y: f64 = 3.95;
/// Text nearer than this to other text is a collision.
pub(crate) const TEXT_GAP: f64 = 0.06;
/// Smallest font size.
pub(crate) const MIN_FONT: f64 = 14.0;

/// LAYOUT messages by key, in the order of their first message.
/// Each message starts with the chapter line of the call that raised it.
#[derive(Default, Debug)]
pub(crate) struct Layout {
    entries: Vec<(String, Place, String)>,
    /// The chapter line of the current call (the `play` or `hold` being audited).
    pub(crate) place: Place,
}

/// The stable code of a layout finding, from the kind in its key (`overlap|…`).
fn layout_code(key: &str) -> &'static str {
    match key.split('|').next().unwrap_or("") {
        "brief" => "layout-brief",
        "tiny" => "layout-tiny",
        "glyph" => "layout-glyph",
        "frame" => "layout-frame",
        "arrow" => "layout-arrow",
        "overlap" => "layout-overlap",
        "shape" => "layout-shape",
        "camera-frame" => "layout-camera-frame",
        "camera-chrome" => "layout-camera-chrome",
        _ => unreachable!("no code for the layout key {key}"),
    }
}

/// The fix of a layout finding, from the kind in its key (`overlap|…`).
fn fix(key: &str) -> &'static str {
    match key.split('|').next().unwrap_or("") {
        "brief" => "keep the text on screen until a later move, or do not show it",
        "tiny" => "make the font size larger",
        "glyph" => "use characters that the font has, or draw the symbol as a shape",
        "frame" => "move the text into the frame",
        "arrow" => "move the arrow or the text",
        "overlap" => "move one of the texts",
        "shape" => "move the text clear of the box, or fade the box before the caption",
        "camera-frame" => {
            "move it further into the frame, or give the chapter a camera mode that moves less (`breathe`, `drift` or `off`)"
        }
        "camera-chrome" => {
            "move it away from the docked heading, or give the chapter a camera mode that moves less (`breathe`, `drift` or `off`)"
        }
        _ => unreachable!("no fix for the layout key {key}"),
    }
}

impl Layout {
    /// Keeps the first message of a key.
    pub(crate) fn keep_first(&mut self, key: String, message: String) {
        if !self.entries.iter().any(|(k, _, _)| *k == key) {
            self.entries.push((key, self.place.clone(), message));
        }
    }
    /// Sets the message of a key, keeping its order.
    pub(crate) fn set(&mut self, key: String, message: String) {
        match self.entries.iter_mut().find(|(k, _, _)| *k == key) {
            Some(entry) => {
                entry.1 = self.place.clone();
                entry.2 = message;
            }
            None => self.entries.push((key, self.place.clone(), message)),
        }
    }
    /// The findings, in order, each at the line of the call that showed it. A finding with the
    /// message and the place of one before it (a text and the group that holds it) is dropped.
    pub fn diagnostics(&self) -> Vec<aula_diagnostic::Diagnostic> {
        let mut seen: Vec<(&Place, &String)> = vec![];
        self.entries
            .iter()
            .filter(|(_, place, message)| {
                let new = !seen.contains(&(place, message));
                seen.push((place, message));
                new
            })
            .map(|(key, place, message)| {
                aula_diagnostic::Diagnostic::warning(message.trim_start())
                    .code(layout_code(key))
                    .at(place.clone())
                    .hint(fix(key))
            })
            .collect()
    }
}

/// The bounds of one object, measured once per audit.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Bx {
    /// Centre x.
    pub(crate) x: f64,
    /// Centre y.
    pub(crate) y: f64,
    /// Width.
    pub(crate) width: f64,
    /// Height.
    pub(crate) height: f64,
}

impl Bx {
    /// The box where the camera `view` puts it.
    fn seen(&self, view: &View) -> Bx {
        let [x, y] = view.apply([self.x, self.y]);
        let k = 1.0 + view.zoom;
        Bx { x, y, width: self.width * k, height: self.height * k }
    }

    /// The box is inside the frame of the text checks ([`FRAME_X`], [`FRAME_Y`]).
    fn in_frame(&self) -> bool {
        self.x.abs() + self.width / 2.0 <= FRAME_X && self.y.abs() + self.height / 2.0 <= FRAME_Y
    }

    fn from_corners(lo: P, hi: P) -> Bx {
        Bx {
            x: (lo[0] + hi[0]) / 2.0,
            y: (lo[1] + hi[1]) / 2.0,
            width: hi[0] - lo[0],
            height: hi[1] - lo[1],
        }
    }

    fn of(m: &Mob) -> Bx {
        match m.bounds() {
            None => Bx { x: 0.0, y: 0.0, width: 0.0, height: 0.0 },
            Some((lo, hi)) => Bx::from_corners(lo, hi),
        }
    }

    /// The node's own path box (no children): a shape's stroke/fill region.
    fn own(m: &Mob) -> Bx {
        match m.own_bounds() {
            None => Bx { x: 0.0, y: 0.0, width: 0.0, height: 0.0 },
            Some((lo, hi)) => Bx::from_corners(lo, hi),
        }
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

/// `point` lies inside `b` grown by `margin`.
pub(crate) fn inside(point: P, b: &Bx, margin: f64) -> bool {
    (point[0] - b.x).abs() < b.width / 2.0 + margin
        && (point[1] - b.y).abs() < b.height / 2.0 + margin
}

/// The boxes of a text for the overlap test: one for each line of a paragraph (the code lines
/// and the line numbers of `Code`), so that a label can sit in the empty space of a line. Any
/// other text is one box. A line with no characters has no box.
fn pieces(boxes: &mut Boxes, t: &Mob) -> Vec<Bx> {
    if t.class_name() == "Paragraph" {
        t.children().iter().filter(|l| l.bounds().is_some()).map(|l| boxes.get(l)).collect()
    } else {
        vec![boxes.get(t)]
    }
}

/// `p` and `q` are nearer than [`TEXT_GAP`].
fn touch(p: &Bx, q: &Bx) -> bool {
    let dx = (p.width + q.width) / 2.0 - (p.x - q.x).abs();
    let dy = (p.height + q.height) / 2.0 - (p.y - q.y).abs();
    dx > -TEXT_GAP && dy > -TEXT_GAP
}

/// The axis-aligned boxes share a positive area. Edges that only touch do not count.
fn overlap(p: &Bx, q: &Bx) -> bool {
    let dx = (p.width + q.width) / 2.0 - (p.x - q.x).abs();
    let dy = (p.height + q.height) / 2.0 - (p.y - q.y).abs();
    dx > 0.0 && dy > 0.0
}

/// `inner` lies fully inside `outer` (edges inclusive): a label drawn in its box.
fn covers(outer: &Bx, inner: &Bx) -> bool {
    let left = |b: &Bx| b.x - b.width / 2.0;
    let right = |b: &Bx| b.x + b.width / 2.0;
    let bottom = |b: &Bx| b.y - b.height / 2.0;
    let top = |b: &Bx| b.y + b.height / 2.0;
    left(inner) >= left(outer)
        && right(inner) <= right(outer)
        && bottom(inner) >= bottom(outer)
        && top(inner) <= top(outer)
}

/// A visible 2D painted region: closed outline, fill, or image. Open strokes (lines, arrow
/// shafts) are not regions; the arrow check samples the shaft. New closed or filled kinds
/// match this test with no kind list to maintain.
fn is_region(m: &Mob) -> bool {
    if !m.has_points() || m.is_text() {
        return false;
    }
    let fill = m.fill_opacity();
    let stroke = m.stroke_opacity();
    if fill <= 0.2 && stroke <= 0.2 {
        return false;
    }
    m.is_closed() || fill > 0.2 || m.is_image()
}

impl Chapter {
    fn family_members(&self) -> Vec<Mob> {
        self.stage.family()
    }

    fn arrows(&self) -> Vec<Mob> {
        self.family_members()
            .into_iter()
            .filter(|p| p.is_arrow() && p.stroke_opacity() > 0.2)
            .collect()
    }

    /// Flags anything taken off screen before a viewer could read it.
    /// `after` holds the ids of every object on the stage after the play: a text that is still
    /// there (in another group) did not leave.
    pub(crate) fn note_removed(&mut self, m: &Mob, after: &[usize]) {
        let Some((since, _)) = self.shown_at.remove(&m.id()) else { return };
        let words: Vec<String> = m
            .family()
            .iter()
            .filter(|p| p.is_text() && !after.contains(&p.id()))
            .map(Mob::text)
            .collect();
        if let Some(first) = words.first()
            && since == self.moment()
        {
            let message = format!("brief: {} leaves in the move that shows it", debug(first));
            self.layout.set(format!("brief|{}", m.id()), message);
        }
    }

    /// The checks after every animation.
    pub(crate) fn audit(&mut self) {
        let mut boxes = Boxes::default();
        let now = self.moment();
        let texts: Vec<Mob> = self
            .family_members()
            .into_iter()
            .filter(|p| p.is_text() && p.drawn_fill_opacity() > 0.2)
            .filter(|p| boxes.get(p).width > 0.05)
            .collect();
        // Text that fades out (rather than being removed) also needs reading time. The
        // chrome (the chapter card) has its own timing.
        let chrome: Vec<usize> =
            self.chrome.iter().flat_map(|m| m.family()).map(|m| m.id()).collect();
        let visible: Vec<&Mob> = texts.iter().filter(|t| !chrome.contains(&t.id())).collect();
        self.record_screen(&visible);
        let visible_ids: Vec<usize> = visible.iter().map(|t| t.id()).collect();
        let mut kept = Vec::new();
        for (key, since, text) in std::mem::take(&mut self.text_since) {
            if visible_ids.contains(&key) {
                kept.push((key, since, text));
            } else if since == now {
                self.layout.keep_first(
                    format!("brief|{key}"),
                    format!("brief: {} leaves in the move that shows it", debug(&text)),
                );
            }
        }
        self.text_since = kept;
        for t in &visible {
            if !self.text_since.iter().any(|(k, _, _)| *k == t.id()) {
                self.text_since.push((t.id(), now, t.text()));
            }
        }
        for t in &texts {
            let size = t.font_size();
            if size < MIN_FONT {
                self.layout.keep_first(
                    format!("tiny|{}", t.text()),
                    format!("tiny text ({size:.0}): {}", debug(&t.text())),
                );
            }
            let missing: String = missing_glyphs(&t.text()).into_iter().collect();
            if !missing.is_empty() {
                self.layout.keep_first(
                    format!("glyph|{}", t.text()),
                    format!(
                        "no glyph for {} (a box is drawn): {}",
                        debug(&missing),
                        debug(&t.text())
                    ),
                );
            }
            let b = boxes.get(t);
            if b.x.abs() + b.width / 2.0 > FRAME_X || b.y.abs() + b.height / 2.0 > FRAME_Y {
                self.layout.keep_first(
                    format!("frame|{}", t.text()),
                    format!("off-frame: {}", debug(&t.text())),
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
                        .keep_first(key, format!("arrow crosses text: {}", debug(&t.text())));
                }
            }
        }
        let parts: Vec<Vec<Bx>> = texts.iter().map(|t| pieces(&mut boxes, t)).collect();
        for (i, a) in texts.iter().enumerate() {
            for (j, b) in texts.iter().enumerate().skip(i + 1) {
                if parts[i].iter().any(|p| parts[j].iter().any(|q| touch(p, q))) {
                    let (ta, tb) = (a.text(), b.text());
                    let (lo, hi) = if ta <= tb { (&ta, &tb) } else { (&tb, &ta) };
                    self.layout.keep_first(
                        format!("overlap|{lo}|{hi}"),
                        format!("text overlap: {} / {}", debug(&ta), debug(&tb)),
                    );
                }
            }
        }
        // Text vs every visible painted region. Glyphs under a text and tips under an arrow are
        // skipped (those families already have their own checks). A label fully inside a region
        // is intentional; a partial cross of glyph boxes with a foreign region's stroke/fill is not.
        let regions: Vec<(usize, Bx)> = self
            .family_members()
            .into_iter()
            .filter(is_region)
            .filter(|m| !texts.iter().any(|t| t.contains(m)))
            .filter(|m| !arrows.iter().any(|a| a.contains(m)))
            .filter_map(|m| {
                let b = Bx::own(&m);
                (b.width > 0.0 && b.height > 0.0).then_some((m.id(), b))
            })
            .collect();
        for (i, t) in texts.iter().enumerate() {
            for (id, shape) in &regions {
                if parts[i].iter().any(|piece| overlap(piece, shape) && !covers(shape, piece)) {
                    self.layout.keep_first(
                        format!("shape|{}|{id}", t.text()),
                        format!("text overlaps shape: {}", debug(&t.text())),
                    );
                }
            }
        }
    }
}

impl Chapter {
    /// The check of the camera mode, on the last picture of the chapter (the order pass): the
    /// camera at the most of the mode ([`crate::camera::CameraMode::most`]) must not push a text
    /// or a shape out of the frame, or onto the chrome (the docked heading). A text or a shape
    /// that is already out of the frame, or already on the chrome, is not a finding here.
    pub(crate) fn audit_camera(&mut self) {
        let views = self.camera_mode().most();
        if views.is_empty() {
            return;
        }
        let name = self.camera_mode().name;
        let chrome_ids: Vec<usize> =
            self.chrome.iter().flat_map(|m| m.family()).map(|m| m.id()).collect();
        let members = self.family_members();
        let texts: Vec<Mob> = members
            .iter()
            .filter(|p| p.is_text() && p.drawn_fill_opacity() > 0.2)
            .filter(|p| Bx::of(p).width > 0.05)
            .cloned()
            .collect();
        let regions: Vec<Mob> = members
            .iter()
            .filter(|m| is_region(m))
            .filter(|m| !texts.iter().any(|t| t.contains(m)))
            .filter(|m| {
                let b = Bx::own(m);
                b.width > 0.0 && b.height > 0.0
            })
            .cloned()
            .collect();
        let chrome: Vec<Bx> = texts
            .iter()
            .chain(&regions)
            .filter(|m| chrome_ids.contains(&m.id()))
            .map(|m| if m.is_text() { Bx::of(m) } else { Bx::own(m) })
            .collect();
        let content = texts
            .iter()
            .chain(&regions)
            .filter(|m| !chrome_ids.contains(&m.id()))
            .map(|m| (m, if m.is_text() { Bx::of(m) } else { Bx::own(m) }));
        for (m, b) in content {
            let what = if m.is_text() { debug(&m.text()) } else { format!("a {}", m.class_name()) };
            let key = if m.is_text() { m.text() } else { m.id().to_string() };
            if b.in_frame() && views.iter().any(|v| !b.seen(v).in_frame()) {
                self.layout.keep_first(
                    format!("camera-frame|{key}"),
                    format!("the camera mode {name:?} pushes {what} out of the frame"),
                );
            }
            let on = |b: &Bx| chrome.iter().any(|c| overlap(b, c));
            if !on(&b) && views.iter().any(|v| on(&b.seen(v))) {
                self.layout.keep_first(
                    format!("camera-chrome|{key}"),
                    format!("the camera mode {name:?} pushes {what} under the docked heading"),
                );
            }
        }
    }
}
