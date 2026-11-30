//! The layout audits: `audit` after every animation, `audit_still` on held frames, and
//! the BRIEF check (`note_removed`).

use std::collections::HashMap;

use lonim_core::{Mob, P, Vec2Ext};

use crate::chapter::Chapter;
use crate::labels::py_repr;
use crate::text::Place;

/// Text must stay inside |x| ≤ FRAME_X and |y| ≤ FRAME_Y.
pub const FRAME_X: f64 = 7.05;
/// See [`FRAME_X`].
pub const FRAME_Y: f64 = 3.95;
/// Text nearer than this to other text is a collision.
pub const TEXT_GAP: f64 = 0.06;
/// Smallest font size.
pub const MIN_FONT: f64 = 14.0;
/// Seconds text must stay readable.
pub const MIN_VISIBLE: f64 = 1.5;

/// LAYOUT messages by key, in first-insertion order (Python's dict).
/// Each message starts with the chapter line of the call that raised it.
#[derive(Default, Debug)]
pub struct Layout {
    entries: Vec<(String, Place, String)>,
    /// The chapter line of the current call (the `play` or `hold` being audited).
    pub place: Place,
}

/// The stable code of a layout finding, from the kind in its key (`overlap|…`).
fn code(key: &str) -> &'static str {
    match key.split('|').next().unwrap_or("") {
        "brief" => "W-LINT-BRIEF",
        "tiny" => "W-LINT-TINY-TEXT",
        "frame" => "W-LINT-OFF-FRAME",
        "arrow" => "W-LINT-ARROW-CROSSES-TEXT",
        "overlap" => "W-LINT-OVERLAP",
        "sheet" => "W-LINT-COMPONENT",
        _ => unreachable!("no code for the layout key {key}"),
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
        // Text that fades out (rather than being removed) also needs reading time. The
        // chrome (the chapter card) has its own timing.
        let chrome: Vec<usize> =
            self.header.iter().flat_map(|m| m.family()).map(|m| m.id()).collect();
        let visible: Vec<&Mob> = texts.iter().filter(|t| !chrome.contains(&t.id())).collect();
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
    /// (balance sheets).
    pub(crate) fn audit_still(&mut self, seconds: f64) {
        let s = stamp(self.time());
        for m in self.family_members() {
            if let Some(problem) = m.component().and_then(|c| c.still_problem()) {
                self.layout.setdefault(
                    format!("sheet|{}|{problem}", m.id()),
                    format!("{s} {problem} for {seconds:.1}s"),
                );
            }
        }
    }
}
