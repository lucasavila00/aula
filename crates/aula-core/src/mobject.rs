//! The scene tree: [`Mob`] is a shared, mutable handle to one node of the
//! picture tree. Cloning a `Mob` clones the handle (both names point
//! at the same node); [`Mob::copy`] makes a deep copy.
//!
//! A node has its own points (a [`Path`], possibly empty), a [`Style`], children, a
//! [`Kind`] (group, shape, text, arrow).
//!
//! Methods follow Manim: measuring (`width`, `get_top`, ...) walks every point of the
//! family, placing (`move_to`, `next_to`, `to_corner`, `scale`, `stretch`) moves every
//! point, and styling (`set_fill`, `set_opacity`, ...) sets the whole family. Placing
//! and styling methods return the handle, so they chain:
//! `T("label", 20.0).move_to([0.0, 1.0])`.
//!
//! **Runs.** A node gets a serial number when it is made ([`Mob::id`]), and it belongs to the
//! run that made it: the nodes made since the last [`close_run`]. A run is one pass of one
//! chapter. [`close_run`] frees the content of each node of the run that still lives (its
//! points, children, updaters, target and saved state), because the host can keep a handle
//! long after the chapter ends.

use std::cell::{Cell, Ref, RefCell, RefMut};
use std::rc::{Rc, Weak};

use crate::color::Color;
use crate::geometry::{P, Vec2Ext};
use crate::path::Path;
use crate::{FRAME_HEIGHT, FRAME_WIDTH};

/// Fill and stroke of one node (Manim's VMobject style attributes).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Style {
    /// Fill colour.
    pub fill: Color,
    /// Fill opacity, 0..=1.
    pub fill_opacity: f64,
    /// Stroke colour.
    pub stroke: Color,
    /// Stroke opacity, 0..=1.
    pub stroke_opacity: f64,
    /// Stroke width in Manim units (1 = 0.01 frame units).
    pub stroke_width: f64,
    /// The ends of an open stroke (Manim `cap_style`).
    pub cap: CapStyle,
    /// The corners of a stroke (Manim `joint_type`).
    pub joint: JointType,
}

/// Manim's `CapStyleType`. `Auto` draws butt ends, as Manim's Cairo renderer.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum CapStyle {
    /// Butt ends.
    #[default]
    Auto,
    /// Round ends.
    Round,
    /// Ends cut at the end point.
    Butt,
    /// Square ends past the end point.
    Square,
}

/// Manim's `LineJointType`. `Auto` draws miter corners, as Manim's Cairo renderer.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum JointType {
    /// Miter corners.
    #[default]
    Auto,
    /// Round corners.
    Round,
    /// Cut corners.
    Bevel,
    /// Pointed corners.
    Miter,
}

impl Default for Style {
    /// Manim's VMobject default: a stroke of width 4 in the ink ([`crate::color::ink`], white
    /// by default) and no fill.
    fn default() -> Self {
        let ink = crate::color::ink();
        Style {
            fill: ink,
            fill_opacity: 0.0,
            stroke: ink,
            stroke_opacity: 1.0,
            stroke_width: 4.0,
            cap: CapStyle::Auto,
            joint: JointType::Auto,
        }
    }
}

impl Style {
    /// Interpolation of every field (Manim's `interpolate_color` on rgbas and widths).
    pub(crate) fn lerp(&self, o: &Style, t: f64) -> Style {
        if t >= 1.0 {
            return *o;
        }
        let f = |a: f64, b: f64| a + (b - a) * t;
        Style {
            fill: self.fill.lerp(o.fill, t),
            fill_opacity: f(self.fill_opacity, o.fill_opacity),
            stroke: self.stroke.lerp(o.stroke, t),
            stroke_opacity: f(self.stroke_opacity, o.stroke_opacity),
            stroke_width: f(self.stroke_width, o.stroke_width),
            cap: self.cap,
            joint: self.joint,
        }
    }
}

/// Text attributes. Manim's `Text.text` drops whitespace.
#[derive(Clone, Debug, PartialEq)]
pub struct TextInfo {
    /// The text without whitespace (Manim's `Text.text`).
    pub(crate) text: String,
    /// The text as written, with its whitespace.
    pub(crate) content: String,
    /// The font size the text was made at.
    pub(crate) size: f64,
    /// The height the text was made at; `font_size` scales with the height.
    pub(crate) initial_height: f64,
    /// For a number (Manim `DecimalNumber`): its value and format.
    pub(crate) number: Option<Box<crate::numbers::Number>>,
    /// The characters that no face of the text draws: each shows as a missing-glyph box.
    pub(crate) missing: Vec<char>,
    /// The face that the text asks for.
    pub(crate) face: crate::text::FaceStyle,
    /// The identity of the fonts that the text was made with ([`crate::fonts::fonts_id`]).
    pub(crate) fonts: u64,
}

/// A picture file of the project, as an image object shows it.
#[derive(Debug)]
pub struct ImageFile {
    /// The path the chapter gave, for messages.
    pub path: String,
    /// The media type of `bytes`: `image/png`, `image/jpeg`, `image/webp`, `image/gif` or
    /// `image/svg+xml`.
    pub mime: String,
    /// The size in pixels (of an SVG: its own size).
    pub width: u32,
    /// The size in pixels.
    pub height: u32,
    /// The file.
    pub bytes: Vec<u8>,
}

/// Two files are equal when they have the same path, type and size: the same file of the project.
impl PartialEq for ImageFile {
    fn eq(&self, other: &Self) -> bool {
        self.path == other.path
            && self.mime == other.mime
            && (self.width, self.height) == (other.width, other.height)
    }
}

/// What a node is, for the audits.
#[derive(Clone, Debug, PartialEq)]
pub enum Kind {
    /// A container (Manim `VGroup`); its own path is usually empty.
    Group,
    /// A drawn shape: rectangle, line, polygon, glyph, dash, ...
    Shape,
    /// A text: its children are the glyphs.
    Text(TextInfo),
    /// An arrow: its own path is the shaft, its first child the tip.
    Arrow,
    /// A number line with a tip (an axis): as [`Kind::Arrow`], its own path ends at the base
    /// of its first child, the tip. It is not an arrow for the audits: its numbers and labels
    /// sit on it by design.
    Axis,
    /// A point cloud (Manim `PMobject`): one square for each point, made by
    /// [`crate::shapes::point_squares`]. The frame draws each square as Manim's camera draws a
    /// point: a block of whole pixels.
    Points,
    /// A picture of a file (Manim `ImageMobject`): its own path is the rectangle that the
    /// picture fills, and its fill opacity is the picture's opacity.
    Image(Rc<ImageFile>),
}

/// One node of the scene tree.
pub struct Node {
    /// Own points.
    pub path: Path,
    /// Own style.
    pub style: Style,
    /// Children, drawn after this node, in order. Read them with [`Node::children`]; a change
    /// goes through [`Node::children_mut`] or [`Node::set_children`], which count it
    /// ([`structure`]).
    children: Vec<Mob>,
    /// What the node is.
    pub(crate) kind: Kind,
    /// The Manim class it stands for ("Rectangle", "VGroup", ...), for audit messages.
    pub(crate) name: &'static str,
    /// Functions run on every frame with the frame time (Manim updaters), each with an
    /// optional key for [`Mob::remove_updater`] and its [`Clock`]. Not copied by [`Mob::copy`].
    pub(crate) updaters: Vec<Hook>,
    /// Updaters paused while an animation plays the node (Manim `suspend_updating`).
    pub(crate) updating_suspended: bool,
    /// Manim's `target` (`generate_target`, `MoveToTarget`). Not copied by [`Mob::copy`].
    pub(crate) target: Option<Mob>,
    /// Manim's `saved_state` (`save_state`, `Restore`). Not copied by [`Mob::copy`].
    pub(crate) saved_state: Option<Mob>,
    /// Manim's `z_index`: the frame draws the members of the stage sorted by it (stable).
    pub(crate) z_index: f64,
}

impl Node {
    /// The children, in drawing order.
    pub fn children(&self) -> &[Mob] {
        &self.children
    }

    /// The children, to change: the change counts as a change of the structure
    /// ([`structure`]).
    pub(crate) fn children_mut(&mut self) -> &mut Vec<Mob> {
        STRUCTURE.with(|s| s.set(s.get() + 1));
        &mut self.children
    }

    /// Sets the children: a change of the structure ([`structure`]).
    pub(crate) fn set_children(&mut self, children: Vec<Mob>) {
        *self.children_mut() = children;
    }
}

/// One updater of a node: its optional key ([`Mob::remove_updater`]), its function and its
/// [`Clock`]. The count of live updaters ([`updaters_alive`]) follows each one.
pub(crate) struct Hook {
    pub(crate) key: Option<u32>,
    pub(crate) f: Updater,
    pub(crate) clock: Clock,
}

impl Hook {
    fn new(key: Option<u32>, f: Updater, clock: Clock) -> Hook {
        HOOKS.with(|h| h.set(h.get() + 1));
        Hook { key, f, clock }
    }
}

impl Drop for Hook {
    fn drop(&mut self) {
        HOOKS.with(|h| h.set(h.get() - 1));
    }
}

/// A node, its serial number ([`Mob::id`]), which does not change, whether it is in the list
/// of the written nodes ([`take_written`]), its count of writes ([`Mob::writes`]) and the
/// animation that wrote it last ([`Mob::owner`]).
struct Shared {
    serial: usize,
    written: Cell<bool>,
    writes: Cell<u32>,
    owner: Cell<u32>,
    node: RefCell<Node>,
}

thread_local! {
    /// The serial number of the next node.
    static SERIAL: Cell<usize> = const { Cell::new(1) };
    /// The nodes of the run ([`close_run`]), and the count that was alive at the last prune.
    static RUN: RefCell<(Vec<Weak<Shared>>, usize)> = const { RefCell::new((Vec::new(), 0)) };
    /// The nodes written since the last [`take_written`], and the count that was alive at the
    /// last prune.
    static WRITTEN: RefCell<(Vec<Weak<Shared>>, usize)> = const { RefCell::new((Vec::new(), 0)) };
    /// The changes of the children of a node so far ([`structure`]).
    static STRUCTURE: Cell<u64> = const { Cell::new(0) };
    /// The updaters alive ([`updaters_alive`]).
    static HOOKS: Cell<usize> = const { Cell::new(0) };
    /// The calls of [`take_written`] so far ([`drains`]).
    static DRAINS: Cell<u64> = const { Cell::new(0) };
}

/// Pushes `node` on `list`. The list drops the nodes that died when it doubles, so it keeps
/// no memory of a node that was made and dropped.
fn push_pruned(list: &RefCell<(Vec<Weak<Shared>>, usize)>, node: &Rc<Shared>) {
    let (nodes, alive) = &mut *list.borrow_mut();
    if nodes.len() >= 2 * (*alive).max(1024) {
        nodes.retain(|w| w.strong_count() > 0);
        *alive = nodes.len();
    }
    nodes.push(Rc::downgrade(node));
}

/// The nodes written (each change of a node marks it) since the last call that still live, each one time.
/// A frame sink reads only these nodes again: a node that is not in the list looks as it did.
pub fn take_written() -> Vec<Mob> {
    DRAINS.with(|d| d.set(d.get() + 1));
    let nodes = WRITTEN.with(|w| {
        let (nodes, alive) = &mut *w.borrow_mut();
        *alive = 0;
        std::mem::take(nodes)
    });
    nodes
        .into_iter()
        .filter_map(|w| w.upgrade())
        .map(|node| {
            node.written.set(false);
            Mob(node)
        })
        .collect()
}

/// The calls of [`take_written`] so far. A reader of the list that sees another count than the
/// one after its own last call lost the writes that another call took: it reads all nodes.
pub fn drains() -> u64 {
    DRAINS.with(Cell::get)
}

/// The count of the changes of the children of any node so far: a frame sink walks the stage
/// again only when it changed.
pub fn structure() -> u64 {
    STRUCTURE.with(Cell::get)
}

/// The count of the updaters of all live nodes: with none, the stage has no updater to run.
pub fn updaters_alive() -> usize {
    HOOKS.with(Cell::get)
}

/// A new serial number.
fn serial() -> usize {
    SERIAL.with(|s| {
        let n = s.get();
        s.set(n + 1);
        n
    })
}

/// Adds `m` to the nodes of the run. The list drops the nodes that died when it doubles, so
/// it keeps no memory of a node that the run made and dropped.
fn join_run(m: &Mob) {
    RUN.with(|run| push_pruned(run, &m.0));
}

/// Ends the run: frees the content of each node that the run made and that still lives (its
/// points, its children, its updaters, its target and its saved state). The next node starts
/// a new run. A node of a closed run draws nothing.
pub fn close_run() {
    drop(take_written());
    let nodes = RUN.with(|run| {
        let (nodes, alive) = &mut *run.borrow_mut();
        *alive = 0;
        std::mem::take(nodes)
    });
    for w in nodes {
        let Some(node) = w.upgrade() else { continue };
        // Take the content out first: its drop can run host code.
        let content = match node.node.try_borrow_mut() {
            Ok(mut n) => {
                n.kind = Kind::Shape;
                (
                    std::mem::take(&mut n.path),
                    std::mem::take(&mut n.children),
                    std::mem::take(&mut n.updaters),
                    n.target.take(),
                    n.saved_state.take(),
                )
            }
            Err(_) => continue,
        };
        drop(content);
    }
}

/// A per-frame function of a node and the seconds since the last frame (Manim's
/// `add_updater` with `dt`; ignore the time for a plain updater).
pub(crate) type Updater = Rc<dyn Fn(&Mob, f64)>;

/// The clock of an updater in a move. A move runs once, on a tape that is compressed to its
/// length when it ends (`aula-engine`'s `chapter`). Outside a move, the two clocks are one.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Clock {
    /// The clock of the move: the updater runs on the tape, between the frames of the
    /// animations, with the Manim seconds of each part. An updater with no `dt`.
    Move,
    /// The clock of the video: the updater runs when the move ends, on its final frames, with
    /// real seconds. Its node is closed in the move: the move code does not read or change it.
    Real,
}

/// A shared handle to a node. See the module documentation.
#[derive(Clone)]
pub struct Mob(Rc<Shared>);

impl std::fmt::Debug for Mob {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let n = self.node();
        write!(f, "Mob({:?}, {} children)", n.kind, n.children.len())
    }
}

impl PartialEq for Mob {
    fn eq(&self, other: &Self) -> bool {
        Rc::ptr_eq(&self.0, &other.0)
    }
}
impl Eq for Mob {}

fn axis_value(min: f64, max: f64, d: f64) -> f64 {
    if d < 0.0 {
        min
    } else if d > 0.0 {
        max
    } else {
        (min + max) / 2.0
    }
}

impl Mob {
    /// A node of `kind` with `path` and `style`, without children.
    pub(crate) fn new(kind: Kind, path: Path, style: Style) -> Mob {
        Mob::made(Node {
            path,
            style,
            children: Vec::new(),
            name: match kind {
                Kind::Group => "VGroup",
                Kind::Shape => "VMobject",
                Kind::Text(_) => "Text",
                Kind::Arrow => "Arrow",
                Kind::Axis => "NumberLine",
                Kind::Points => "PMobject",
                Kind::Image(_) => "ImageMobject",
            },
            kind,
            updaters: Vec::new(),
            updating_suspended: false,
            target: None,
            saved_state: None,
            z_index: 0.0,
        })
    }

    /// The handle of the new node `node`, with a serial number, in the run.
    fn made(node: Node) -> Mob {
        let m = Mob(Rc::new(Shared {
            serial: serial(),
            written: Cell::new(false),
            writes: Cell::new(0),
            owner: Cell::new(0),
            node: RefCell::new(node),
        }));
        join_run(&m);
        m
    }

    /// A group of `children` (Manim `VGroup(*children)`).
    pub fn group<I: IntoIterator<Item = Mob>>(children: I) -> Mob {
        let g = Mob::new(Kind::Group, Path::default(), Style::default());
        g.node_mut().set_children(children.into_iter().collect());
        g
    }

    /// The node, read-only.
    pub fn node(&self) -> Ref<'_, Node> {
        self.0.node.borrow()
    }

    /// The node, writable. Do not hold it across calls that read the same node. The node goes
    /// in the list of the written nodes ([`take_written`]), its count of writes grows by one,
    /// and it has no owner ([`Mob::owner`]).
    pub(crate) fn node_mut(&self) -> RefMut<'_, Node> {
        if !self.0.written.replace(true) {
            WRITTEN.with(|w| push_pruned(w, &self.0));
        }
        self.0.writes.set(self.0.writes.get().wrapping_add(1));
        self.0.owner.set(0);
        self.0.node.borrow_mut()
    }

    /// The count of the writes of the node so far: each borrow of the node to change it.
    pub fn writes(&self) -> u32 {
        self.0.writes.get()
    }

    /// The token of the declared animation that wrote the node last
    /// ([`crate::declare::Segment`]), or 0: the last write was not one of a declared
    /// animation. Each write clears it, and a declared animation sets it after its own write.
    pub fn owner(&self) -> u32 {
        self.0.owner.get()
    }

    /// Marks the node as written last by the declared animation of `token`.
    pub(crate) fn own(&self, token: u32) {
        self.0.owner.set(token);
    }

    /// The serial number of the node: no two nodes of one process have the same one.
    pub fn id(&self) -> usize {
        self.0.serial
    }

    // --- tree ---------------------------------------------------------------

    /// The children, in drawing order.
    pub fn children(&self) -> Vec<Mob> {
        self.node().children.clone()
    }

    /// Child `i`.
    pub fn child(&self, i: usize) -> Mob {
        self.node().children[i].clone()
    }

    /// Appends `m` as a child (moving it to the end if it is already one).
    pub fn add(&self, m: &Mob) -> Mob {
        let mut n = self.node_mut();
        let children = n.children_mut();
        children.retain(|c| c != m);
        children.push(m.clone());
        drop(n);
        self.clone()
    }

    /// Removes the child `m` if present.
    pub fn remove(&self, m: &Mob) -> Mob {
        self.node_mut().children_mut().retain(|c| c != m);
        self.clone()
    }

    /// This node and all its descendants, depth first (Manim's `get_family`).
    pub fn family(&self) -> Vec<Mob> {
        let mut out = Vec::new();
        fn walk(m: &Mob, out: &mut Vec<Mob>) {
            out.push(m.clone());
            for c in m.node().children.iter() {
                walk(c, out);
            }
        }
        walk(self, &mut out);
        out
    }

    /// The family members that have points (what is drawn and morphed).
    pub(crate) fn family_with_points(&self) -> Vec<Mob> {
        self.family().into_iter().filter(|m| m.has_points()).collect()
    }

    /// True when the node itself has points.
    pub fn has_points(&self) -> bool {
        !self.node().path.is_empty()
    }

    // --- measuring --------------------------------------------------------------

    /// `(min, max)` corners over every point of the family, or `None` without points.
    pub fn bounds(&self) -> Option<(P, P)> {
        let mut lo = [f64::INFINITY; 2];
        let mut hi = [f64::NEG_INFINITY; 2];
        let mut any = false;
        fn walk(m: &Mob, lo: &mut P, hi: &mut P, any: &mut bool) {
            let n = m.node();
            for p in n.path.points() {
                *any = true;
                for k in 0..2 {
                    lo[k] = lo[k].min(p[k]);
                    hi[k] = hi[k].max(p[k]);
                }
            }
            for c in &n.children {
                walk(c, lo, hi, any);
            }
        }
        walk(self, &mut lo, &mut hi, &mut any);
        any.then_some((lo, hi))
    }

    /// `(min, max)` of this node's own path points, without children, or `None` when empty.
    /// Layout audits use this for a shape's stroke/fill box so a child label does not enlarge it.
    pub fn own_bounds(&self) -> Option<(P, P)> {
        let n = self.node();
        let mut lo = [f64::INFINITY; 2];
        let mut hi = [f64::NEG_INFINITY; 2];
        let mut any = false;
        for p in n.path.points() {
            any = true;
            for k in 0..2 {
                lo[k] = lo[k].min(p[k]);
                hi[k] = hi[k].max(p[k]);
            }
        }
        any.then_some((lo, hi))
    }

    /// Manim's `get_critical_point(direction)`: per axis the min, the max or the middle.
    pub fn critical(&self, direction: P) -> P {
        match self.bounds() {
            None => [0.0, 0.0],
            Some((lo, hi)) => {
                [axis_value(lo[0], hi[0], direction[0]), axis_value(lo[1], hi[1], direction[1])]
            }
        }
    }

    /// Centre of the bounding box.
    pub fn get_center(&self) -> P {
        self.critical([0.0, 0.0])
    }
    /// Centre x.
    pub fn x(&self) -> f64 {
        self.get_center()[0]
    }
    /// Centre y.
    pub fn y(&self) -> f64 {
        self.get_center()[1]
    }
    /// Bounding-box width.
    pub fn width(&self) -> f64 {
        self.bounds().map_or(0.0, |(lo, hi)| hi[0] - lo[0])
    }
    /// Bounding-box height.
    pub fn height(&self) -> f64 {
        self.bounds().map_or(0.0, |(lo, hi)| hi[1] - lo[1])
    }
    /// Midpoint of the left side.
    pub fn get_left(&self) -> P {
        self.critical([-1.0, 0.0])
    }
    /// Midpoint of the right side.
    pub fn get_right(&self) -> P {
        self.critical([1.0, 0.0])
    }
    /// Midpoint of the top side.
    pub fn get_top(&self) -> P {
        self.critical([0.0, 1.0])
    }
    /// Midpoint of the bottom side.
    pub fn get_bottom(&self) -> P {
        self.critical([0.0, -1.0])
    }
    /// Smallest x.
    pub fn left(&self) -> f64 {
        self.get_left()[0]
    }
    /// Largest x.
    pub fn right(&self) -> f64 {
        self.get_right()[0]
    }
    /// Largest y.
    pub fn top(&self) -> f64 {
        self.get_top()[1]
    }
    /// Smallest y.
    pub fn bottom(&self) -> f64 {
        self.get_bottom()[1]
    }

    /// The first point of the node's own path (an arrow's tail).
    pub fn start(&self) -> P {
        self.node().path.first_point().unwrap_or_default()
    }

    /// The last point: an arrow's tip point, else the last point of its own path.
    pub fn end(&self) -> P {
        let n = self.node();
        if matches!(n.kind, Kind::Arrow | Kind::Axis)
            && let Some(p) = n.children.first().and_then(|t| t.node().path.first_point())
        {
            return p;
        }
        n.path.last_point().unwrap_or_default()
    }

    /// Manim's `is_closed` on the node's own path.
    pub fn is_closed(&self) -> bool {
        self.node().path.is_closed()
    }

    /// The node's own curves as `[a0, h0, h1, a1]`.
    pub fn bezier_tuples(&self) -> Vec<[P; 4]> {
        self.node().path.tuples()
    }

    // --- placing ----------------------------------------------------------------

    /// Applies `f` to every point of the family.
    pub fn apply_points(&self, f: impl Fn(P) -> P) -> Mob {
        for m in self.family() {
            m.node_mut().path.map(&f);
        }
        self.clone()
    }

    /// Moves by `v`.
    pub fn shift(&self, v: P) -> Mob {
        self.apply_points(|p| p.add(v))
    }

    /// Scales by `k` about the centre.
    pub fn scale(&self, k: f64) -> Mob {
        let c = self.get_center();
        self.scale_about(k, c)
    }

    /// Scales by `k` about `point`.
    pub fn scale_about(&self, k: f64, point: P) -> Mob {
        self.apply_points(|p| point.add(p.sub(point).mul(k)))
    }

    /// Scales by `k` about the critical point in `edge` (Manim `about_edge`).
    pub fn scale_about_edge(&self, k: f64, edge: P) -> Mob {
        let c = self.critical(edge);
        self.scale_about(k, c)
    }

    /// Stretches axis `dim` (0 = x, 1 = y) by `k` about the critical point in `edge`.
    pub fn stretch(&self, k: f64, dim: usize, edge: P) -> Mob {
        let c = self.critical(edge);
        self.apply_points(|mut p| {
            p[dim] = c[dim] + (p[dim] - c[dim]) * k;
            p
        })
    }

    /// Stretches to `height` about the critical point in `edge`.
    pub fn stretch_to_fit_height(&self, height: f64, edge: P) -> Mob {
        let h = self.height();
        if h > 0.0 { self.stretch(height / h, 1, edge) } else { self.clone() }
    }

    /// Stretches to `width` about the critical point in `edge`.
    pub fn stretch_to_fit_width(&self, width: f64, edge: P) -> Mob {
        let w = self.width();
        if w > 0.0 { self.stretch(width / w, 0, edge) } else { self.clone() }
    }

    /// Scales uniformly to `width`.
    pub fn scale_to_fit_width(&self, width: f64) -> Mob {
        let w = self.width();
        if w > 0.0 { self.scale(width / w) } else { self.clone() }
    }

    /// Scales uniformly to `height`.
    pub fn scale_to_fit_height(&self, height: f64) -> Mob {
        let h = self.height();
        if h > 0.0 { self.scale(height / h) } else { self.clone() }
    }

    /// Rotates by `angle` radians about the centre.
    pub fn rotate(&self, angle: f64) -> Mob {
        let c = self.get_center();
        self.rotate_about(angle, c)
    }

    /// Rotates by `angle` radians about `point`.
    pub fn rotate_about(&self, angle: f64, point: P) -> Mob {
        let (s, co) = angle.sin_cos();
        self.apply_points(|p| {
            let d = p.sub(point);
            point.add([d[0] * co - d[1] * s, d[0] * s + d[1] * co])
        })
    }

    /// Moves the centre to `point`.
    pub fn move_to(&self, point: P) -> Mob {
        let c = self.get_center();
        self.shift(point.sub(c))
    }

    /// Moves the centre onto the centre of `other`.
    pub fn move_to_mob(&self, other: &Mob) -> Mob {
        let c = other.get_center();
        self.move_to(c)
    }

    /// Manim's `next_to(other, direction, buff)` with `aligned_edge=ORIGIN`.
    pub fn next_to(&self, other: &Mob, direction: P, buff: f64) -> Mob {
        self.next_to_aligned(other, direction, buff, [0.0, 0.0])
    }

    /// Manim's `next_to(other, direction, buff, aligned_edge)`: the critical point of
    /// `self` in `aligned_edge - direction` goes `buff` past the critical point of `other`
    /// in `aligned_edge + direction`.
    pub fn next_to_aligned(&self, other: &Mob, direction: P, buff: f64, aligned_edge: P) -> Mob {
        let target = other.critical(aligned_edge.add(direction));
        self.next_to_point_aligned(target, direction, buff, aligned_edge)
    }

    /// Manim's `next_to(point, direction, buff)`.
    pub fn next_to_point(&self, target: P, direction: P, buff: f64) -> Mob {
        self.next_to_point_aligned(target, direction, buff, [0.0, 0.0])
    }

    /// Manim's `next_to(point, direction, buff, aligned_edge)`.
    pub fn next_to_point_aligned(
        &self,
        target: P,
        direction: P,
        buff: f64,
        aligned_edge: P,
    ) -> Mob {
        let here = self.critical(aligned_edge.sub(direction));
        self.shift(target.sub(here).add(direction.mul(buff)))
    }

    /// Manim's `to_corner(direction, buff)` (also `to_edge` for one-axis directions). With a
    /// notice band ([`crate::notice_band`]), the bottom edge is the top of the band.
    pub fn to_corner(&self, direction: P, buff: f64) -> Mob {
        let half = [FRAME_WIDTH / 2.0, FRAME_HEIGHT / 2.0];
        let here = self.critical(direction);
        let mut shift = [0.0; 2];
        for k in 0..2 {
            let s = direction[k].signum() * (direction[k] != 0.0) as i32 as f64;
            // The top of the notice band is the bottom edge.
            let band = if k == 1 && s < 0.0 { crate::notice_band() } else { 0.0 };
            let target = s * half[k] + band;
            shift[k] = (target - here[k] - buff * direction[k]) * s.abs();
        }
        self.shift(shift)
    }

    /// Manim's `to_edge(direction, buff)`.
    pub fn to_edge(&self, direction: P, buff: f64) -> Mob {
        self.to_corner(direction, buff)
    }

    // --- style ----------------------------------------------------------------

    fn each_style(&self, f: impl Fn(&mut Style)) -> Mob {
        for m in self.family() {
            f(&mut m.node_mut().style);
        }
        self.clone()
    }

    /// Changes the style of the family, or of the node only (Manim's `family=False`).
    pub fn restyle(&self, family: bool, f: impl Fn(&mut Style)) -> Mob {
        if family {
            self.each_style(f)
        } else {
            f(&mut self.node_mut().style);
            self.clone()
        }
    }

    /// Manim's `z_index`.
    pub fn z_index(&self) -> f64 {
        self.node().z_index
    }

    /// Manim `set_z_index(z, family)`.
    pub fn set_z_index(&self, z: f64, family: bool) -> Mob {
        let members = if family { self.family() } else { vec![self.clone()] };
        for m in members {
            m.node_mut().z_index = z;
        }
        self.clone()
    }

    /// Manim `VMobject.pointwise_become_partial(other, a, b)`: the own path becomes the
    /// part of `other`'s own path from proportion `a` to `b`.
    pub fn pointwise_become_partial(&self, other: &Mob, a: f64, b: f64) -> Mob {
        let path = other.node().path.partial(a, b);
        self.node_mut().path = path;
        self.clone()
    }

    /// Replaces the child `old` with `new` in this node or the first member that holds it;
    /// false when no member holds it (Manim's `Scene.replace` inside families).
    pub fn replace_child(&self, old: &Mob, new: &Mob) -> bool {
        let at = self.node().children.iter().position(|c| c == old);
        if let Some(i) = at {
            self.node_mut().children_mut()[i] = new.clone();
            return true;
        }
        self.children().iter().any(|c| c.replace_child(old, new))
    }

    /// Fill colour and opacity of the family.
    pub fn set_fill(&self, color: Color, opacity: f64) -> Mob {
        self.each_style(|s| {
            s.fill = color;
            s.fill_opacity = opacity;
        })
    }

    /// The given parts of the fill of the family (Manim `set_fill(color, opacity)` with
    /// either left out).
    pub fn set_fill_parts(&self, color: Option<Color>, opacity: Option<f64>) -> Mob {
        self.each_style(|s| {
            if let Some(c) = color {
                s.fill = c;
            }
            if let Some(o) = opacity {
                s.fill_opacity = o;
            }
        })
    }

    /// The given parts of the stroke of the family (Manim `set_stroke(color, width,
    /// opacity)` with any left out).
    pub fn set_stroke_parts(
        &self,
        color: Option<Color>,
        width: Option<f64>,
        opacity: Option<f64>,
    ) -> Mob {
        self.each_style(|s| {
            if let Some(c) = color {
                s.stroke = c;
            }
            if let Some(w) = width {
                s.stroke_width = w;
            }
            if let Some(o) = opacity {
                s.stroke_opacity = o;
            }
        })
    }

    /// Fill opacity of the family.
    pub(crate) fn set_fill_opacity(&self, opacity: f64) -> Mob {
        self.each_style(|s| s.fill_opacity = opacity)
    }

    /// Stroke colour, width and opacity of the family.
    pub fn set_stroke(&self, color: Color, width: f64, opacity: f64) -> Mob {
        self.each_style(|s| {
            s.stroke = color;
            s.stroke_width = width;
            s.stroke_opacity = opacity;
        })
    }

    /// Stroke opacity of the family.
    pub(crate) fn set_stroke_opacity(&self, opacity: f64) -> Mob {
        self.each_style(|s| s.stroke_opacity = opacity)
    }

    /// Fill and stroke colour of the family (Manim `set_color`).
    pub fn set_color(&self, color: Color) -> Mob {
        self.each_style(|s| {
            s.fill = color;
            s.stroke = color;
        })
    }

    /// Fill and stroke opacity of the family (Manim `set_opacity`).
    pub fn set_opacity(&self, opacity: f64) -> Mob {
        self.each_style(|s| {
            s.fill_opacity = opacity;
            s.stroke_opacity = opacity;
        })
    }

    /// Manim `fade(darkness)`: multiplies both opacities by `1 - darkness`.
    pub fn fade(&self, darkness: f64) -> Mob {
        self.each_style(|s| {
            s.fill_opacity *= 1.0 - darkness;
            s.stroke_opacity *= 1.0 - darkness;
        })
    }

    /// The node's own style.
    pub fn style(&self) -> Style {
        self.node().style
    }
    /// The node's own fill opacity.
    pub fn fill_opacity(&self) -> f64 {
        self.node().style.fill_opacity
    }
    /// The highest fill opacity drawn in the family (text: of its glyphs, whatever the
    /// text node's own style says after a transform).
    pub fn drawn_fill_opacity(&self) -> f64 {
        self.family_with_points().iter().map(Mob::fill_opacity).fold(0.0, f64::max)
    }
    /// The node's own stroke opacity.
    pub fn stroke_opacity(&self) -> f64 {
        self.node().style.stroke_opacity
    }
    /// The node's own stroke width.
    pub fn stroke_width(&self) -> f64 {
        self.node().style.stroke_width
    }
    /// The node's own fill colour.
    pub fn fill_color(&self) -> Color {
        self.node().style.fill
    }

    // --- kinds ----------------------------------------------------------------

    /// Sets the Manim class name used in audit messages.
    pub(crate) fn named(&self, name: &'static str) -> Mob {
        self.node_mut().name = name;
        self.clone()
    }
    /// The Manim class name.
    pub fn class_name(&self) -> &'static str {
        self.node().name
    }

    /// True for text.
    pub fn is_text(&self) -> bool {
        matches!(self.node().kind, Kind::Text(_))
    }
    /// True for an arrow.
    pub fn is_arrow(&self) -> bool {
        self.node().kind == Kind::Arrow
    }
    /// True for an image ([`Kind::Image`]).
    pub fn is_image(&self) -> bool {
        matches!(self.node().kind, Kind::Image(_))
    }
    /// True for a point cloud ([`Kind::Points`]).
    pub fn is_points(&self) -> bool {
        self.node().kind == Kind::Points
    }
    /// The picture file, for an image.
    pub fn image_file(&self) -> Option<Rc<ImageFile>> {
        match &self.node().kind {
            Kind::Image(file) => Some(file.clone()),
            _ => None,
        }
    }
    /// Text attributes, for text.
    pub(crate) fn text_info(&self) -> Option<TextInfo> {
        match &self.node().kind {
            Kind::Text(t) => Some(t.clone()),
            _ => None,
        }
    }
    /// Manim's `Text.text` (no whitespace), for text.
    pub fn text(&self) -> String {
        self.text_info().map(|t| t.text).unwrap_or_default()
    }
    /// The characters of a text that no face of it draws (each shows as a missing-glyph
    /// box), each once, in order. Whitespace is not drawn, so it is not listed.
    pub fn missing_glyphs(&self) -> Vec<char> {
        self.text_info().map(|t| t.missing).unwrap_or_default()
    }
    /// The first text in this object and its parts that was made with other fonts than the
    /// fonts set now (made outside the run of its chapter): its content.
    pub fn text_of_other_fonts(&self) -> Option<String> {
        let now = crate::fonts::fonts_id();
        self.family().iter().find_map(|m| match &m.node().kind {
            Kind::Text(t) if t.fonts != now => Some(t.content.clone()),
            _ => None,
        })
    }
    /// The text as written, with its whitespace, for text.
    pub fn content(&self) -> String {
        self.text_info().map(|t| t.content).unwrap_or_default()
    }
    /// The font size now: the size it was made at, scaled with its height (Manim).
    pub fn font_size(&self) -> f64 {
        match self.text_info() {
            Some(t) if t.initial_height > 0.0 => self.height() / t.initial_height * t.size,
            Some(t) => t.size,
            None => 0.0,
        }
    }

    // --- copies -------------------------------------------------------------

    /// A deep copy: a new node tree with the same points, styles and kinds.
    pub fn copy(&self) -> Mob {
        let n = self.node();
        let m = Mob::made(Node {
            path: n.path.clone(),
            style: n.style,
            children: n.children.iter().map(Mob::copy).collect(),
            kind: n.kind.clone(),
            name: n.name,
            updaters: Vec::new(),
            updating_suspended: false,
            target: None,
            saved_state: None,
            z_index: n.z_index,
        });
        drop(n);
        m
    }

    /// Takes the points and styles of `other`'s family, member by member (both trees
    /// must have the same shape). Kinds and text attributes stay, as in Manim's
    /// `Transform`.
    pub fn become_points_of(&self, other: &Mob) {
        for (a, b) in self.family().iter().zip(other.family()) {
            if a == &b {
                continue;
            }
            let (path, style) = {
                let n = b.node();
                (n.path.clone(), n.style)
            };
            let mut n = a.node_mut();
            n.path = path;
            n.style = style;
        }
    }
}

impl Mob {
    // --- updaters -------------------------------------------------------------

    /// Adds a per-frame updater and runs it once now (Manim `add_updater` with
    /// `call_updater=True`). The engine runs the updaters of everything on stage on every
    /// frame.
    pub fn add_updater(&self, f: impl Fn(&Mob, f64) + 'static) -> Mob {
        let f: Updater = Rc::new(f);
        self.node_mut().updaters.push(Hook::new(None, f.clone(), Clock::Move));
        f(self, 0.0);
        self.clone()
    }

    /// Adds a per-frame updater without running it now (Manim CE's `add_updater`
    /// default, `call_updater=False`).
    pub fn push_updater(&self, f: impl Fn(&Mob, f64) + 'static) -> Mob {
        self.node_mut().updaters.push(Hook::new(None, Rc::new(f), Clock::Move));
        self.clone()
    }

    /// Adds a per-frame updater with `key`, which [`Mob::remove_updater`] removes, on `clock`;
    /// with `call_now`, runs it once now with dt 0.
    pub fn add_keyed_updater(
        &self,
        key: u32,
        call_now: bool,
        clock: Clock,
        f: impl Fn(&Mob, f64) + 'static,
    ) -> Mob {
        let f: Updater = Rc::new(f);
        self.node_mut().updaters.push(Hook::new(Some(key), f.clone(), clock));
        if call_now {
            f(self, 0.0);
        }
        self.clone()
    }

    /// Removes the node's own updaters with `key` (Manim `remove_updater`: the node only,
    /// not its members).
    pub fn remove_updater(&self, key: u32) -> Mob {
        self.node_mut().updaters.retain(|h| h.key != Some(key));
        self.clone()
    }

    /// Removes every updater of the family (Manim `clear_updaters`).
    pub fn clear_updaters(&self) -> Mob {
        self.clear_updaters_of(true)
    }

    /// Removes the updaters of the family, or of the node only (Manim's `recursive`).
    pub fn clear_updaters_of(&self, recursive: bool) -> Mob {
        let members = if recursive { self.family() } else { vec![self.clone()] };
        for m in members {
            m.node_mut().updaters.clear();
        }
        self.clone()
    }

    /// Runs the updaters of the node, then of its children (Manim `update(dt)`); a
    /// suspended node skips itself and its children.
    pub fn update(&self, dt: f64) {
        self.update_of(dt, true);
    }

    /// [`Mob::update`]; without `recursive`, the node's own updaters only (Manim's
    /// `update(dt, recursive)`).
    pub fn update_of(&self, dt: f64, recursive: bool) {
        self.update_clock(dt, recursive, None);
    }

    /// [`Mob::update_of`] with only the updaters on `clock` (all of them with `None`).
    pub fn update_clock(&self, dt: f64, recursive: bool, clock: Option<Clock>) {
        if self.node().updating_suspended {
            return;
        }
        let updaters: Vec<Updater> = self
            .node()
            .updaters
            .iter()
            .filter(|u| clock.is_none_or(|c| c == u.clock))
            .map(|u| u.f.clone())
            .collect();
        for f in updaters {
            f(self, dt);
        }
        if recursive {
            for c in self.children() {
                c.update_clock(dt, true, clock);
            }
        }
    }

    /// True when the node itself has an updater on the real clock ([`Clock::Real`]).
    pub fn on_real_clock(&self) -> bool {
        self.node().updaters.iter().any(|u| u.clock == Clock::Real)
    }

    /// Pauses the updaters of the family (Manim `suspend_updating`).
    pub fn suspend_updating(&self) {
        self.suspend_updating_of(true);
    }

    /// Pauses the updaters of the family, or of the node only (Manim's `recursive`).
    pub fn suspend_updating_of(&self, recursive: bool) {
        let members = if recursive { self.family() } else { vec![self.clone()] };
        for m in members {
            m.node_mut().updating_suspended = true;
        }
    }

    /// Resumes the updaters of the family and runs them once (Manim `resume_updating`).
    pub fn resume_updating(&self) {
        self.resume_updating_of(true);
    }

    /// Resumes the updaters of the family, or of the node only, and runs them once (Manim's
    /// `resume_updating(recursive)`).
    pub fn resume_updating_of(&self, recursive: bool) {
        let members = if recursive { self.family() } else { vec![self.clone()] };
        for m in members {
            m.node_mut().updating_suspended = false;
        }
        self.update_of(0.0, recursive);
    }

    /// Becomes a copy of `other`: points, styles, children and kind (Manim
    /// `become`). Updaters stay. When the two families have the same shape (the same number of
    /// children at each node), each node keeps its place and takes the points, the style and the
    /// kind of its node of `other`: a redraw on each frame (`always_redraw`) changes the looks of
    /// the same leaves, and makes no new nodes.
    pub fn become_copy_of(&self, other: &Mob) -> Mob {
        if self.id() != other.id() && same_shape(self, other) {
            take_looks(self, other);
            return self.clone();
        }
        let c = other.copy();
        let mut src = c.node_mut();
        let mut n = self.node_mut();
        n.path = std::mem::take(&mut src.path);
        n.style = src.style;
        n.set_children(std::mem::take(&mut src.children));
        n.kind = src.kind.clone();
        n.name = src.name;
        drop(n);
        self.clone()
    }

    // --- target and saved state -------------------------------------------------

    /// Manim `generate_target`: a copy of the node, kept as its target, which
    /// [`crate::anim::move_to_target`] morphs the node into.
    pub fn generate_target(&self) -> Mob {
        self.node_mut().target = None;
        let t = self.copy();
        self.node_mut().target = Some(t.clone());
        t
    }

    /// Manim's `target`, if the node has one.
    pub fn target(&self) -> Option<Mob> {
        self.node().target.clone()
    }

    /// Sets Manim's `target`.
    pub fn set_target(&self, target: Mob) {
        self.node_mut().target = Some(target);
    }

    /// Manim `save_state`: keeps a copy of the node, which [`Mob::restore`] and
    /// [`crate::anim::restore`] go back to.
    pub fn save_state(&self) -> Mob {
        self.node_mut().saved_state = None;
        let s = self.copy();
        self.node_mut().saved_state = Some(s);
        self.clone()
    }

    /// The copy that [`Mob::save_state`] kept, if any.
    pub fn saved_state(&self) -> Option<Mob> {
        self.node().saved_state.clone()
    }

    /// Manim `restore`: becomes the saved copy; false when there is none.
    pub fn restore(&self) -> bool {
        match self.saved_state() {
            Some(s) => {
                self.become_copy_of(&s);
                true
            }
            None => false,
        }
    }

    // --- arranging ------------------------------------------------------------

    /// Places each child next to the one before it along `direction`, `buff` apart, with
    /// the edges in `aligned_edge` lined up; with `center`, moves the group to the origin
    /// (Manim `arrange(direction, buff, center, aligned_edge=…)`).
    pub fn arrange(&self, direction: P, buff: f64, center: bool, aligned_edge: P) -> Mob {
        let children = self.children();
        for w in children.windows(2) {
            w[1].next_to_aligned(&w[0], direction, buff, aligned_edge);
        }
        if center { self.move_to([0.0, 0.0]) } else { self.clone() }
    }

    /// Moves so that the edge in `direction` lines up with the same edge of `other`
    /// (Manim `align_to(other, direction)`), per axis where `direction` is not zero.
    pub fn align_to(&self, other: &Mob, direction: P) -> Mob {
        self.align_to_point(other.critical(direction), direction)
    }

    /// Moves so that the edge in `direction` lines up with `point` (Manim
    /// `align_to(point, direction)`), per axis where `direction` is not zero.
    pub fn align_to_point(&self, point: P, direction: P) -> Mob {
        let here = self.critical(direction);
        let mut v = [0.0; 2];
        for k in 0..2 {
            if direction[k] != 0.0 {
                v[k] = point[k] - here[k];
            }
        }
        self.shift(v)
    }

    /// Moves so that the critical point in `edge` lands on `point` (Manim
    /// `move_to(point, aligned_edge=edge)`).
    pub fn move_to_aligned(&self, point: P, edge: P) -> Mob {
        let here = self.critical(edge);
        self.shift(point.sub(here))
    }

    /// Stretches to the bounding box of `other` and moves onto it (Manim
    /// `replace(other, stretch=True)`).
    pub fn replace_stretched(&self, other: &Mob) -> Mob {
        self.stretch_to_fit_width(other.width(), [0.0, 0.0]);
        self.stretch_to_fit_height(other.height(), [0.0, 0.0]);
        self.move_to_mob(other)
    }

    /// A point at proportion `alpha` of the arc length of the node's own path (Manim
    /// `point_from_proportion`).
    pub fn point_from_proportion(&self, alpha: f64) -> P {
        self.node().path.point_from_proportion(alpha)
    }

    /// Moves the node's own straight path so it runs from `start` to `end` (Manim
    /// `put_start_and_end_on`): the path is rotated and scaled about its start.
    pub fn put_start_and_end_on(&self, start: P, end: P) -> Mob {
        let (s0, e0) = (self.start(), self.node().path.last_point().unwrap_or_default());
        let v0 = e0.sub(s0);
        let v1 = end.sub(start);
        let n0 = v0.norm();
        if n0 < 1e-12 {
            return self.shift(start.sub(s0));
        }
        let k = v1.norm() / n0;
        let angle = v1[1].atan2(v1[0]) - v0[1].atan2(v0[0]);
        let (s, c) = angle.sin_cos();
        self.apply_points(|p| {
            let d = p.sub(s0).mul(k);
            start.add([d[0] * c - d[1] * s, d[0] * s + d[1] * c])
        })
    }
}

/// Whether the families of `a` and `b` have the same shape: the same number of children at each
/// node, and no node of one in the other.
fn same_shape(a: &Mob, b: &Mob) -> bool {
    let (x, y) = (a.node(), b.node());
    x.children().len() == y.children().len()
        && x.children().iter().zip(y.children()).all(|(c, d)| c.id() != d.id() && same_shape(c, d))
}

/// Gives each node of the family of `a` the points, the style, the kind and the name of its node
/// in the family of `b` (of the same shape).
fn take_looks(a: &Mob, b: &Mob) {
    {
        let from = b.node();
        let mut n = a.node_mut();
        n.path.clone_from(&from.path);
        n.style = from.style;
        n.kind.clone_from(&from.kind);
        n.name = from.name;
    }
    let (xs, ys) = (a.children(), b.children());
    for (x, y) in xs.iter().zip(&ys) {
        take_looks(x, y);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::shapes::rectangle;

    /// `become_copy_of` a family of the same shape keeps the nodes and takes the looks; a family
    /// of another shape takes copies of its children (#901 step 5).
    #[test]
    fn become_keeps_the_nodes_of_a_family_of_the_same_shape() {
        let holder = Mob::group([rectangle(1.0, 1.0), rectangle(1.0, 1.0)]);
        let kept = holder.children();
        let other = Mob::group([rectangle(2.0, 1.0).shift([3.0, 0.0]), rectangle(1.0, 3.0)])
            .set_fill(Color::hex("#FF0000"), 0.5);
        holder.become_copy_of(&other);
        assert_eq!(holder.children(), kept);
        assert!((holder.child(0).width() - 2.0).abs() < 1e-9);
        assert!((holder.child(0).x() - 3.0).abs() < 1e-9);
        assert!((holder.child(1).height() - 3.0).abs() < 1e-9);
        assert_eq!(holder.child(1).style().fill_opacity, 0.5);
        // The looks are copies: a change of `other` does not change `holder`.
        other.child(0).shift([1.0, 0.0]);
        assert!((holder.child(0).x() - 3.0).abs() < 1e-9);

        let three = Mob::group([rectangle(1.0, 1.0), rectangle(1.0, 1.0), rectangle(1.0, 1.0)]);
        holder.become_copy_of(&three);
        assert_eq!(holder.children().len(), 3);
        assert!(
            holder.children().iter().all(|c| !kept.contains(c) && !three.children().contains(c))
        );
    }

    #[test]
    fn next_to_with_an_aligned_edge() {
        let r = rectangle(2.0, 2.0);
        let s = rectangle(1.0, 1.0).next_to_aligned(&r, [1.0, 0.0], 0.25, [0.0, 1.0]);
        assert!((s.left() - 1.25).abs() < 1e-9 && (s.top() - 1.0).abs() < 1e-9);
    }

    #[test]
    fn placing() {
        let r = rectangle(2.0, 1.0).move_to([1.0, 1.0]);
        assert_eq!(r.get_center(), [1.0, 1.0]);
        let s = rectangle(1.0, 1.0).next_to(&r, [0.0, 1.0], 0.25);
        assert!((s.bottom() - 1.75).abs() < 1e-9);
        let c = rectangle(1.0, 1.0).to_corner([-1.0, 1.0], 0.5);
        assert!((c.left() + FRAME_WIDTH / 2.0 - 0.5).abs() < 1e-9);
        assert!((c.top() - 3.5).abs() < 1e-9);
    }

    #[test]
    fn the_top_of_the_notice_band_is_the_bottom_edge() {
        crate::set_notice_band(0.4);
        let down = rectangle(1.0, 1.0).to_edge([0.0, -1.0], 0.5);
        let corner = rectangle(1.0, 1.0).to_corner([1.0, -1.0], 0.5);
        let up = rectangle(1.0, 1.0).to_edge([0.0, 1.0], 0.5);
        crate::set_notice_band(0.0);
        assert!((down.bottom() + FRAME_HEIGHT / 2.0 - 0.9).abs() < 1e-9);
        assert!((corner.bottom() + FRAME_HEIGHT / 2.0 - 0.9).abs() < 1e-9);
        assert!((corner.right() - FRAME_WIDTH / 2.0 + 0.5).abs() < 1e-9);
        assert!((up.top() - 3.5).abs() < 1e-9);
    }

    #[test]
    fn family_order_is_preorder() {
        let a = rectangle(1.0, 1.0);
        let b = rectangle(1.0, 1.0);
        let inner = Mob::group([b.clone()]);
        let g = Mob::group([inner.clone(), a.clone()]);
        assert_eq!(g.family(), vec![g.clone(), inner, b, a]);
    }

    #[test]
    fn updaters_run_unless_suspended() {
        let r = rectangle(1.0, 1.0);
        r.add_updater(|m, dt| {
            m.shift([dt, 0.0]);
        });
        r.update(0.5);
        assert!((r.x() - 0.5).abs() < 1e-9);
        r.suspend_updating();
        r.update(0.5);
        assert!((r.x() - 0.5).abs() < 1e-9);
        assert_eq!(r.copy().node().updaters.len(), 0);
    }

    #[test]
    fn arrange_and_align() {
        let g = Mob::group([rectangle(1.0, 1.0), rectangle(1.0, 1.0)]).shift([3.0, 1.0]);
        g.arrange([0.0, -1.0], 0.5, true, [0.0, 0.0]);
        assert!((g.height() - 2.5).abs() < 1e-9);
        assert_eq!(g.get_center(), [0.0, 0.0]);
        // Without `center` the first child stays; `aligned_edge` lines up the left edges.
        let g = Mob::group([rectangle(1.0, 1.0), rectangle(3.0, 1.0)]).shift([3.0, 1.0]);
        g.arrange([0.0, -1.0], 0.5, false, [-1.0, 0.0]);
        assert_eq!(g.child(0).get_center(), [3.0, 1.0]);
        assert!((g.child(1).left() - g.child(0).left()).abs() < 1e-9);
        let p = rectangle(1.0, 1.0).align_to_point([2.0, 5.0], [1.0, 0.0]);
        assert_eq!(p.get_center(), [1.5, 0.0]);
        let a = rectangle(1.0, 1.0).shift([3.0, 2.0]);
        let b = rectangle(2.0, 2.0).align_to(&a, [0.0, 1.0]);
        assert!((b.top() - a.top()).abs() < 1e-9 && b.x().abs() < 1e-9);
        let l = crate::shapes::line([0.0, 0.0], [1.0, 0.0])
            .put_start_and_end_on([1.0, 1.0], [1.0, 3.0]);
        assert!((l.end()[1] - 3.0).abs() < 1e-9 && (l.end()[0] - 1.0).abs() < 1e-9);
    }
}

/// Manim's grid size of `arrange_in_grid` for `n` members: a missing count fits all the
/// members, and with neither the grid is about square (`cols` first). An error when the
/// grid has fewer cells than members or a count is 0.
pub fn grid_size(
    n: usize,
    rows: Option<usize>,
    cols: Option<usize>,
) -> Result<(usize, usize), String> {
    if rows == Some(0) || cols == Some(0) {
        return Err("rows and cols must be at least 1".into());
    }
    let cols = match (rows, cols) {
        (None, None) => Some((n as f64).sqrt().ceil().max(1.0) as usize),
        _ => cols,
    };
    let (rows, cols) = match (rows, cols) {
        (Some(r), Some(c)) => (r, c),
        (None, Some(c)) => (n.div_ceil(c).max(1), c),
        (Some(r), None) => (r, n.div_ceil(r).max(1)),
        (None, None) => unreachable!("cols is set above"),
    };
    if rows * cols < n {
        return Err(format!(
            "{rows} rows and {cols} cols have room for {} of the {n} submobjects",
            rows * cols
        ));
    }
    Ok((rows, cols))
}

impl Mob {
    /// Manim's `arrange_in_grid(rows, cols, buff=buff)`: children fill the grid row by
    /// row; each row is as tall and each column as wide as its biggest member; members
    /// are centred in their cells and the grid keeps the group's centre.
    pub fn arrange_in_grid(&self, rows: usize, cols: usize, buff: f64) -> Mob {
        let children = self.children();
        let start = self.get_center();
        let mut heights = vec![0.0f64; rows];
        let mut widths = vec![0.0f64; cols];
        for (i, c) in children.iter().enumerate() {
            let (r, k) = (i / cols, i % cols);
            if r >= rows {
                break;
            }
            heights[r] = heights[r].max(c.height());
            widths[k] = widths[k].max(c.width());
        }
        let mut y = 0.0;
        for (i, c) in children.iter().enumerate() {
            let (r, k) = (i / cols, i % cols);
            if r >= rows {
                break;
            }
            if k == 0 && r > 0 {
                y -= heights[r - 1] / 2.0 + buff + heights[r] / 2.0;
            }
            let x: f64 = widths[..k].iter().map(|w| w + buff).sum::<f64>() + widths[k] / 2.0;
            c.move_to([x, y]);
        }
        self.move_to(start)
    }
}

#[cfg(test)]
mod grid_tests {
    use super::*;
    use crate::shapes::rectangle;

    #[test]
    fn grid_rows_and_columns() {
        let g = Mob::group((0..6).map(|_| rectangle(1.0, 0.5)));
        g.arrange_in_grid(2, 3, 0.25);
        assert!((g.width() - 3.5).abs() < 1e-9);
        assert!((g.height() - 1.25).abs() < 1e-9);
        assert_eq!(g.get_center(), [0.0, 0.0]);
        // Row by row: child 1 is right of child 0, child 3 below child 0.
        assert!((g.child(1).x() - g.child(0).x() - 1.25).abs() < 1e-9);
        assert!((g.child(0).y() - g.child(3).y() - 0.75).abs() < 1e-9);
    }

    #[test]
    fn grid_sizes_as_manim() {
        assert_eq!(grid_size(6, None, None), Ok((2, 3)));
        assert_eq!(grid_size(10, None, None), Ok((3, 4)));
        assert_eq!(grid_size(6, Some(3), None), Ok((3, 2)));
        assert_eq!(grid_size(5, None, Some(2)), Ok((3, 2)));
        assert!(grid_size(7, Some(2), Some(3)).is_err());
        assert!(grid_size(3, Some(0), None).is_err());
    }
}
