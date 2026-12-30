//! The object model of the aula videos: shapes, text, colours and animations, after Manim's.
//! Chapters, kits and the engine build on it.
//!
//! It is a separate crate because it does no I/O and knows nothing of chapters, narration or
//! output formats. The engine, the scene, the renderer and the benchmark share it, and each
//! adds only its own job on top.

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
    CapStyle, ImageFile, JointType, Kind, Mob, Style, close_run, drains, structure, take_written,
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
