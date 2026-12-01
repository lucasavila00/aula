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
}

/// What was on screen at the end of one animation.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Instant {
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
    m.class_name() == "DashedVMobject"
        && m.family().iter().any(|d| d.stroke_opacity() > 0.2 && d.stroke_width() > 0.0)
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
        let mut shown = |m: &Mob, text: String| {
            let first = self.first_shown.entry((m.id(), text.clone())).or_insert(place.clone());
            let (low, high) = m.bounds().unwrap_or(([0.0, 0.0], [0.0, 0.0]));
            Shown { id: m.id(), place: first.clone(), text, low, high }
        };
        let instant = Instant {
            texts: texts
                .iter()
                .filter(|t| t.class_name() == "Text")
                .map(|t| shown(t, t.content()))
                .collect(),
            dashed: dashed.iter().map(|d| shown(d, String::new())).collect(),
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
