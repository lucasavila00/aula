//! Frame 0 of a still matches Manim CE 0.22.1 within a channel delta of 12, 14 on the
//! antialiased edges of a curve (#318). The
//! references in `fixtures/manim/` are Manim's frames of the same shapes, made with
//! `uv run` on Python 3.12:
//!
//! ```python
//! from manim import *
//!
//! config.pixel_width = 854
//! config.pixel_height = 480
//! config.frame_rate = 15
//! config.frame_height = 8
//! config.background_color = BLACK
//!
//! class Still(Scene):
//!     def construct(self):
//!         self.add(Square(side_length=2, color=WHITE))  # or one of the other shapes
//!         self.wait(1 / 15)
//! ```
//!
//! The other shapes are `Rectangle(width=4, height=2)`, `RegularPolygon(n=6)` and
//! `CubicBezier(ORIGIN, [1, 1, 0], [2, -1, 0], [3, 0, 0])`, all white. The PNG files are
//! `scene.renderer.get_frame()` after `render()`, as RGB.

use std::cell::RefCell;
use std::rc::Rc;

use aula_core::Mob;
use aula_core::shapes::{cubic_bezier, rectangle, regular_polygon, square};
use aula_engine::FrameSink;
use aula_lottie::{Recorder, Recording};
use vello_cpu::Pixmap;

use crate::Player;

/// The largest channel delta from Manim's frame.
const LIMIT: u8 = 12;

/// The largest channel delta on the antialiased edges of a curve. vello_cpu computes the
/// exact area that a shape covers in a pixel. Cairo's scan converter (tor, which draws
/// Manim's frames) truncates to 1/15 px the height where an edge crosses into the next
/// pixel, so its coverage of a slanted edge can be up to 14 levels from the exact area.
const CURVE_LIMIT: u8 = 14;

/// Frame 0 of `mob` alone on black, as RGBA.
fn still(mob: &Mob) -> Vec<u8> {
    let recording = Rc::new(RefCell::new(Recording::default()));
    Recorder(recording.clone()).frame(std::slice::from_ref(mob));
    let json = serde_json::to_vec(&recording.borrow().lottie("still", [0.0, 0.0, 0.0])).unwrap();
    Player::parse(&json).unwrap().frame(0.0).to_vec()
}

#[test]
fn stills_match_manim_within_the_limit() {
    let shapes: [(&str, Mob, u8, &[u8]); 4] = [
        ("square", square(2.0), LIMIT, include_bytes!("../fixtures/manim/square.png")),
        (
            "rectangle",
            rectangle(4.0, 2.0),
            LIMIT,
            include_bytes!("../fixtures/manim/rectangle.png"),
        ),
        (
            "regular-polygon",
            regular_polygon(6),
            LIMIT,
            include_bytes!("../fixtures/manim/regular-polygon.png"),
        ),
        (
            "cubic-bezier",
            cubic_bezier([0.0, 0.0], [1.0, 1.0], [2.0, -1.0], [3.0, 0.0]),
            CURVE_LIMIT,
            include_bytes!("../fixtures/manim/cubic-bezier.png"),
        ),
    ];
    let mut misses = Vec::new();
    for (name, mob, limit, png) in shapes {
        let manim = Pixmap::from_png(std::io::Cursor::new(png)).unwrap();
        let ours = still(&mob);
        let theirs = manim.data_as_u8_slice();
        assert_eq!(ours.len(), theirs.len(), "{name}: frame size");
        let mut past = 0;
        let mut worst = (0, 0);
        for (i, (a, b)) in ours.chunks(4).zip(theirs.chunks(4)).enumerate() {
            let delta = (0..3).map(|k| a[k].abs_diff(b[k])).max().unwrap();
            if delta > limit {
                past += 1;
            }
            if delta > worst.0 {
                worst = (delta, i);
            }
        }
        if past > 0 {
            let (delta, i) = worst;
            let (x, y) = (i % 854, i / 854);
            misses.push(format!(
                "{name}: {past} pixels past {limit}, worst ({x}, {y}): aula {:?}, Manim {:?}, delta {delta}",
                &ours[i * 4..i * 4 + 3],
                &theirs[i * 4..i * 4 + 3],
            ));
        }
    }
    assert!(misses.is_empty(), "{}", misses.join("\n"));
}
