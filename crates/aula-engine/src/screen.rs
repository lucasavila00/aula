//! What is on screen while each paragraph plays: the texts and the dashed shapes after each
//! animation. The engine records these facts after every animation of the render pass; a
//! framework's paragraph check gives them a meaning.

use aula_core::{Mob, P};

use crate::chapter::Chapter;
use crate::text::Place;

/// One object on screen.
#[derive(Clone, Debug, PartialEq)]
pub struct Shown {
    /// An identity of the object while it lives: the same object has the same id in every
    /// instant.
    pub id: usize,
    /// The chapter line of the call that first showed it in the chapter.
    pub place: Place,
    /// The text as written (empty for a shape).
    pub text: String,
    /// The lower-left corner of its bounds at that instant.
    pub low: P,
    /// The upper-right corner of those bounds.
    pub high: P,
    /// How opaque it is drawn at that instant, from 0 to 1: the largest fill opacity of the
    /// glyphs of a text, or the largest stroke opacity of the dashes of a dashed shape.
    pub opacity: f64,
}

/// What was on screen at the end of one animation.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Instant {
    /// The chapter line of the move whose animation ended at this instant (its `show`), or of
    /// the call that played it when no move runs.
    pub place: Place,
    /// The texts (Manim `Text`, not code or formulas), one for each text object.
    pub texts: Vec<Shown>,
    /// The dashed shapes (Manim `DashedVMobject` and `DashedLine`).
    pub dashed: Vec<Shown>,
}

/// What was on screen while one paragraph played.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Screen {
    /// The instants in order. An instant that is the same as the one before it is not repeated.
    pub instants: Vec<Instant>,
}

/// A dashed shape that a viewer can see.
fn is_dashed(m: &Mob) -> bool {
    m.class_name() == "DashedVMobject" && dash_opacity(m) > 0.2
}

/// The largest stroke opacity of the drawn dashes of `m`.
fn dash_opacity(m: &Mob) -> f64 {
    m.family()
        .iter()
        .filter(|d| d.stroke_width() > 0.0)
        .map(Mob::stroke_opacity)
        .fold(0.0, f64::max)
}

impl Chapter {
    /// Records the texts and the dashed shapes on screen now under the current paragraph.
    /// `texts` are the visible texts of the audit, without the chrome.
    pub(crate) fn record_screen(&mut self, texts: &[&Mob]) {
        let Some(index) = self.written.paragraphs.len().checked_sub(1) else { return };
        let chrome: Vec<usize> =
            self.chrome.iter().flat_map(|m| m.family()).map(|m| m.id()).collect();
        let dashed: Vec<Mob> = self
            .stage
            .family()
            .into_iter()
            .filter(|m| !chrome.contains(&m.id()) && is_dashed(m))
            .collect();
        let place = self.layout.place.clone();
        let step =
            self.written.paragraphs[index].moves.last().map_or(place.clone(), |m| m.place.clone());
        let mut shown = |m: &Mob, text: String, opacity: f64| {
            let first = self.first_shown.entry((m.id(), text.clone())).or_insert(place.clone());
            let (low, high) = m.bounds().unwrap_or(([0.0, 0.0], [0.0, 0.0]));
            Shown { id: m.id(), place: first.clone(), text, low, high, opacity }
        };
        let instant = Instant {
            place: step,
            texts: texts
                .iter()
                .filter(|t| t.class_name() == "Text")
                .map(|t| shown(t, t.content(), t.drawn_fill_opacity()))
                .collect(),
            dashed: dashed.iter().map(|d| shown(d, String::new(), dash_opacity(d))).collect(),
        };
        if self.screens.len() <= index {
            self.screens.resize_with(index + 1, Screen::default);
        }
        let instants = &mut self.screens[index].instants;
        if instants.last() != Some(&instant) {
            instants.push(instant);
        }
    }

    /// What was on screen while each paragraph played, in paragraph order (the render pass).
    pub fn screens(&self) -> Vec<Screen> {
        let mut out = self.screens.clone();
        out.resize_with(self.written.paragraphs.len(), Screen::default);
        out
    }
}
