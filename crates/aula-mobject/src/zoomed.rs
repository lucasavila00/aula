//! The zoomed camera of Manim's `ZoomedScene`: a small frame on a part of the scene (`s.zoomedCamera.frame`),
//! and the display that shows this part larger (`s.zoomedDisplay`).
//!
//! The two are ordinary objects of the chapter: it adds them, moves them and fades them. The display
//! is a filled rectangle with its border as its child, and `aula-scene` draws on it the part of the
//! scene that is in the small frame. For that part the scene needs a rectangle at each moment, also when
//! the small frame has another form or is not on the stage: a third object, the view, follows the
//! box of the small frame ([`Zoomed::follow`]). The view has the kind of the camera frame
//! ([`crate::camera_frame`]): it draws nothing.

use crate::anim::Stage;
use crate::camera_frame::camera_frame;
use crate::color::{Color, WHITE};
use crate::geometry::Vec2Ext;
use crate::limits::Breach;
use crate::mobject::Mob;
use crate::shapes::rectangle;
use crate::{P, UR};

/// The width and the height of the display.
const DISPLAY: f64 = 3.0;
/// The size of the small frame in times that of the display (Manim's `zoom_factor`).
const FACTOR: f64 = 0.15;
/// The space between the display and the edges of the frame.
const EDGE: f64 = 0.5;
/// The stroke width of the small frame, and of the border of the display.
const FRAME_STROKE: f64 = 2.0;
const DISPLAY_STROKE: f64 = 3.0;

/// The objects of the zoomed camera of a chapter ([the module](self)).
#[derive(Clone, Debug)]
pub struct Zoomed {
    /// The small frame.
    pub frame: Mob,
    /// The display; its first child is its border.
    pub display: Mob,
    /// The box of the small frame.
    pub view: Mob,
}

impl Zoomed {
    fn new(background: Color) -> Zoomed {
        let side = DISPLAY * FACTOR;
        let frame =
            rectangle(side, side).set_stroke(WHITE, FRAME_STROKE, 1.0).named("ScreenRectangle");
        let border = rectangle(DISPLAY, DISPLAY).set_stroke(WHITE, DISPLAY_STROKE, 1.0);
        let display = rectangle(DISPLAY, DISPLAY)
            .set_stroke(WHITE, 0.0, 0.0)
            .set_fill(background, 1.0)
            .named("ZoomedDisplay");
        display.add(&border);
        display.to_corner(UR, EDGE);
        Zoomed { frame, display, view: camera_frame() }
    }

    /// Puts the view on the box of the small frame. A frame with no size (the start of a `Create`) leaves
    /// it where it is.
    pub fn follow(&self) {
        let Some((low, high)) = self.frame.bounds() else { return };
        let size = high.sub(low);
        if size[0] < EMPTY || size[1] < EMPTY || self.view.bounds() == Some((low, high)) {
            return;
        }
        let [centre, at]: [P; 2] = [low.lerp(high, 0.5), self.view.get_center()];
        self.view.stretch_to_fit_width(size[0], [0.0, 0.0]);
        self.view.stretch_to_fit_height(size[1], [0.0, 0.0]);
        self.view.shift(centre.sub(at));
    }

    /// The small frame and the display, with each of their members.
    pub fn members(&self) -> impl Iterator<Item = Mob> {
        [&self.frame, &self.display].into_iter().flat_map(Mob::family)
    }
}

/// The least side of a small frame that the display can show.
const EMPTY: f64 = 1e-6;

impl Stage {
    /// The zoomed camera of the chapter: the first call makes it, with a display of the colour `background`.
    pub fn zoomed(&mut self, background: Color) -> &Zoomed {
        let zoomed = self.zoomed.get_or_insert_with(|| Zoomed::new(background));
        self.outbox.read_in_steps(zoomed.frame.id());
        zoomed
    }

    /// The zoomed camera, when the chapter uses it.
    pub fn used_zoomed(&self) -> Option<&Zoomed> {
        self.zoomed.as_ref()
    }

    /// The error of `objects` that a chapter puts in screen space: the zoomed display shows a part of world
    /// space, so it is in world space too.
    pub fn check_fixed_in_frame(&self, objects: &[Mob]) -> Result<(), Breach> {
        let own: Vec<Mob> = self.zoomed.iter().flat_map(Zoomed::members).collect();
        if !objects.iter().flat_map(Mob::family).any(|m| own.contains(&m)) {
            return Ok(());
        }
        Err(Breach {
            message: "s.zoomedDisplay and s.zoomedCamera.frame cannot be in screen space: they show a part of world space"
                .into(),
            hint: "add it with s.activateZooming()",
            code: "zoomed-display-fixed",
        })
    }
}
