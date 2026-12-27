//! The camera frame (`s.camera.frame`): the rectangle of the scene that the screen shows, as Manim's
//! `MovingCamera.frame`.
//!
//! It is one node of its own kind ([`Kind::CameraFrame`]) and it draws nothing: a chapter moves and
//! scales it as any object, and `aula-scene` records where it is. It has the shape of the screen, so
//! its centre and its width say all: it does not turn, it does not stretch, and it has no child.

use crate::anim::Stage;
use crate::color::WHITE;
use crate::geometry::Vec2Ext;
use crate::limits::Breach;
use crate::mobject::{Kind, Mob};
use crate::shapes::rectangle;
use crate::{FRAME_HEIGHT, FRAME_WIDTH, P};

/// The camera frame at the full picture, which is also its saved state: `Restore` goes back to it
/// with no `save_state`.
pub fn camera_frame() -> Mob {
    let frame = rectangle(FRAME_WIDTH, FRAME_HEIGHT)
        .set_stroke(WHITE, 0.0, 1.0)
        .named("ScreenRectangle")
        .save_state();
    frame.node_mut().kind = Kind::CameraFrame;
    frame
}

/// The error of a camera frame that turned, or that has not the shape of the screen: its first three
/// corners must be the top right, the top left and the bottom left of a rectangle of 16:9.
pub fn check(frame: &Mob) -> Result<(), Breach> {
    let node = frame.node();
    let corners = match &node.path.subpaths[..] {
        [s] if s.curves.len() >= 2 && node.children().is_empty() => {
            Some([s.start, s.curves[0][2], s.curves[1][2]])
        }
        _ => None,
    };
    let fits = corners.is_some_and(|[right, left, below]| {
        let (across, down) = (right.sub(left), left.sub(below));
        let (width, height) = (across[0], down[1]);
        let near = |a: f64, b: f64| (a - b).abs() <= 1e-6 * width;
        width > 0.0
            && near(across[1], 0.0)
            && near(down[0], 0.0)
            && near(height, width * FRAME_HEIGHT / FRAME_WIDTH)
    });
    if fits {
        return Ok(());
    }
    Err(Breach {
        message: "the camera frame must keep the shape of the screen: 16:9, and not turned".into(),
        hint: "use moveTo, scale or set({ width })",
        code: "camera-frame-shape",
    })
}

/// Where `frame` (that of the camera or of the zoomed camera) goes to show all of `objects` (Manim
/// `MovingCamera.auto_zoom`): its centre and its width. The frame keeps its shape. The objects
/// fill it on one axis, with `margin` added to their size on it.
/// With `only_in_frame`, an object that is fully outside `frame` does not count. None when no object
/// has a size.
pub fn auto_zoom(
    frame: &Mob,
    objects: &[Mob],
    margin: f64,
    only_in_frame: bool,
) -> Option<(P, f64)> {
    let seen = frame.bounds()?;
    let (low, high) = objects
        .iter()
        .filter(|m| *m != frame && !m.is_camera_frame())
        .filter_map(Mob::bounds)
        .filter(|(low, high)| {
            !only_in_frame || (0..2).all(|k| high[k] >= seen.0[k] && low[k] <= seen.1[k])
        })
        .reduce(|(a, b), (c, d)| {
            ([a[0].min(c[0]), a[1].min(c[1])], [b[0].max(d[0]), b[1].max(d[1])])
        })?;
    let (width, height) = (high[0] - low[0], high[1] - low[1]);
    let shape = frame.width() / frame.height();
    let width = if width > height * shape { width + margin } else { (height + margin) * shape };
    (width > 0.0 && width.is_finite()).then(|| (low.lerp(high, 0.5), width))
}

/// The error of an object that a chapter puts in the camera frame.
pub fn no_child() -> Breach {
    Breach {
        message: "the camera frame has no children".into(),
        hint: "use s.addFixedInFrameMobjects",
        code: "camera-frame-child",
    }
}

impl Mob {
    /// True for the camera frame ([`Kind::CameraFrame`]); false for a copy of it, which is a
    /// rectangle.
    pub fn is_camera_frame(&self) -> bool {
        matches!(self.node().kind, Kind::CameraFrame)
    }
}

impl Stage {
    /// The camera frame of the chapter: the first call makes it. It is not in the list of the stage.
    pub fn camera_frame(&mut self) -> Mob {
        self.camera_frame.get_or_insert_with(camera_frame).clone()
    }

    /// How many times larger than in the full picture the camera shows the scene, and the centre of
    /// what it shows; none when it shows the full picture from the start.
    pub fn camera_view(&self) -> Option<(f64, P)> {
        let frame = self.camera_frame.as_ref()?;
        Some((FRAME_WIDTH / frame.width(), frame.get_center()))
    }

    /// The error of the shape of the camera frame ([`check`]).
    pub fn check_camera_frame(&self) -> Result<(), Breach> {
        self.camera_frame.as_ref().map_or(Ok(()), check)
    }
}
