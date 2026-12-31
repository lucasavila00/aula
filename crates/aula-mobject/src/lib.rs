//! # What it is
//!
//! Manim in Rust: the shapes, the text, the colours and the animations of a picture, as geometry. It knows the words of
//! Manim (object, animation, updater, rate function, camera frame), and the sizes of a frame of aula.
//!
//! It is one crate because an animation changes the points and the style of the objects, and the two are in one tree of
//! nodes.
//!
//! # What it refuses
//!
//! - **The words of a chapter and their times.** To start an animation on a word looks right here, but `aula-stage`
//!   does it. An animation here is a function of a progress from 0 to 1.
//! - **A drawing or a file of a drawing.** The path of a leaf looks like a draw command, but `aula-scene` writes it. What
//!   an animation declares is for any frame sink.
//! - **A rule of style.** Whether a text is too small is a rule of `@beff/aula-method`. The limits here (`limits`) are
//!   those of the memory and of the time of a computer.
//!
//! It opens no file: the fonts, the pictures and the SVG files come in as bytes.
//!
//! # What it exports
//!
//! The names are those of Manim CE, and a function does what Manim's does.
//!
//! | Item | Why it is here |
//! | --- | --- |
//! | `Mob`, `Path`, `Style`, `Color`, `geometry` | The object: a handle to a node with a path of Bézier curves, a style and children. All that moves, places or colours an object is a function of it |
//! | `shapes`, `text`, `code`, `svg`, `tables`, `graphing`, `graph`, `implicit`, `boolean`, `outline`, `numbers`, `markup` | They make the objects, or a part of them (a path, a layout, the styles of a marked text): one module for each family of Manim. `shapes::image` makes an object of an `ImageFile`, the bytes of a picture |
//! | `fonts` | The one place where a text gets its face |
//! | `Anim`, `Animation`, `anim`, `effects`, `motion`, `rate` | The animations and the rate functions. `rate::Named` has each rate function by its name |
//! | `Stage` | The objects that show now, in drawing order (Manim's `Scene.mobjects`). It also starts the animations of a play and gives what they declare |
//! | `take_written`, `drains`, `structure` | The changes of the nodes: the ones that were written since the last call, the number of these calls, and the number of changes of children. A frame sink then reads only what changed |
//! | `close_run` | The end of a run: it frees the content of each object that the run made |
//! | `declare` | What an animation does to a leaf, as data: a recorder then stores the animation one time, and not a look for each frame |
//! | `looping` | An animation that plays again and again, as one object |
//! | `camera_frame`, `camera_effect`, `zoomed` | The camera: what the screen shows, its light and its focus, and its zoomed view |
//! | `defaults`, `limits`, and the sizes of the frame at the root of the crate | The sizes of Manim, the limits of an object, and the frame with the bands of the notice and of the captions |
//! | `random` | The random numbers from a seed, so each run gives the same ones |
//! | `ids` | Maps and sets by the number of a node, with a hash that is fast for such a number |
//!
//! # What it does not do
//!
//! | Work | Who does it |
//! | --- | --- |
//! | Run a chapter on its narration | `aula-stage` |
//! | Store the picture of each second | `aula-scene` |
//! | Paint pixels | `aula-render` for a file, and the page of the player |
//! | Give the objects to the code of a video (`m`) | `aula-engine` and `@beff/aula` |

pub mod anim;
pub mod boolean;
pub mod camera_effect;
pub mod camera_frame;
pub mod code;
pub mod color;
pub mod declare;
pub mod defaults;
pub mod effects;
pub mod fonts;
pub mod geometry;
pub mod graph;
pub mod graphing;
pub mod ids;
pub mod implicit;
pub mod limits;
pub mod looping;
pub mod markup;
pub mod mobject;
pub mod motion;
pub mod numbers;
pub mod outline;
pub mod path;
pub mod random;
pub mod rate;
pub mod shapes;
pub mod svg;
pub mod tables;
pub mod text;
pub mod zoomed;

pub use anim::{Anim, Animation, Stage};
pub use color::Color;
pub use geometry::{P, Vec2Ext};
pub use mobject::{
    CapStyle, ImageFile, JointType, Mob, Style, close_run, drains, structure, take_written,
};
pub use path::{Path, Subpath};

/// Output width in pixels (Manim's `-ql`, 480p).
pub const PIXEL_WIDTH: u32 = 854;
/// Output height in pixels.
pub const PIXEL_HEIGHT: u32 = 480;
/// The height in pixels of an MP4 file with no `--resolution`: the size of a picture in the export plans for it.
pub const EXPORT_HEIGHT: u32 = 1080;
/// Pixels per frame unit, as Manim's camera: it keeps the frame width and fits the pixel
/// width to it (854 / 14.22 ≈ 60.05). 854×480 is not exactly 16:9, so the camera shows
/// a little less than [`FRAME_HEIGHT`] (7.994 units).
pub const SCALE: f64 = PIXEL_WIDTH as f64 / FRAME_WIDTH;
/// Frame height in units. Units are Manim's: the frame is centred on the origin, with y up.
/// Stroke widths are Manim stroke widths (1 = 0.01 units).
pub const FRAME_HEIGHT: f64 = 8.0;
/// Frame width in units: Manim's `config.frame_width`, 16:9 of the height.
pub const FRAME_WIDTH: f64 = FRAME_HEIGHT * 16.0 / 9.0;
/// The height of the notice band in frame units: the bottom 0.4 units of the frame, where the
/// notice of a video shows. Every video reserves it, with or without a notice: the content
/// stays above it (`to_edge` and `to_corner` take its top as the bottom edge of the frame, and
/// the layout checks keep the content off it).
pub const NOTICE_BAND: f64 = 0.4;
/// The height of the caption band in frame units: the bottom quarter of the frame
/// (y from −4 to −2), where captions show. It is the same for every video: no theme
/// field, no setting and no setter from the host. A text of the content stays above
/// it (`caption-overlap`); shapes may be in it.
pub const CAPTION_BAND: f64 = 2.0;

/// The part of the frame where the content of every video stays: the frame less a margin on each side.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SafeArea {
    /// The margin on the left and on the right (x), and at the top and at the bottom (y), in
    /// frame units.
    pub margin: [f64; 2],
}

impl SafeArea {
    /// Half the width and half the height of the safe area, about the centre of the frame.
    pub fn half(&self) -> [f64; 2] {
        [FRAME_WIDTH / 2.0 - self.margin[0], FRAME_HEIGHT / 2.0 - self.margin[1]]
    }
}

/// The safe area of every video. The picture of a chapter moves a little while it plays, and the margin is the smallest
/// one with which this movement never takes the content out of the frame. A test of the ambient motions (`aula-stage`)
/// computes it.
pub const SAFE_AREA: SafeArea =
    SafeArea { margin: [0.139_433_551_198_257_07, 0.078_431_372_549_019_6] };

/// Directions, as in Manim.
pub const ORIGIN: P = [0.0, 0.0];
/// Up.
pub const UP: P = [0.0, 1.0];
/// Down.
pub const DOWN: P = [0.0, -1.0];
/// Left.
pub const LEFT: P = [-1.0, 0.0];
/// Right.
pub const RIGHT: P = [1.0, 0.0];
/// Up and left.
pub const UL: P = [-1.0, 1.0];
/// Up and right.
pub const UR: P = [1.0, 1.0];
/// Down and left.
pub const DL: P = [-1.0, -1.0];
/// Down and right.
pub const DR: P = [1.0, -1.0];
