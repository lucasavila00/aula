//! What is on screen while each paragraph plays: the texts and the dashed shapes. The
//! engine records these facts after every animation of the render pass; a framework's
//! paragraph check gives them a meaning.

use aula_core::{Mob, P};

use crate::chapter::Chapter;
use crate::text::Place;

/// One object on screen.
#[derive(Clone, Debug, PartialEq)]
pub struct Shown {
    /// The chapter line of the call that first showed it in the chapter.
    pub place: Place,
    /// The text as written (empty for a shape).
    pub text: String,
    /// The lower-left corner of its bounds when the paragraph first showed it.
    pub low: P,
    /// The upper-right corner of those bounds.
    pub high: P,
}

/// What was on screen while one paragraph played.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Screen {
    /// The texts (Manim `Text`, not code or formulas), one for each distinct text.
    pub texts: Vec<Shown>,
    /// The dashed shapes (Manim `DashedVMobject` and `DashedLine`).
    pub dashed: Vec<Shown>,
    /// The ids of the dashed shapes, to record each one time.
    dashed_ids: Vec<usize>,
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
            self.header.iter().flat_map(|m| m.family()).map(|m| m.id()).collect();
        let dashed: Vec<Mob> = self
            .stage
            .family()
            .into_iter()
            .filter(|m| !chrome.contains(&m.id()) && is_dashed(m))
            .collect();
        if self.screens.len() <= index {
            self.screens.resize_with(index + 1, Screen::default);
        }
        let place = self.layout.place.clone();
        for t in texts.iter().filter(|t| t.class_name() == "Text") {
            let text = t.content();
            let first = self.first_shown.entry(format!("text|{text}")).or_insert(place.clone());
            let screen = &mut self.screens[index];
            if !screen.texts.iter().any(|s| s.text == text) {
                screen.texts.push(shown(t, first.clone(), text));
            }
        }
        for d in &dashed {
            let first =
                self.first_shown.entry(format!("dashed|{}", d.id())).or_insert(place.clone());
            let screen = &mut self.screens[index];
            if !screen.dashed_ids.contains(&d.id()) {
                screen.dashed_ids.push(d.id());
                screen.dashed.push(shown(d, first.clone(), String::new()));
            }
        }
    }

    /// What was on screen while each paragraph played, in paragraph order (the render pass).
    pub fn screens(&self) -> Vec<Screen> {
        let mut out = self.screens.clone();
        out.resize_with(self.written.paragraphs.len(), Screen::default);
        out
    }
}

fn shown(m: &Mob, place: Place, text: String) -> Shown {
    let (low, high) = m.bounds().unwrap_or(([0.0, 0.0], [0.0, 0.0]));
    Shown { place, text, low, high }
}
