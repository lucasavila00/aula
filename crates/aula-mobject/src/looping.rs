//! Loops (`m.Loop`): an object that plays an animation again and again.
//!
//! `aula-scene` plays one round of the animation and records it ([`LoopBody::round`]). The loop is
//! then one leaf ([`Kind::Loop`]). Its path is three points: the point (1, 0), the origin and the
//! point (0, 1) of the frame. A move, a scale or a turn of the loop moves the three points, and
//! they give the place of the whole round. Its two opacities are the opacity of the loop. It has
//! no other look: a change of another part of its style, or of its points one by one, is the
//! breach [`shape_changed`].

use std::any::Any;
use std::cell::RefCell;
use std::rc::Rc;

use crate::color::Color;
use crate::geometry::{Affine, P, Vec2Ext, apply};
use crate::limits::Breach;
use crate::mobject::{CapStyle, JointType, Kind, Mob, Style};
use crate::path::Path;

/// The round of a loop: the copies of a loop share it.
pub struct LoopBody {
    /// The corners of the box around the whole motion of one round, with the loop where it was
    /// made; none when nothing has points.
    pub bounds: Option<(P, P)>,
    /// Copies of the objects at the start of a round, in drawing order.
    pub objects: Vec<Mob>,
    /// The length of a round in seconds.
    pub run_time: f64,
    /// The part of the first round that is already done, 0 to 1.
    pub start_at: f64,
    /// The recorded round. `aula-scene` makes it and reads it.
    pub round: Box<dyn Any>,
}

impl std::fmt::Debug for LoopBody {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "LoopBody({} s, {:?})", self.run_time, self.objects)
    }
}

/// Two loops play the same round only when they share it: the one is a copy of the other.
impl PartialEq for LoopBody {
    fn eq(&self, other: &Self) -> bool {
        std::ptr::eq(self, other)
    }
}

/// A loop that plays `body`, at the place and with the look of its objects.
pub fn loop_of(body: LoopBody) -> Mob {
    let path = Path::polyline(&[[1.0, 0.0], [0.0, 0.0], [0.0, 1.0]], false);
    let style = Style {
        fill: Color::hex("#000000"),
        fill_opacity: 1.0,
        stroke: Color::hex("#000000"),
        stroke_opacity: 1.0,
        stroke_width: 0.0,
        cap: CapStyle::Auto,
        joint: JointType::Auto,
    };
    Mob::new(Kind::Loop(Rc::new(body)), path, style)
}

/// The place of a loop with path `path`: the map from the points of its round to the frame.
pub(crate) fn place(path: &Path) -> Affine {
    let Some([x, o, y]) = path.subpaths.first().and_then(|s| {
        let [first, second] = s.curves.first_chunk()?;
        Some([s.start, first[2], second[2]])
    }) else {
        return crate::geometry::IDENTITY;
    };
    [x[0] - o[0], x[1] - o[1], y[0] - o[0], y[1] - o[1], o[0], o[1]]
}

/// The four corners of the box of a loop with path `path`.
pub(crate) fn corners(body: &LoopBody, path: &Path) -> Vec<P> {
    let m = place(path);
    match body.bounds {
        Some(([x0, y0], [x1, y1])) => {
            [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(|p| apply(&m, p)).to_vec()
        }
        None => vec![[m[4], m[5]]],
    }
}

/// Changes the style of a loop with `f`: only its opacity can change.
pub(crate) fn restyle(style: &mut Style, f: impl Fn(&mut Style)) {
    // A style that no caller gives: a part that is not the same after `f` is a part that `f` sets.
    let mark = Color { r: -1.0, g: -1.0, b: -1.0 };
    let marked = Style { fill: mark, stroke: mark, stroke_width: -1.0, ..*style };
    let mut changed = marked;
    f(&mut changed);
    if changed.stroke_width == style.stroke_width {
        changed.stroke_width = marked.stroke_width;
    }
    let (fill, stroke) = (changed.fill_opacity, changed.stroke_opacity);
    if fill != stroke
        || (Style { fill_opacity: 0.0, stroke_opacity: 0.0, ..changed })
            != (Style { fill_opacity: 0.0, stroke_opacity: 0.0, ..marked })
    {
        shape_changed();
        return;
    }
    (style.fill_opacity, style.stroke_opacity) = (fill, stroke);
}

/// `a` takes the look of `b`: a loop takes only the look of a copy of itself.
pub(crate) fn takes(a: &Mob, b: &Mob) {
    let (a, b) = (a.node(), b.node());
    let is_loop = |k: &Kind| matches!(k, Kind::Loop(_));
    if (is_loop(&a.kind) || is_loop(&b.kind)) && a.kind != b.kind {
        shape_changed();
    }
}

/// A call gave `m` other points of its own: those of a loop must be two straight lines, which
/// are a place of the loop.
pub(crate) fn repointed(m: &Mob) {
    if !m.is_loop() {
        return;
    }
    let straight = |[a, b, c, d]: &[P; 4]| {
        let third = d.sub(*a).mul(1.0 / 3.0);
        b.sub(a.add(third)).norm() < 1e-6 && c.sub(d.sub(third)).norm() < 1e-6
    };
    let curves = m.bezier_tuples();
    if m.node().path.subpaths.len() != 1 || curves.len() != 2 || !curves.iter().all(straight) {
        shape_changed();
    }
}

/// An animation draws the leaves of `m` in another shape: `m` must have no loop.
pub(crate) fn reshapes(m: &Mob) {
    if m.family().iter().any(Mob::is_loop) {
        shape_changed();
    }
}

thread_local! {
    /// The first change since [`take_breach`] that the engine refuses: of the shape or the colours of
    /// a loop, or of the children of a group.
    static BREACH: RefCell<Option<Breach>> = const { RefCell::new(None) };
}

/// A call or an animation changed the shape or the colours of a loop.
pub(crate) fn shape_changed() {
    let breach = Breach {
        message: "a loop can move, scale, turn and fade, but its shape and its colours are those of its animation".into(),
        hint: "For another colour, change the object before you give it to `m.Loop`. To change a loop for another object, use `s.play(m.FadeOut(loop), m.FadeIn(box))`.",
        code: "loop-shape",
    };
    breached(breach);
}

/// Keeps `breach`, of a change with no error of its own, for [`take_breach`].
pub(crate) fn breached(breach: Breach) {
    BREACH.with(|b| {
        b.borrow_mut().get_or_insert(breach);
    });
}

/// The error of the first change since the last call that the engine refuses: of the shape or the
/// colours of a loop, or of the children of a group. The
/// caller is the call of the author that made the change.
pub fn take_breach() -> Result<(), Breach> {
    BREACH.with(|b| b.borrow_mut().take()).map_or(Ok(()), Err)
}

/// The error of a loop of an animation that has no formula.
pub fn no_formula() -> Breach {
    Breach {
        message: "this animation has no formula, so it cannot repeat".into(),
        hint: "Use an animation of `m` that has one, for example `m.Rotating`, `m.MoveAlongPath`, `m.Indicate` or `m.Transform`.",
        code: "loop-no-formula",
    }
}

/// The content of objects and of all their members, to put back after an animation played on them.
pub struct Saved(Vec<(Mob, crate::mobject::Content)>);

impl Saved {
    /// The content of `objects` now.
    pub fn of(objects: &[Mob]) -> Saved {
        let members = objects.iter().flat_map(Mob::family);
        Saved(members.map(|m| (m.clone(), m.content_now())).collect())
    }

    /// Gives each object its content back.
    pub fn put_back(self) {
        for (m, content) in self.0 {
            m.set_content(content);
        }
    }
}

impl Mob {
    /// True for a loop ([`Kind::Loop`]).
    pub fn is_loop(&self) -> bool {
        matches!(self.node().kind, Kind::Loop(_))
    }

    /// The round of a loop.
    pub fn loop_body(&self) -> Option<Rc<LoopBody>> {
        match &self.node().kind {
            Kind::Loop(body) => Some(body.clone()),
            _ => None,
        }
    }

    /// The objects of a loop at the start of a round, as new objects at the place and with the
    /// opacity of the loop; none for another object.
    pub fn loop_objects(&self) -> Option<Mob> {
        let body = self.loop_body()?;
        let (m, opacity) = {
            let n = self.node();
            (place(&n.path), n.style.fill_opacity)
        };
        let objects = Mob::group(body.objects.iter().map(Mob::copy));
        objects.apply_points(|p| apply(&m, p));
        Some(objects.fade(1.0 - opacity))
    }
}
