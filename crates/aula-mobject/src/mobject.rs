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

use crate::camera_effect::CameraEffect;
use crate::color::Color;
use crate::geometry::{P, Vec2Ext, sign};
use crate::limits::{CURVES, Count, place, product};
use crate::looping::{self, LoopBody};
use crate::path::Path;
use crate::{DOWN, FRAME_HEIGHT, FRAME_WIDTH, LEFT, NOTICE_BAND, ORIGIN, RIGHT, UP};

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
            stroke_width: crate::defaults::DEFAULT_STROKE_WIDTH,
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
    /// A loop (`m.Loop`, [`crate::looping`]): its own path is the three points that place its
    /// round, and its fill opacity and its stroke opacity are its opacity.
    Loop(Rc<LoopBody>),
    /// The rectangle that the camera shows ([`crate::camera_frame`]): it draws nothing. A copy of it
    /// is a [`Kind::Shape`].
    CameraFrame,
    /// The leaf of an area of the light or of the focus ([`crate::camera_effect`]): it draws nothing
    /// itself. A copy of it is a [`Kind::Shape`].
    CameraEffect(CameraEffect),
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
    /// The count of [`structure`] at the last change of the children; 0 before the first one.
    arranged: u64,
    /// What the node is.
    pub(crate) kind: Kind,
    /// The Manim class it stands for ("Rectangle", "VGroup", ...), for audit messages.
    pub(crate) name: &'static str,
    /// The letter of a glyph of a text or a formula ([`Mob::letter`]); 0 for another node.
    pub(crate) letter: u64,
    /// Functions run on each step of each play and wait (Manim updaters), each with an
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

/// The corners of a box with no points: each point is outside it.
const NO_CORNERS: [P; 2] = [[f64::INFINITY; 2], [f64::NEG_INFINITY; 2]];

/// Grows the box of `corners` to have `p` in it.
fn grow(corners: &mut [P; 2], p: P) {
    let [lo, hi] = corners;
    for k in 0..2 {
        lo[k] = if p[k] < lo[k] { p[k] } else { lo[k] };
        hi[k] = if p[k] > hi[k] { p[k] } else { hi[k] };
    }
}

impl Node {
    /// The children, in drawing order.
    pub fn children(&self) -> &[Mob] {
        &self.children
    }

    /// The children, to change: the change counts as a change of the structure
    /// ([`structure`]).
    pub(crate) fn children_mut(&mut self) -> &mut Vec<Mob> {
        self.arranged = STRUCTURE.with(|s| {
            s.set(s.get() + 1);
            s.get()
        });
        &mut self.children
    }

    /// Grows `corners` (the least and the most of each coordinate) by the box of the node: its own points, or the
    /// corners of the box of a loop. True when it has any.
    fn grow(&self, corners: &mut [P; 2]) -> bool {
        match &self.kind {
            Kind::Loop(body) => {
                let of_loop = looping::corners(body, &self.path);
                of_loop.iter().for_each(|p| grow(corners, *p));
                !of_loop.is_empty()
            }
            _ => {
                for s in &self.path.subpaths {
                    grow(corners, s.start);
                    s.curves.as_flattened().iter().for_each(|p| grow(corners, *p));
                }
                !self.path.is_empty()
            }
        }
    }

    /// Takes `kind` from another node. The camera frame stays the camera frame.
    fn take_kind(&mut self, kind: &Kind) {
        if self.kind != Kind::CameraFrame {
            self.kind.clone_from(kind);
        }
    }

    /// Sets the children: a change of the structure ([`structure`]).
    pub(crate) fn set_children(&mut self, children: Vec<Mob>) {
        *self.children_mut() = children;
    }
}

/// What an animation can change of a node ([`crate::looping::Saved`]).
pub(crate) struct Content {
    path: Path,
    style: Style,
    children: Vec<Mob>,
    kind: Kind,
    updating_suspended: bool,
}

/// One updater of a node: its optional key ([`Mob::remove_updater`]), its function and its
/// [`Clock`]. The count of live updaters ([`updaters_alive`]) follows each one.
pub(crate) struct Hook {
    pub(crate) key: Option<u32>,
    pub(crate) f: Updater,
}

impl Hook {
    fn new(key: Option<u32>, f: Updater) -> Hook {
        HOOKS.with(|h| h.set(h.get() + 1));
        Hook { key, f }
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
            Ok(mut n) => (
                std::mem::replace(&mut n.kind, Kind::Shape),
                std::mem::take(&mut n.path),
                std::mem::take(&mut n.children),
                std::mem::take(&mut n.updaters),
                n.target.take(),
                n.saved_state.take(),
            ),
            Err(_) => continue,
        };
        drop(content);
    }
}

/// A function of a node that keeps it in step with others (Manim's `add_updater`, with no `dt`).
pub(crate) type Updater = Rc<dyn Fn(&Mob)>;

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

/// The options of [`Mob::arrange_in_grid`] (Manim's keyword arguments of
/// `arrange_in_grid`): rows, columns, gaps, alignments, sizes and flow order.
#[derive(Clone, Debug)]
pub struct GridSettings {
    /// The number of rows; none derives it from `row_alignments` or `row_heights`.
    pub rows: Option<Count>,
    /// The number of columns; none derives it from `col_alignments` or `col_widths`.
    pub cols: Option<Count>,
    /// The gap between cells on each axis: `[horizontal, vertical]`.
    pub buff: P,
    /// The alignment in a cell when no row or column alignment applies.
    pub cell_alignment: P,
    /// One character for each row, top to bottom: `u` up, `c` centre, `d` down.
    pub row_alignments: Option<String>,
    /// One character for each column, left to right: `l` left, `c` centre, `r` right.
    pub col_alignments: Option<String>,
    /// The height of each row, top to bottom; none fits the row to its submobjects.
    pub row_heights: Option<Vec<Option<f64>>>,
    /// The width of each column, left to right; none fits the column to its submobjects.
    pub col_widths: Option<Vec<Option<f64>>>,
    /// The fill order: `rd` (the default), `dr`, `ld`, `dl`, `ru`, `ur`, `lu` or `ul`.
    pub flow_order: String,
}

impl Mob {
    /// A node of `kind` with `path` and `style`, without children.
    pub(crate) fn new(kind: Kind, path: Path, style: Style) -> Mob {
        Mob::made(Node {
            path,
            style,
            children: Vec::new(),
            arranged: 0,
            name: match kind {
                Kind::Group => "VGroup",
                Kind::Shape => "VMobject",
                Kind::Text(_) => "Text",
                Kind::Arrow => "Arrow",
                Kind::Axis => "NumberLine",
                Kind::Points => "PMobject",
                Kind::Image(_) => "ImageMobject",
                Kind::Loop(_) => "Loop",
                Kind::CameraFrame => "ScreenRectangle",
                Kind::CameraEffect(_) => "CameraEffect",
            },
            kind,
            letter: 0,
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
    /// ([`crate::declare::DeclaredSegment`]), or 0: the last write was not one of a declared
    /// animation. Each write clears it, and a declared animation sets it after its own write.
    pub fn owner(&self) -> u32 {
        self.0.owner.get()
    }

    /// Marks the node as written last by the declared animation of `token`.
    pub(crate) fn own(&self, token: u32) {
        self.0.owner.set(token);
    }

    /// A glyph of a text or a formula, which draws `letter` with `path`.
    pub(crate) fn glyph(letter: u64, path: Path, style: Style) -> Mob {
        let m = Mob::new(Kind::Shape, path, style).named("VMobjectFromSVGPath");
        m.node_mut().letter = letter;
        m
    }

    /// The letter that a glyph of a text or a formula draws, as a number; 0 for another node. Two
    /// glyphs with other letters are other shapes, also when they have the same number of points.
    pub fn letter(&self) -> u64 {
        self.node().letter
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

    /// The version of [`Mob::children`]: a number that a change of the children makes larger. A
    /// reader that keeps the list reads it again only when the version is another one.
    pub fn children_version(&self) -> u64 {
        self.node().arranged
    }

    /// The version of [`Mob::family`]: a number that a change of the children of a member makes
    /// larger. Each change has a number that no change before it had, so the largest one of the
    /// members tells it, also when a member leaves.
    pub fn family_version(&self) -> u64 {
        let n = self.node();
        n.children.iter().map(Mob::family_version).fold(n.arranged, u64::max)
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
        fn walk(m: &Mob, corners: &mut [P; 2]) -> bool {
            let n = m.node();
            let own = n.grow(corners);
            n.children.iter().fold(own, |any, c| walk(c, corners) | any)
        }
        let mut corners = NO_CORNERS;
        walk(self, &mut corners).then_some(corners.into())
    }

    /// `(min, max)` of this node's own path points, without children, or `None` when empty.
    /// Layout audits use this for a shape's stroke/fill box so a child label does not enlarge it.
    pub fn own_bounds(&self) -> Option<(P, P)> {
        let mut corners = NO_CORNERS;
        self.node().grow(&mut corners).then_some(corners.into())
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

    /// The first and the last point of its own path, without an arrow's tip.
    pub fn path_ends(&self) -> Option<(P, P)> {
        let n = self.node();
        n.path.first_point().zip(n.path.last_point())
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

    /// Applies `f` to every point of the family. A loop takes only a move, a scale, a stretch and
    /// a turn.
    pub fn apply_points(&self, f: impl Fn(P) -> P) -> Mob {
        self.map_points(&f);
        self.clone()
    }

    fn map_points(&self, f: &impl Fn(P) -> P) {
        let body = self.loop_body();
        let before = body.as_ref().map(|body| looping::corners(body, &self.node().path));
        self.node_mut().path.map(f);
        if let (Some(before), Some(body)) = (before, body) {
            let after = looping::corners(&body, &self.node().path);
            let near = |(p, q): (&P, &P)| f(*p).sub(*q).norm() < 1e-6;
            if !before.iter().zip(&after).all(near) {
                looping::shape_changed();
            }
        }
        for c in &self.node().children {
            c.map_points(f);
        }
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

    /// Manim's `to_corner(direction, buff)` (also `to_edge` for one-axis directions). With the
    /// notice band ([`NOTICE_BAND`]) reserved at the bottom of the frame, the bottom edge is the
    /// top of the band.
    pub fn to_corner(&self, direction: P, buff: f64) -> Mob {
        let half = [FRAME_WIDTH / 2.0, FRAME_HEIGHT / 2.0];
        let here = self.critical(direction);
        let mut shift = [0.0; 2];
        for k in 0..2 {
            let s = sign(direction[k]);
            // The top of the notice band is the bottom edge.
            let band = if k == 1 && s < 0.0 { NOTICE_BAND } else { 0.0 };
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
            m.restyle_own(&f);
        }
        self.clone()
    }

    /// Changes the style of the family, or of the node only (Manim's `family=False`).
    pub fn restyle(&self, family: bool, f: impl Fn(&mut Style)) -> Mob {
        if family {
            self.each_style(f)
        } else {
            self.restyle_own(&f);
            self.clone()
        }
    }

    /// Changes the style of the node itself with `f`; of a loop, only the opacity.
    fn restyle_own(&self, f: &impl Fn(&mut Style)) {
        let mut n = self.node_mut();
        match n.kind {
            Kind::Loop(_) => looping::restyle(&mut n.style, f),
            _ => f(&mut n.style),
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
        looping::repointed(self);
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

    /// A copy of what an animation can change of the node.
    pub(crate) fn content_now(&self) -> Content {
        let n = self.node();
        Content {
            path: n.path.clone(),
            style: n.style,
            children: n.children.clone(),
            kind: n.kind.clone(),
            updating_suspended: n.updating_suspended,
        }
    }

    /// Gives the node `content`.
    pub(crate) fn set_content(&self, content: Content) {
        let mut n = self.node_mut();
        n.path = content.path;
        n.style = content.style;
        n.kind = content.kind;
        n.updating_suspended = content.updating_suspended;
        if n.children != content.children {
            n.set_children(content.children);
        }
    }

    /// A deep copy: a new node tree with the same points, styles and kinds.
    pub fn copy(&self) -> Mob {
        let n = self.node();
        let m = Mob::made(Node {
            path: n.path.clone(),
            style: n.style,
            children: n.children.iter().map(Mob::copy).collect(),
            arranged: 0,
            kind: match &n.kind {
                Kind::CameraFrame | Kind::CameraEffect(_) => Kind::Shape,
                kind => kind.clone(),
            },
            name: n.name,
            letter: n.letter,
            updaters: Vec::new(),
            updating_suspended: false,
            target: None,
            saved_state: None,
            z_index: n.z_index,
        });
        drop(n);
        m
    }
}

impl Mob {
    // --- updaters -------------------------------------------------------------

    /// Adds an updater and runs it once now (Manim `add_updater` with `call_updater=True`). The
    /// engine runs the updaters of everything on stage on each step of each play and wait.
    pub fn add_updater(&self, f: impl Fn(&Mob) + 'static) -> Mob {
        let f: Updater = Rc::new(f);
        self.node_mut().updaters.push(Hook::new(None, f.clone()));
        f(self);
        self.clone()
    }

    /// Adds an updater with `key`, which [`Mob::remove_updater`] removes. It does not run now.
    pub fn add_keyed_updater(&self, key: u32, f: impl Fn(&Mob) + 'static) -> Mob {
        self.node_mut().updaters.push(Hook::new(Some(key), Rc::new(f)));
        self.clone()
    }

    /// Removes the node's own updaters with `key` (Manim `remove_updater`: the node only,
    /// not its members).
    pub fn remove_updater(&self, key: u32) -> Mob {
        self.node_mut().updaters.retain(|h| h.key != Some(key));
        self.clone()
    }

    /// Removes the updaters of the family, or of the node only (Manim's `recursive`).
    pub fn clear_updaters_of(&self, recursive: bool) -> Mob {
        let members = if recursive { self.family() } else { vec![self.clone()] };
        for m in members {
            m.node_mut().updaters.clear();
        }
        self.clone()
    }

    /// Runs the updaters of the node, then, with `recursive`, of its children (Manim
    /// `update(recursive)`); a suspended node skips itself and its children.
    pub fn update_of(&self, recursive: bool) {
        if self.node().updating_suspended {
            return;
        }
        let updaters: Vec<Updater> = self.node().updaters.iter().map(|u| u.f.clone()).collect();
        for f in updaters {
            f(self);
        }
        // An updater can change the list of the children, so the walk goes over a copy of it.
        if recursive && self.node().children.iter().any(Mob::updates) {
            for c in self.children() {
                c.update_of(true);
            }
        }
    }

    /// Whether [`Mob::update_of`] with `recursive` calls an updater.
    fn updates(&self) -> bool {
        let n = self.node();
        !n.updating_suspended && (!n.updaters.is_empty() || n.children.iter().any(Mob::updates))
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
        self.update_of(recursive);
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
        looping::takes(self, other);
        let c = other.copy();
        let mut src = c.node_mut();
        let mut n = self.node_mut();
        n.path = std::mem::take(&mut src.path);
        n.style = src.style;
        n.set_children(std::mem::take(&mut src.children));
        n.take_kind(&src.kind);
        n.name = src.name;
        n.letter = src.letter;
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

    /// The proportion of the arc length of the node's own path at `point` (Manim
    /// `proportion_from_point`); None when the point is not on the path.
    pub fn proportion_from_point(&self, point: P) -> Option<f64> {
        let curves = self.node().path.tuples();
        let steps = 64usize;
        let lengths: Vec<f64> = curves
            .iter()
            .map(|c| {
                let mut length = 0.0;
                for i in 0..steps {
                    let a = crate::path::curve_point(c, i as f64 / steps as f64);
                    let b = crate::path::curve_point(c, (i + 1) as f64 / steps as f64);
                    length += b.sub(a).norm();
                }
                length
            })
            .collect();
        let total: f64 = lengths.iter().sum();
        let mut before = 0.0;
        for (i, c) in curves.iter().enumerate() {
            for k in 0..=steps {
                let mut t = k as f64 / steps as f64;
                let mut h = 1.0 / steps as f64;
                for _ in 0..30 {
                    h /= 2.0;
                    let a = (t - h).max(0.0);
                    let b = (t + h).min(1.0);
                    let dist = |u: f64| crate::path::curve_point(c, u).sub(point).norm();
                    let best = [a, t, b]
                        .into_iter()
                        .reduce(|x, y| if dist(y) < dist(x) { y } else { x })
                        .unwrap_or(t);
                    t = best;
                }
                if crate::path::curve_point(c, t).sub(point).norm() < 1e-6 {
                    let mut partial = 0.0;
                    let n = ((t * steps as f64).round() as usize).max(1);
                    for j in 0..n {
                        let a = crate::path::curve_point(c, (j as f64 * t) / n as f64);
                        let b = crate::path::curve_point(c, ((j + 1) as f64 * t) / n as f64);
                        partial += b.sub(a).norm();
                    }
                    return Some(if total == 0.0 { 0.0 } else { (before + partial) / total });
                }
            }
            before += lengths[i];
        }
        None
    }

    /// Mirrors the points of the family across the line through `about` in direction `axis`
    /// (Manim `flip`); None when `axis` is `[0, 0]`.
    pub fn flip(&self, axis: P, about: P) -> Option<Mob> {
        let n = axis.norm();
        if n == 0.0 {
            return None;
        }
        let [ux, uy] = axis.mul(1.0 / n);
        let (a, b, c, d) = (2.0 * ux * ux - 1.0, 2.0 * ux * uy, 2.0 * ux * uy, 2.0 * uy * uy - 1.0);
        let f = |p: P| {
            let [x, y] = p.sub(about);
            about.add([a * x + b * y, c * x + d * y])
        };
        for m in self.family_with_points() {
            m.node_mut().path.map(&f);
        }
        Some(self.clone())
    }

    /// Moves the critical point in `direction` to the frame edge, `buff` inside (Manim
    /// `align_on_border`).
    pub fn align_on_border(&self, direction: P, buff: f64) -> Mob {
        let here = self.critical(direction);
        let mut v = [0.0; 2];
        for k in 0..2 {
            let d = direction[k];
            let sign = if d > 0.0 {
                1.0
            } else if d < 0.0 {
                -1.0
            } else {
                0.0
            };
            let half = if k == 0 { FRAME_WIDTH / 2.0 } else { FRAME_HEIGHT / 2.0 };
            v[k] = (sign * half - here[k] - buff * d) * sign.abs();
        }
        self.shift(v)
    }

    /// Moves the node inside the frame where an edge is past it, `buff` from the edge (Manim
    /// `shift_onto_screen`).
    pub fn shift_onto_screen(&self, buff: f64) -> Mob {
        for v in [UP, DOWN, LEFT, RIGHT] {
            let dim = if v[0] == 0.0 { 1 } else { 0 };
            let max = (if dim == 0 { FRAME_WIDTH / 2.0 } else { FRAME_HEIGHT / 2.0 }) - buff;
            let edge = self.critical(v);
            if edge[0] * v[0] + edge[1] * v[1] > max {
                let _ = self.to_edge(v, buff);
            }
        }
        self.clone()
    }

    /// Places each child in a cell of a grid and keeps the center of the group (Manim
    /// `arrange_in_grid`).
    pub fn arrange_in_grid(&self, o: &GridSettings) -> Result<Mob, String> {
        let mobs = self.children();
        let start = self.get_center();
        let col_count = o
            .col_alignments
            .as_ref()
            .map(|s| s.chars().count())
            .or_else(|| o.col_widths.as_ref().map(Vec::len));
        let row_count = o
            .row_alignments
            .as_ref()
            .map(|s| s.chars().count())
            .or_else(|| o.row_heights.as_ref().map(Vec::len));
        let mut cols = o.cols.map(Count::get).or(col_count);
        let rows = o.rows.map(Count::get).or(row_count);
        if rows.is_none() && cols.is_none() {
            cols = Some((mobs.len() as f64).sqrt().ceil() as usize);
        }
        let rows = rows.unwrap_or_else(|| {
            let c = cols.unwrap_or(1);
            if c == 0 {
                usize::from(!mobs.is_empty())
            } else {
                ((mobs.len() as f64) / (c as f64)).ceil() as usize
            }
        });
        let cols = cols.unwrap_or_else(|| {
            if rows == 0 {
                usize::from(!mobs.is_empty())
            } else {
                ((mobs.len() as f64) / (rows as f64)).ceil() as usize
            }
        });
        let (r, c) = (rows, cols);
        if product(&[("rows", r), ("cols", c)], CURVES)? < mobs.len() {
            return Err(format!(
                "{r} rows and {c} columns have too few cells for {} submobjects",
                mobs.len()
            ));
        }
        let [buff_x, buff_y] = o.buff;
        let row_align: Vec<P> =
            grid_alignments(o.row_alignments.as_deref(), r, "row", o.cell_alignment, true)?
                .into_iter()
                .rev()
                .collect();
        let col_align =
            grid_alignments(o.col_alignments.as_deref(), c, "col", o.cell_alignment, false)?;
        let flow = o.flow_order.as_str();
        if !matches!(flow, "rd" | "dr" | "ld" | "dl" | "ru" | "ur" | "lu" | "ul") {
            return Err(format!("flowOrder must be rd, dr, ld, dl, ru, ur, lu or ul; got {flow}"));
        }
        let at = |i: usize, j: usize| -> usize {
            match flow {
                "dr" => r - i - 1 + j * r,
                "dl" => r - i - 1 + (c - j - 1) * r,
                "ur" => i + j * r,
                "ul" => i + (c - j - 1) * r,
                "ld" => (r - i - 1) * c + (c - j - 1),
                "ru" => i * c + j,
                "lu" => i * c + (c - j - 1),
                _ => (r - i - 1) * c + j,
            }
        };
        let grid: Vec<Vec<Option<Mob>>> =
            (0..r).map(|i| (0..c).map(|j| mobs.get(at(i, j)).cloned()).collect()).collect();
        let measured_heights: Vec<f64> = grid
            .iter()
            .map(|cells| {
                cells.iter().map(|m| m.as_ref().map_or(0.0, Mob::height)).fold(0.0, f64::max)
            })
            .collect();
        let measured_widths: Vec<f64> = (0..c)
            .map(|j| {
                grid.iter()
                    .map(|cells| cells.get(j).and_then(|m| m.as_ref()).map_or(0.0, Mob::width))
                    .fold(0.0, f64::max)
            })
            .collect();
        let row_heights: Option<Vec<Option<f64>>> =
            o.row_heights.as_ref().map(|v| v.iter().rev().copied().collect());
        let heights = grid_sizes(row_heights.as_deref(), r, &measured_heights, "rowHeights")?;
        let widths = grid_sizes(o.col_widths.as_deref(), c, &measured_widths, "colWidths")?;
        let mut y = 0.0;
        for (i, cells) in grid.iter().enumerate().take(r) {
            let mut x = 0.0;
            for j in 0..c {
                let mob = cells.get(j).and_then(|m| m.as_ref());
                let w = widths.get(j).copied().unwrap_or(0.0);
                let h = heights.get(i).copied().unwrap_or(0.0);
                if let Some(mob) = mob {
                    let align = row_align
                        .get(i)
                        .copied()
                        .unwrap_or(ORIGIN)
                        .add(col_align.get(j).copied().unwrap_or(ORIGIN));
                    let cell = [x + ((align[0] + 1.0) * w) / 2.0, y + ((align[1] + 1.0) * h) / 2.0];
                    let here = mob.critical(align);
                    mob.shift(cell.sub(here));
                }
                x += w + buff_x;
            }
            y += heights.get(i).copied().unwrap_or(0.0) + buff_y;
        }
        Ok(self.move_to(start))
    }

    /// Gives both own paths the same number of curves, subpath by subpath (Manim
    /// `align_points`).
    pub fn align_points(&self, other: &Mob) -> Mob {
        if self.points().len() == other.points().len() {
            return self.clone();
        }
        for m in [self, other] {
            if !m.has_points() {
                let centre = m.get_center();
                let _ = m.set_points(&[centre]);
            }
        }
        let s1 = subpaths_of(&self.points());
        let s2 = subpaths_of(&other.points());
        let (mut p1, mut p2): (Vec<P>, Vec<P>) = (Vec::new(), Vec::new());
        for n in 0..s1.len().max(s2.len()) {
            let a = nth_subpath(&s1, n);
            let b = nth_subpath(&s2, n);
            p1.extend(crate::path::with_more_curves(&a, b.len().saturating_sub(a.len()) / 4));
            p2.extend(crate::path::with_more_curves(&b, a.len().saturating_sub(b.len()) / 4));
        }
        let _ = self.set_points(&p1);
        let _ = other.set_points(&p2);
        self.clone()
    }

    /// Adds `n` children: faded copies of the children, spread evenly (Manim
    /// `add_n_more_submobjects`).
    pub fn add_n_more_submobjects(&self, n: Count) -> Mob {
        let n = n.get();
        if n == 0 {
            return self.clone();
        }
        let current = self.children();
        if current.is_empty() {
            let added: Vec<Mob> = (0..n)
                .map(|_| {
                    let p = Mob::group([]);
                    let _ = p.set_points(&[self.get_center()]);
                    p.set_fill(p.fill_color(), 0.0);
                    p.set_stroke_parts(None, Some(0.0), Some(0.0));
                    p
                })
                .collect();
            self.node_mut().set_children(added);
            return self.clone();
        }
        let target = current.len() + n;
        let mut counts = vec![0usize; current.len()];
        for i in 0..target {
            let k = place(i, current.len(), target);
            counts[k] += 1;
        }
        let mut list = Vec::with_capacity(target);
        for (m, count) in current.iter().zip(counts) {
            list.push(m.clone());
            for _ in 1..count {
                let copy = m.copy();
                copy.fade(1.0);
                list.push(copy);
            }
        }
        self.node_mut().set_children(list);
        self.clone()
    }

    /// Takes the style of `other`, and with `family`, the styles of its children paired evenly
    /// (Manim `match_style`).
    pub fn match_style(&self, other: &Mob, family: bool) -> Mob {
        looping::takes(self, other);
        let style = other.style();
        self.node_mut().style = style;
        if !family {
            return self.clone();
        }
        let own = self.children();
        if own.is_empty() {
            return self.clone();
        }
        let theirs = other.children();
        let theirs = if theirs.is_empty() { vec![other.clone()] } else { theirs };
        let length = own.len().max(theirs.len());
        for i in 0..length {
            let a = &own[place(i, own.len(), length)];
            let b = &theirs[place(i, theirs.len(), length)];
            a.match_style(b, true);
        }
        self.clone()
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

/// The rows of `arrange_in_grid`: each cell's alignment from a character or `cell_alignment`.
fn grid_alignments(
    a: Option<&str>,
    n: usize,
    name: &str,
    cell_alignment: P,
    row: bool,
) -> Result<Vec<P>, String> {
    let keep = if row { RIGHT } else { UP };
    let Some(a) = a else {
        let default = [cell_alignment[0] * keep[0], cell_alignment[1] * keep[1]];
        return Ok(vec![default; n]);
    };
    let chars: Vec<char> = a.chars().collect();
    if chars.len() != n {
        return Err(format!("{name}Alignments has {} characters for {n} {name}s", chars.len()));
    }
    chars
        .into_iter()
        .map(|ch| match (row, ch) {
            (true, 'u') => Ok(UP),
            (false, 'l') => Ok(LEFT),
            (_, 'c') => Ok(ORIGIN),
            (true, 'd') => Ok(DOWN),
            (false, 'r') => Ok(RIGHT),
            _ => Err(format!("{name}Alignments has an unknown character {:?}", ch.to_string())),
        })
        .collect()
}

/// The sizes of each row or column of `arrange_in_grid`: given, or measured.
fn grid_sizes(
    given: Option<&[Option<f64>]>,
    n: usize,
    measured: &[f64],
    name: &str,
) -> Result<Vec<f64>, String> {
    let list: Vec<Option<f64>> = match given {
        Some(g) if !g.is_empty() => g.to_vec(),
        _ => vec![None; n],
    };
    if list.len() != n {
        return Err(format!("{name} has {} values for {n}", list.len()));
    }
    Ok(list
        .into_iter()
        .enumerate()
        .map(|(k, v)| v.unwrap_or_else(|| measured.get(k).copied().unwrap_or(0.0)))
        .collect())
}

/// The subpaths of control points, four for each curve: a curve that does not start where the
/// last one ended starts a new subpath (Manim `get_subpaths_from_points`).
fn subpaths_of(controls: &[P]) -> Vec<Vec<P>> {
    let mut out: Vec<Vec<P>> = Vec::new();
    for c in controls.as_chunks::<4>().0 {
        if let Some(last) = out.last_mut()
            && let Some(end) = last.last().copied()
            && end.sub(c[0]).norm() < 1e-6
        {
            last.extend_from_slice(c);
        } else {
            out.push(c.to_vec());
        }
    }
    out
}

/// Subpath `n`, or a point curve at the last point when there is no subpath `n` (Manim
/// `align_points`).
fn nth_subpath(list: &[Vec<P>], n: usize) -> Vec<P> {
    let last = list.last().and_then(|s| s.last().copied()).unwrap_or(ORIGIN);
    list.get(n).cloned().unwrap_or_else(|| vec![last; 4])
}

/// Whether two points are equal within `tolerance` and Manim's relative noise.
fn consider_points_equal(p0: P, p1: P, tolerance: f64) -> bool {
    (0..2).all(|k| (p0[k] - p1[k]).abs() <= tolerance + 1e-5 * p1[k].abs())
}

/// `[start, end)` point indices of each subpath of `points` (Manim
/// `get_subpath_split_indices_from_points`).
pub fn subpath_split_indices_from_points(points: &[P], tolerance: f64) -> Vec<(usize, usize)> {
    let mut out: Vec<(usize, usize)> = Vec::new();
    let curves = points.len() / 4;
    for i in 0..curves {
        let start = points[4 * i];
        if i > 0
            && let Some(previous) = out.last_mut()
            && consider_points_equal(points[4 * i - 1], start, tolerance)
        {
            previous.1 = 4 * i + 4;
        } else {
            out.push((4 * i, 4 * i + 4));
        }
    }
    out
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
    looping::takes(a, b);
    {
        let from = b.node();
        let mut n = a.node_mut();
        n.path.clone_from(&from.path);
        n.style = from.style;
        n.take_kind(&from.kind);
        n.name = from.name;
        n.letter = from.letter;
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
        let down = rectangle(1.0, 1.0).to_edge([0.0, -1.0], 0.5);
        let corner = rectangle(1.0, 1.0).to_corner([1.0, -1.0], 0.5);
        let up = rectangle(1.0, 1.0).to_edge([0.0, 1.0], 0.5);
        assert!((down.bottom() + FRAME_HEIGHT / 2.0 - (NOTICE_BAND + 0.5)).abs() < 1e-9);
        assert!((corner.bottom() + FRAME_HEIGHT / 2.0 - (NOTICE_BAND + 0.5)).abs() < 1e-9);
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
        // It runs one time when it is added.
        r.add_updater(|m| {
            m.shift([0.5, 0.0]);
        });
        r.update_of(true);
        assert!((r.x() - 1.0).abs() < 1e-9);
        r.suspend_updating();
        r.update_of(true);
        assert!((r.x() - 1.0).abs() < 1e-9);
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
