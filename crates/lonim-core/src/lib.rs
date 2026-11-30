//! Core of the lonim renderer: the Manim-like object model that chapters, the kit and
//! the engine build on. It does no I/O: the engine reads narration, the encoder writes
//! video.
//!
//! - [`mobject`]: [`Mob`], a shared handle to a node of the scene tree (points, style,
//!   children, flags), with Manim's measuring and placing methods (`move_to`,
//!   `next_to`, `get_top`, ...).
//! - [`shapes`], [`text`] and [`svg`]: constructors (rectangles, lines, arrows, glyph text,
//!   formulas from SVG paths).
//! - [`anim`] and [`rate`]: animations (fade, grow, create, transform, `animate`,
//!   lagged start) and rate functions; [`effects`]: Write, DrawBorderThenFill,
//!   Circumscribe, Flash, Wiggle.
//!
//! Units are Manim's: the frame is [`FRAME_HEIGHT`] = 8 units high, centred on the
//! origin, y up. Stroke widths are Manim stroke widths (1 = 0.01 units).

pub mod anim;
pub mod color;
pub mod effects;
pub mod geometry;
pub mod mobject;
pub mod motion;
pub mod path;
pub mod rate;
pub mod shapes;
pub mod svg;
pub mod text;

pub use anim::{Anim, Animation, Stage};
pub use color::Color;
pub use geometry::{P, Vec2Ext};
pub use mobject::{Kind, Mob, Style};
pub use path::{Path, Subpath};

/// Output width in pixels (Manim's `-ql`, 480p).
pub const PIXEL_WIDTH: u32 = 854;
/// Output height in pixels.
pub const PIXEL_HEIGHT: u32 = 480;
/// Pixels per frame unit.
pub const SCALE: f64 = PIXEL_HEIGHT as f64 / FRAME_HEIGHT;
/// Frame height in units.
pub const FRAME_HEIGHT: f64 = 8.0;
/// Frame width in units (Manim derives it from the pixel aspect ratio).
pub const FRAME_WIDTH: f64 = FRAME_HEIGHT * PIXEL_WIDTH as f64 / PIXEL_HEIGHT as f64;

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
/// Manim's default gap between objects (`next_to`).
pub const DEFAULT_BUFF: f64 = 0.25;
/// Manim's default gap to the frame edge (`to_corner`, `to_edge`).
pub const EDGE_BUFF: f64 = 0.5;
