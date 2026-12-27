//! Declarations: an animation that the engine implements in Rust tells the recorder what it
//! does, so that the recorder stores the animation one time and not a look for each frame.
//!
//! At `begin`, the animation puts one [`DeclaredSegment`] for each leaf that it changes in the
//! [`Outbox`] of the stage. The engine gives the outbox to its frame sink. A segment has a
//! [`DeclaredClock`] and the lag of the leaf (`a` and `b`): the progress of the leaf at a time is
//! `rate(clamp(a × clock − b))`, and the sampler of the scene computes the leaf from it.
//!
//! **Clocks.** The engine makes one root clock for each animation of a play ([`Outbox::root`]):
//! it goes from 0 to 1 over the frames of the animation. A group of animations and a succession
//! make a clock for each of their animations from their own clock. The
//! value of a clock is `rate(clamp(a × parent − b))`.
//!
//! **Owners.** A segment has a token. After each of its own writes, the animation marks the
//! leaf with the token ([`crate::Mob::owner`]), and each write clears the mark. So when another
//! writer (an updater, another animation, the host) changes the leaf, the recorder sees it, and
//! it records the leaf as it is: a wrong declaration does not give a wrong picture.

use std::cell::Cell;

use crate::geometry::P;
use crate::mobject::{Kind, Mob, Style};
use crate::path::Path;
use crate::rate::Rate;

/// The parent of a clock.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Parent {
    /// A root clock: it goes from 0 to 1 over this many steps, from the next step that the
    /// sink records (the first step of the play).
    Steps(usize),
    /// The clock with this id.
    Clock(u32),
}

/// A clock: its value is `rate(clamp(a × parent − b, 0, 1))`.
#[derive(Clone, Debug)]
pub struct DeclaredClock {
    /// Its id: the clocks of a chapter are 0, 1, 2, … in the order that they are made.
    pub id: u32,
    /// What it follows.
    pub parent: Parent,
    /// The factor of the parent.
    pub a: f64,
    /// The offset.
    pub b: f64,
    /// The rate function.
    pub rate: Rate,
}

/// What a segment does to its leaf, from `u` = 0 to `u` = 1.
#[derive(Clone, Debug)]
pub enum DeclaredKind {
    /// Each point goes from its place in `start` to its place in `end`: on a straight line
    /// (`arc` 0) or on an arc of `arc` radians ([`crate::anim::along_arc`]); the style goes on a
    /// line from `from` to `to`. The two paths have the same subpaths and curves. Between its two
    /// ends, a subpath is closed when it is closed in both.
    Morph {
        /// The path at `u` = 0.
        start: Path,
        /// The path at `u` = 1.
        end: Path,
        /// The style at `u` = 0.
        from: Style,
        /// The style at `u` = 1.
        to: Style,
        /// The angle of the arc, in radians; 0 for a line.
        arc: f64,
    },
    /// The path turns about `about` by `angle × u` radians (counterclockwise); the style does
    /// not change.
    Rotate {
        /// The path at `u` = 0.
        path: Path,
        /// The style.
        style: Style,
        /// The centre of the turn.
        about: P,
        /// The angle at `u` = 1, in radians.
        angle: f64,
    },
    /// A part of the path shows: the part in `window` at `u`, counted by curve
    /// (`Path::partial`); the style does not change.
    Partial {
        /// The whole path.
        path: Path,
        /// The style.
        style: Style,
        /// The part that shows.
        window: Window,
    },
    /// Manim's `DrawBorderThenFill`: for `u` < 0.5 the part 0 to 2`u` of the path with style
    /// `border`; then the whole path, with the style from `border` to `fill` (share 2`u` − 1).
    BorderFill {
        /// The whole path.
        path: Path,
        /// The style of the border.
        border: Style,
        /// The style at the end.
        fill: Style,
    },
    /// The path moves by the point at share `u` of the length of `route`
    /// (`Path::point_from_proportion`) less `centre`; the style does not change.
    Along {
        /// The path at the start.
        path: Path,
        /// The style.
        style: Style,
        /// The path that the object follows.
        route: Path,
        /// The centre of the object at the start.
        centre: P,
    },
}

/// The part of a path that a [`DeclaredKind::Partial`] shows at `u`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Window {
    /// Manim `Create`: the part 0 to `u`.
    Create,
    /// Manim `Uncreate`: the part 0 to 1 − `u`.
    Uncreate,
    /// Manim `ShowPassingFlash`: a part of this length that moves from before the start to after
    /// the end.
    Flash(f64),
}

impl Window {
    /// The part of the path at `u`: its start and its end, each 0 to 1.
    pub fn at(self, u: f64) -> (f64, f64) {
        match self {
            Window::Create => (0.0, u),
            Window::Uncreate => (0.0, 1.0 - u),
            Window::Flash(width) => {
                let upper = u * (1.0 + width);
                ((upper - width).clamp(0.0, 1.0), upper.clamp(0.0, 1.0))
            }
        }
    }
}

/// One leaf that a declared animation changes.
#[derive(Clone, Debug)]
pub struct DeclaredSegment {
    /// The leaf.
    pub leaf: Mob,
    /// The mark of the animation on the leaf ([`Mob::owner`]); never 0.
    pub token: u32,
    /// The count of the writes of the leaf when the animation declared it ([`Mob::writes`]):
    /// with the same count, no one wrote the leaf since.
    pub writes: u32,
    /// The clock of the animation.
    pub clock: u32,
    /// The factor of the clock for this leaf (the lag of the members of one animation).
    pub a: f64,
    /// The offset of the clock for this leaf.
    pub b: f64,
    /// The rate function of the leaf: `u = rate(clamp(a × clock − b, 0, 1))`.
    pub rate: Rate,
    /// What it does.
    pub kind: DeclaredKind,
}

thread_local! {
    /// The last token of a segment: tokens are unique in the process.
    static TOKENS: Cell<u32> = const { Cell::new(0) };
}

/// The clocks and segments that the animations of a play declared, until the engine takes them.
#[derive(Default)]
pub struct Outbox {
    /// The sink takes declarations: the animations declare.
    on: bool,
    /// The clock that an animation that begins now runs on: none when it does not declare.
    pub(crate) clock: Option<u32>,
    /// The clocks made in the chapter so far.
    made: u32,
    clocks: Vec<DeclaredClock>,
    segments: Vec<DeclaredSegment>,
    /// The ids of the routes that the objects of the segments follow ([`DeclaredKind::Along`]).
    routes: Vec<usize>,
    /// An animation changes an object that the sink must read on each step ([`Outbox::reads_steps`]).
    reads_steps: bool,
    /// The small frame of the zoomed camera ([`Outbox::read_in_steps`]).
    read: Option<usize>,
}

impl std::fmt::Debug for Outbox {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "Outbox({} clocks, {} segments)", self.clocks.len(), self.segments.len())
    }
}

impl Outbox {
    /// Turns the declarations on or off: on when the sink takes them.
    pub fn record(&mut self, on: bool) {
        self.on = on;
        if !on {
            self.clock = None;
        }
    }

    /// A new root clock over `frames` frames, from the next recorded frame, for the animation
    /// that begins next ([`Outbox::run_on`]); none when declarations are off.
    pub fn root(&mut self, frames: usize) -> Option<u32> {
        self.on
            .then(|| self.make(Parent::Steps(frames), 1.0, 0.0, crate::rate::Named::Linear.into()))
    }

    /// The animations that begin next run on `clock` (none: they do not declare).
    pub fn run_on(&mut self, clock: Option<u32>) {
        self.clock = clock.filter(|_| self.on);
    }

    /// A new clock that follows clock `parent`: `rate(clamp(a × parent − b))`.
    pub(crate) fn clock(&mut self, parent: u32, a: f64, b: f64, rate: Rate) -> u32 {
        self.make(Parent::Clock(parent), a, b, rate)
    }

    fn make(&mut self, parent: Parent, a: f64, b: f64, rate: Rate) -> u32 {
        let id = self.made;
        self.made += 1;
        self.clocks.push(DeclaredClock { id, parent, a, b, rate });
        id
    }

    /// Declares `kind` on `leaf`, on clock `clock` with the lag `a`, `b` and `rate`: the token
    /// that the animation marks the leaf with after each write.
    ///
    /// The scene has only straight moves of the camera frame: another change of it is not declared, and
    /// the sink reads the frame on each step ([`Outbox::reads_steps`]).
    pub(crate) fn segment(
        &mut self,
        leaf: &Mob,
        (clock, a, b): (u32, f64, f64),
        rate: &Rate,
        kind: DeclaredKind,
    ) -> u32 {
        let token = TOKENS.with(|t| {
            let next = t.get().wrapping_add(1).max(1);
            t.set(next);
            next
        });
        if leaf.is_camera_frame() && !matches!(kind, DeclaredKind::Morph { arc: 0.0, .. }) {
            self.reads_steps = true;
            return token;
        }
        self.reads_steps |= self.read == Some(leaf.id());
        self.segments.push(DeclaredSegment {
            leaf: leaf.clone(),
            token,
            writes: leaf.writes(),
            clock,
            a,
            b,
            rate: rate.clone(),
            kind,
        });
        token
    }

    /// An object follows `route`: its segment has the path that the route has now.
    pub(crate) fn follow(&mut self, route: &Mob) {
        self.routes.push(route.id());
    }

    /// Whether an animation declared since the last [`Outbox::take`] changes a route that an
    /// object follows: the segment of that object is then wrong from the frame of the change, and
    /// its animation must see each frame.
    pub fn moves_a_route(&self) -> bool {
        self.segments.iter().any(|s| self.routes.contains(&s.leaf.id()))
    }

    /// Whether an animation since the last [`Outbox::take`] changes the camera frame in a way that it
    /// did not declare, or changes the small frame of the zoomed camera: the sink must see each step.
    pub fn reads_steps(&self) -> bool {
        self.reads_steps
    }

    /// Another object follows the object `id` on each step, also when an animation declares its move.
    pub(crate) fn read_in_steps(&mut self, id: usize) {
        self.read = Some(id);
    }

    /// The sink records `per_frame` steps for each frame of the play that begins: the root clocks
    /// that the play made count these steps.
    pub fn in_steps(&mut self, per_frame: usize) {
        for clock in &mut self.clocks {
            if let Parent::Steps(count) = &mut clock.parent {
                *count *= per_frame;
            }
        }
    }

    /// Takes the clocks and the segments declared since the last call.
    pub fn take(&mut self) -> (Vec<DeclaredClock>, Vec<DeclaredSegment>) {
        self.routes.clear();
        self.reads_steps = false;
        (std::mem::take(&mut self.clocks), std::mem::take(&mut self.segments))
    }
}

/// The pixel of point `p` of the frame (y down), as the recorder computes it.
pub fn pixel(p: P) -> P {
    [
        f64::from(crate::PIXEL_WIDTH) / 2.0 + p[0] * crate::SCALE,
        f64::from(crate::PIXEL_HEIGHT) / 2.0 - p[1] * crate::SCALE,
    ]
}

/// Whether the recorder draws each subpath of `path` closed with its last point folded into its
/// start: a closed subpath whose last point is its start, in pixels.
fn folds(path: &Path) -> impl Iterator<Item = bool> + '_ {
    path.subpaths.iter().map(|sp| {
        let near = |a: P, b: P| (a[0] - b[0]).abs() < 1e-6 && (a[1] - b[1]).abs() < 1e-6;
        sp.closed && sp.curves.last().is_some_and(|c| near(pixel(sp.start), pixel(c[2])))
    })
}

/// Whether a leaf can go from path `a` to path `b` in one segment: the two have the same
/// subpaths, curves and closed flags, the recorder draws them in the same form (each closed
/// subpath folds its last point or not, in both), and the leaf is not a point cloud. A picture is
/// the rectangle that places it: its first subpath has the three corners that the painter reads. A
/// loop has only its three points.
pub(crate) fn same_form(leaf: &Mob, a: &Path, b: &Path) -> bool {
    match leaf.node().kind {
        Kind::Points => return false,
        Kind::Image(_) | Kind::Loop(_) if a.subpaths.first().is_none_or(|s| s.curves.len() < 2) => {
            return false;
        }
        _ => {}
    }
    a.subpaths.len() == b.subpaths.len()
        && a.subpaths
            .iter()
            .zip(&b.subpaths)
            .zip(folds(a).zip(folds(b)))
            // A closed subpath that folds has the points of the same subpath open.
            .all(|((x, y), (fold_x, fold_y))| {
                x.curves.len() == y.curves.len()
                    && if x.closed == y.closed { fold_x == fold_y } else { fold_x || fold_y }
            })
}

/// Whether the recorder can draw a part of `leaf` from its path: it is not a point cloud, a
/// picture or a loop (which have no part), and it has a curve.
pub(crate) fn drawable(leaf: &Mob, path: &Path) -> bool {
    !matches!(leaf.node().kind, Kind::Points | Kind::Image(_) | Kind::Loop(_))
        && path.subpaths.iter().any(|s| !s.curves.is_empty())
}

/// Whether a morph of `leaf` between two styles keeps its ends (cap and join).
pub(crate) fn same_ends(a: &Style, b: &Style) -> bool {
    a.cap == b.cap && a.joint == b.joint
}
