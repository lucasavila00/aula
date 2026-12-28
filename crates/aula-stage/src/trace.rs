//! The leaves of each frame of a scene, in frame units. The scene is not this
//! record: its points are in pixels, y down, and a leaf that does not change is omitted.

use std::cell::RefCell;
use std::rc::Rc;

use aula_mobject::Mob;

use crate::FrameSink;

/// One drawn node of one frame: its own path and style.
#[derive(Clone, Debug, PartialEq)]
pub struct Leaf {
    /// Anchors and handles, x and y, y up.
    pub points: Vec<[f64; 2]>,
    /// Fill colour, red green blue, each 0..=1.
    pub fill: [f64; 3],
    /// Fill opacity, 0..=1.
    pub fill_opacity: f64,
    /// Stroke colour, red green blue, each 0..=1.
    pub stroke: [f64; 3],
    /// Stroke opacity, 0..=1.
    pub stroke_opacity: f64,
    /// Stroke width in Manim units (1 = 0.01 frame units).
    pub stroke_width: f64,
    /// The path is closed.
    pub closed: bool,
}

impl Leaf {
    fn of(m: &Mob) -> Leaf {
        let s = m.style();
        Leaf {
            points: m.points(),
            fill: [s.fill.r, s.fill.g, s.fill.b],
            fill_opacity: s.fill_opacity,
            stroke: [s.stroke.r, s.stroke.g, s.stroke.b],
            stroke_opacity: s.stroke_opacity,
            stroke_width: s.stroke_width,
            closed: m.is_closed(),
        }
    }
}

/// The frame sink of the leaves: one list for each frame, in family order, frame 0 first. A clone
/// has the same frames, so the caller keeps one and gives one to the chapter.
#[derive(Clone, Debug, Default)]
pub struct Trace(pub Rc<RefCell<Vec<Vec<Leaf>>>>);

impl FrameSink for Trace {
    fn frame(&mut self, mobjects: &[Mob], at: Option<f64>) {
        // A step between two frames is not a frame.
        if at.is_some_and(|at| at.fract() != 0.0) {
            return;
        }
        let mut leaves = Vec::new();
        for top in mobjects {
            for m in top.family() {
                if m.has_points() {
                    leaves.push(Leaf::of(&m));
                }
            }
        }
        self.0.borrow_mut().push(leaves);
    }
}
