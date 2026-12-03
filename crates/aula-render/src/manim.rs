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

use aula_core::color::WHITE;
use aula_core::shapes::{cubic_bezier, point_squares, rectangle, regular_polygon, square};
use aula_core::{Mob, SCALE};
use aula_lottie::Recording;
use vello_cpu::Pixmap;

use crate::Player;

/// The largest channel delta from Manim's frame.
const LIMIT: u8 = 12;

/// The largest channel delta on the antialiased edges of a curve. vello_cpu computes the
/// exact area that a shape covers in a pixel. Cairo's scan converter (tor, which draws
/// Manim's frames) truncates to 1/15 px the height where an edge crosses into the next
/// pixel, so its coverage of a slanted edge can be up to 14 levels from the exact area.
const CURVE_LIMIT: u8 = 14;

/// A player for one frame of `mobs` alone on black.
pub(crate) fn player(mobs: &[Mob]) -> Player {
    let recording = Rc::new(RefCell::new(Recording::default()));
    recording.borrow_mut().frame(mobs);
    let json = serde_json::to_vec(&recording.borrow().lottie("still", [0.0, 0.0, 0.0])).unwrap();
    Player::parse(&json).unwrap()
}

/// Frame 0 of `mob` alone on black, as RGBA.
fn still(mob: &Mob) -> Vec<u8> {
    player(std::slice::from_ref(mob)).frame(0.0).to_vec()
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

/// `Point(p, stroke_width=w)` in white: Manim's camera fills a block of whole pixels, from
/// `(left, top)` to `(right, bottom)`, all 255, with no antialiasing (#469). The blocks are
/// Manim CE 0.22.1's frames of these points, as above.
#[test]
fn points_fill_the_pixels_that_manim_fills() {
    let cases: [([f64; 2], f64, [usize; 4]); 12] = [
        ([1.0, 0.0], 4.0, [486, 239, 489, 242]),
        ([1.0, 0.0], 3.0, [486, 239, 488, 241]),
        ([1.0, 0.0], 5.0, [485, 238, 489, 242]),
        ([0.0, 0.0], 4.0, [426, 239, 429, 242]),
        ([0.0, 0.0], 3.0, [426, 239, 428, 241]),
        ([0.0, 0.0], 5.0, [425, 238, 429, 242]),
        ([-1.234, -0.567], 4.0, [351, 273, 354, 276]),
        ([-1.234, -0.567], 3.0, [351, 273, 353, 275]),
        ([-1.234, -0.567], 5.0, [350, 272, 354, 276]),
        ([2.5, 1.25], 4.0, [576, 163, 579, 166]),
        ([2.5, 1.25], 3.0, [576, 163, 578, 165]),
        ([2.5, 1.25], 5.0, [575, 162, 579, 166]),
    ];
    for (p, width, [left, top, right, bottom]) in cases {
        let cloud = point_squares(&[p], width / SCALE);
        cloud.set_fill(WHITE, 1.0).set_stroke(WHITE, 0.0, 1.0);
        let ours = still(&cloud);
        for (i, px) in ours.chunks(4).enumerate() {
            let (x, y) = (i % 854, i / 854);
            let inside = (left..=right).contains(&x) && (top..=bottom).contains(&y);
            let want = if inside { 255 } else { 0 };
            assert_eq!(px[0], want, "Point({p:?}, stroke_width={width}): pixel ({x}, {y})");
        }
    }
}
