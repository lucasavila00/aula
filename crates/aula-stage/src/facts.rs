//! The facts of the stage after each animation of the order pass (#1392): the measured boxes of
//! the texts, the painted regions, the arrows and the pictures, the frame and its bands, and a
//! spatial query over the boxes. A loop (`m.Loop`) gives the facts of its objects at the start of
//! a round. The engine measures; it decides nothing about style. The style
//! rules (in TypeScript, `@beff/aula-method`) read these facts in their `play` hook.
//!
//! The facts are computed when the host asks for them ([`Chapter::stage_facts`]), one time for
//! each play: a video whose rules read no stage pays nothing for it. The spatial query
//! ([`StageFacts::near`], [`StageFacts::text_pairs`]) runs on a uniform grid over the frame, so
//! its cost follows the number of hits, not the square of the number of boxes.

use std::collections::{HashMap, HashSet};

use aula_mobject::{Color, FRAME_HEIGHT, FRAME_WIDTH, Mob, P, PIXEL_HEIGHT, SCALE, Vec2Ext};

use crate::ambient_motion::SAFE_AREA;
use crate::chapter::Chapter;
use aula_diagnostic::Location;

/// The height in pixels of an MP4 file with no `--resolution`: the size of a picture in the export plans for it.
pub const EXPORT_HEIGHT: u32 = 1080;

/// A text narrower than this (in scene units) is an empty text: it is not a fact.
const EMPTY_TEXT: f64 = 0.05;

/// The side of a cell of the grid of the spatial query, in scene units.
const CELL: f64 = 0.5;

/// A box in scene units: its lower-left and upper-right corners.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Bounds {
    /// The lower-left corner.
    pub low: P,
    /// The upper-right corner.
    pub high: P,
}

impl Bounds {
    const ZERO: Bounds = Bounds { low: [0.0, 0.0], high: [0.0, 0.0] };

    fn of(m: &Mob) -> Bounds {
        m.bounds().map_or(Bounds::ZERO, |(low, high)| Bounds { low, high })
    }

    /// The node's own path box (no children): a shape's stroke and fill.
    fn own(m: &Mob) -> Bounds {
        m.own_bounds().map_or(Bounds::ZERO, |(low, high)| Bounds { low, high })
    }

    /// The centre and the size, as the layout checks compute them.
    fn centre_size(&self) -> (P, P) {
        let centre = [(self.low[0] + self.high[0]) / 2.0, (self.low[1] + self.high[1]) / 2.0];
        (centre, [self.high[0] - self.low[0], self.high[1] - self.low[1]])
    }

    fn width(&self) -> f64 {
        self.high[0] - self.low[0]
    }

    fn height(&self) -> f64 {
        self.high[1] - self.low[1]
    }
}

/// `p` and `q` are nearer than `gap` on both axes (a positive overlap for a gap of 0).
fn nearer(p: &Bounds, q: &Bounds, gap: f64) -> bool {
    let (pc, ps) = p.centre_size();
    let (qc, qs) = q.centre_size();
    let dx = (ps[0] + qs[0]) / 2.0 - (pc[0] - qc[0]).abs();
    let dy = (ps[1] + qs[1]) / 2.0 - (pc[1] - qc[1]).abs();
    dx > -gap && dy > -gap
}

/// `inner` lies fully inside `outer` (edges inclusive).
fn covers(outer: &Bounds, inner: &Bounds) -> bool {
    let (oc, os) = outer.centre_size();
    let (ic, is) = inner.centre_size();
    ic[0] - is[0] / 2.0 >= oc[0] - os[0] / 2.0
        && ic[0] + is[0] / 2.0 <= oc[0] + os[0] / 2.0
        && ic[1] - is[1] / 2.0 >= oc[1] - os[1] / 2.0
        && ic[1] + is[1] / 2.0 <= oc[1] + os[1] / 2.0
}

/// What every fact has: the object, its class and where it first showed.
#[derive(Clone, Debug, PartialEq)]
pub struct Object {
    /// The same for the same object in every play of the chapter.
    pub id: usize,
    /// The Manim class of the object (`"Text"`, `"Paragraph"`, `"Square"`).
    pub kind: &'static str,
    /// The chapter line of the call that first showed it.
    pub place: Location,
    /// Its bounds: of the family for a text, an arrow and a picture; of its own path for a region.
    pub bounds: Bounds,
    /// Its bounds on the screen: `bounds` as the camera frame shows it ([`Camera`]). The two are equal
    /// for an object in screen space, and while the camera shows the full picture.
    pub screen_bounds: Bounds,
    /// True for an object in screen space ([`Chapter::add_fixed_in_frame`]), such as the notice.
    pub fixed_in_frame: bool,
}

/// A text on the stage.
#[derive(Clone, Debug, PartialEq)]
pub struct TextFact {
    /// The object.
    pub object: Object,
    /// Manim's `Text.text` (no whitespace).
    pub text: String,
    /// The text as written, with its whitespace: a finding quotes this, so the quoted text
    /// can be found in the source (#1400).
    pub content: String,
    /// One box for each line of a paragraph (and of `m.Code`); else the one box of the text. A
    /// line with no characters has no box.
    pub lines: Vec<Bounds>,
    /// The font size now.
    pub font_size: f64,
    /// The font size on the screen: `font_size` as the camera frame shows it.
    pub screen_font_size: f64,
    /// The largest drawn fill opacity of its letters.
    pub opacity: f64,
    /// The characters that no font of the video has, each one time.
    pub missing_glyphs: Vec<char>,
    /// For each line, the contrast ratio (WCAG 2.2) of the drawn colour of the text on its
    /// backdrop: the background of the frame with each filled object that covers the line and
    /// is drawn before the text mixed over it. None for a line over a picture.
    pub contrast: Vec<Option<f64>>,
    /// False when the light or the focus of the camera is on and less than half of the box of the text is
    /// in its area.
    pub lit: bool,
}

/// A painted region: a closed outline, a fill or a picture.
#[derive(Clone, Debug, PartialEq)]
pub struct RegionFact {
    /// The object.
    pub object: Object,
    /// The larger of the fill and the stroke opacity.
    pub opacity: f64,
    /// True for a part of an arrow (its tip).
    pub in_arrow: bool,
}

/// An arrow.
#[derive(Clone, Debug, PartialEq)]
pub struct ArrowFact {
    /// The object.
    pub object: Object,
    /// The start of its shaft.
    pub start: P,
    /// The end of its shaft.
    pub end: P,
    /// Its stroke opacity.
    pub opacity: f64,
}

/// A picture (`m.Image`).
#[derive(Clone, Debug, PartialEq)]
pub struct PictureFact {
    /// The object.
    pub object: Object,
    /// The file, as the video names it.
    pub file: String,
    /// The pixels of each side in the export, with the camera frame where it is now and the most zoom of
    /// the ambient motion.
    pub export_pixels: [f64; 2],
}

/// Where the camera of the chapter is.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Camera {
    /// The camera frame ([`Chapter::camera_frame`]): the part of world space that the screen shows. It
    /// is the frame of the picture while the chapter does not move it.
    pub frame: Bounds,
}

/// The stage at the end of one animation.
#[derive(Clone, Debug, Default)]
pub struct StageFacts {
    /// The chapter line of the call that the facts follow.
    pub place: Location,
    /// The number of moves (each `show` and `open`) so far: 0 before the first.
    pub moves: usize,
    /// The frame of the picture: the screen, and world space in the full picture.
    pub frame: Bounds,
    /// Where the camera is.
    pub camera: Camera,
    /// The margin of the ambient motion on each side: the safe area is the frame less it.
    pub margin: P,
    /// The safe area: no ambient motion moves a point of it out of the frame.
    pub safe_area: Bounds,
    /// The notice band at the bottom of the frame: always reserved, with or without a notice.
    pub notice_band: Bounds,
    /// The caption band: the bottom quarter of the frame, where captions show.
    pub caption_band: Bounds,
    /// Every text, also in screen space, in the order of the stage.
    pub texts: Vec<TextFact>,
    /// Every painted region that is not a part of a text, in the order of the stage.
    pub regions: Vec<RegionFact>,
    /// Every arrow.
    pub arrows: Vec<ArrowFact>,
    /// Every picture.
    pub pictures: Vec<PictureFact>,
    /// The first two animations (counted from 1) of the play whose objects share a member.
    pub shared: Option<(usize, usize)>,
    /// The grid of the boxes of the texts, then of the regions.
    grid: Grid,
}

impl Default for Bounds {
    fn default() -> Bounds {
        Bounds::ZERO
    }
}

impl StageFacts {
    /// The texts and the regions whose box is nearer than `gap` to `bounds`: their indexes in
    /// the texts, then the regions (a region `k` is `texts.len() + k`), in order.
    pub fn near(&self, bounds: &Bounds, gap: f64) -> Vec<usize> {
        let mut hits: Vec<usize> = self
            .grid
            .candidates(bounds, gap)
            .into_iter()
            .filter(|&k| nearer(&self.grid.boxes[k], bounds, gap))
            .collect();
        hits.sort_unstable();
        hits
    }

    /// Each pair of texts `(i, j)`, `i < j`, with two lines nearer than `gap`, one time, in
    /// order.
    pub fn text_pairs(&self, gap: f64) -> Vec<(usize, usize)> {
        let mut pairs = Vec::new();
        for (i, a) in self.texts.iter().enumerate() {
            let mut near: Vec<usize> = self
                .grid
                .candidates(&a.object.bounds, gap)
                .into_iter()
                .filter(|&j| j > i && j < self.texts.len())
                .collect();
            near.sort_unstable();
            for j in near {
                let b = &self.texts[j];
                if a.lines.iter().any(|p| b.lines.iter().any(|q| nearer(p, q, gap))) {
                    pairs.push((i, j));
                }
            }
        }
        pairs
    }
}

/// A uniform grid over the frame: each box is in each cell that it touches. A box out of the
/// frame is in the cells of the edge.
#[derive(Clone, Debug, Default)]
struct Grid {
    boxes: Vec<Bounds>,
    cells: Vec<Vec<usize>>,
    columns: usize,
    rows: usize,
}

impl Grid {
    fn new(boxes: Vec<Bounds>) -> Grid {
        let columns = (FRAME_WIDTH / CELL).ceil() as usize;
        let rows = (FRAME_HEIGHT / CELL).ceil() as usize;
        let mut grid = Grid { boxes: vec![], cells: vec![vec![]; columns * rows], columns, rows };
        for (k, b) in boxes.iter().enumerate() {
            let ([c0, c1], [r0, r1]) = grid.span(b, 0.0);
            for r in r0..=r1 {
                for c in c0..=c1 {
                    grid.cells[r * columns + c].push(k);
                }
            }
        }
        grid.boxes = boxes;
        grid
    }

    /// The columns and the rows of the cells that `b` grown by `gap` touches.
    fn span(&self, b: &Bounds, gap: f64) -> ([usize; 2], [usize; 2]) {
        let cell = |v: f64, origin: f64, count: usize| -> usize {
            let at = ((v - origin) / CELL).floor();
            if at.is_nan() || at < 0.0 { 0 } else { (at as usize).min(count - 1) }
        };
        let (x0, y0) = (-FRAME_WIDTH / 2.0, -FRAME_HEIGHT / 2.0);
        (
            [cell(b.low[0] - gap, x0, self.columns), cell(b.high[0] + gap, x0, self.columns)],
            [cell(b.low[1] - gap, y0, self.rows), cell(b.high[1] + gap, y0, self.rows)],
        )
    }

    /// The boxes in the cells that `b` grown by `gap` touches, each one time.
    fn candidates(&self, b: &Bounds, gap: f64) -> Vec<usize> {
        if self.boxes.is_empty() {
            return vec![];
        }
        let ([c0, c1], [r0, r1]) = self.span(b, gap);
        let mut seen = vec![false; self.boxes.len()];
        let mut out = Vec::new();
        for r in r0..=r1 {
            for c in c0..=c1 {
                for &k in &self.cells[r * self.columns + c] {
                    if !seen[k] {
                        seen[k] = true;
                        out.push(k);
                    }
                }
            }
        }
        out
    }
}

/// A visible 2D painted region: a closed outline, a fill, or a picture, with some opacity. Open
/// strokes (lines, arrow shafts) are not regions.
fn is_region(m: &Mob) -> bool {
    if !m.has_points() || m.is_text() || m.is_loop() || m.is_camera_frame() {
        return false;
    }
    let (fill, stroke) = (m.fill_opacity(), m.stroke_opacity());
    if fill <= 0.0 && stroke <= 0.0 {
        return false;
    }
    m.is_closed() || fill > 0.0 || m.is_image()
}

/// The boxes of a text for the overlap test: one for each line of a paragraph (the code lines
/// and the line numbers of `Code`), so that a label can sit in the empty space of a line. Any
/// other text is one box. A line with no characters has no box.
fn lines(t: &Mob) -> Vec<Bounds> {
    if t.class_name() == "Paragraph" {
        t.children().iter().filter(|l| l.bounds().is_some()).map(Bounds::of).collect()
    } else {
        vec![Bounds::of(t)]
    }
}

/// A stage member that can be the backdrop of a text: a filled shape, or a picture (whose
/// colours the engine does not know: a line over one has no contrast).
struct Backdrop {
    /// The draw order: `z_index`, then the place in the stage family (a stable sort, as in the
    /// frame).
    rank: (f64, usize),
    fill: Color,
    opacity: f64,
    image: bool,
}

/// The members of the stage and the objects of its loops, in order.
#[derive(Default)]
struct Members {
    all: Vec<Mob>,
    /// For each object of a loop, the loop on the stage that shows it.
    outer: HashMap<usize, Mob>,
}

impl Members {
    /// The member of the stage that shows `m`: the loop, for an object of a loop.
    fn shown<'a>(&'a self, m: &'a Mob) -> &'a Mob {
        self.outer.get(&m.id()).unwrap_or(m)
    }
}

impl Chapter {
    /// Records the chapter line of the objects on the stage that it shows for the first time
    /// (the order pass, after each play).
    pub(crate) fn note_shown(&mut self) {
        for m in self.stage.family() {
            self.first_shown.entry(m.id()).or_insert_with(|| self.place.clone());
        }
    }

    /// The facts of the stage now (the order pass): the host asks for them after a play, and
    /// [`StageFacts::near`] and [`StageFacts::text_pairs`] query them until the next call.
    pub fn stage_facts(&mut self) -> &StageFacts {
        let members = self.members();
        let facts = self.measure(&members);
        self.facts = facts;
        &self.facts
    }

    /// The facts of the last [`Chapter::stage_facts`].
    pub fn last_facts(&self) -> &StageFacts {
        &self.facts
    }

    /// The members of the stage, each loop with its objects after it.
    fn members(&mut self) -> Members {
        let mut members = Members::default();
        for m in self.stage.family() {
            self.add_member(m, None, &mut members);
        }
        members
    }

    /// Adds `m`, a member of the loop `outer` on the stage, to `members`; for a loop, its objects
    /// too, in their drawing order.
    fn add_member(&mut self, m: Mob, outer: Option<&Mob>, members: &mut Members) {
        if let Some(outer) = outer {
            members.outer.insert(m.id(), outer.clone());
        }
        members.all.push(m.clone());
        let Some(now) = m.loop_objects() else { return };
        // The same objects for each play: a fact has the same id in every play.
        let objects = self.loops.entry(m.id()).or_insert_with(|| now.copy()).clone();
        objects.become_copy_of(&now);
        let mut inner = objects.family();
        inner.sort_by(|a, b| a.z_index().total_cmp(&b.z_index()));
        for object in inner {
            self.add_member(object, Some(outer.unwrap_or(&m)), members);
        }
    }

    /// How many times larger than on the screen the zoomed display shows `m`: 1 when it does not show it, or
    /// when it shows it smaller.
    fn zoomed_scale(&self, m: &Mob) -> f64 {
        let Some(zoomed) = self.stage.used_zoomed() else { return 1.0 };
        let (small, own) = (Bounds::of(&zoomed.frame), Bounds::of(m));
        let on = (0..2).all(|k| own.low[k] < small.high[k] && own.high[k] > small.low[k]);
        if !on || !self.stage.contains(&zoomed.display) || self.fixed_in_frame.contains(m) {
            return 1.0;
        }
        (zoomed.display.width() / small.width())
            .max(zoomed.display.height() / small.height())
            .max(1.0)
    }

    fn measure(&self, on_stage: &Members) -> StageFacts {
        let members = &on_stage.all;
        let fixed: HashSet<usize> =
            self.fixed_in_frame.iter().flat_map(|m| m.family()).map(|m| m.id()).collect();
        // How many times larger the screen shows world space, and the centre of what it shows.
        let (scale, centre) = self.stage.camera_view().unwrap_or((1.0, [0.0, 0.0]));
        let in_screen_space = |m: &Mob| fixed.contains(&on_stage.shown(m).id());
        let on_screen = |m: &Mob, b: Bounds| {
            if in_screen_space(m) {
                return b;
            }
            let point = |p: P| p.sub(centre).mul(scale);
            Bounds { low: point(b.low), high: point(b.high) }
        };
        let scale_of = |m: &Mob| if in_screen_space(m) { 1.0 } else { scale };
        let object = |m: &Mob, bounds: Bounds| Object {
            id: m.id(),
            kind: m.class_name(),
            place: self
                .first_shown
                .get(&on_stage.shown(m).id())
                .cloned()
                .unwrap_or_else(|| self.place.clone()),
            bounds,
            screen_bounds: on_screen(m, bounds),
            fixed_in_frame: in_screen_space(m),
        };
        let texts: Vec<&Mob> =
            members.iter().filter(|p| p.is_text() && Bounds::of(p).width() > EMPTY_TEXT).collect();
        let in_text: HashSet<usize> =
            texts.iter().flat_map(|t| t.family()).map(|m| m.id()).collect();
        let arrows: Vec<&Mob> = members.iter().filter(|p| p.is_arrow()).collect();
        let in_arrow: HashSet<usize> =
            arrows.iter().flat_map(|a| a.family()).map(|m| m.id()).collect();
        let text_lines: Vec<Vec<Bounds>> = texts.iter().map(|t| lines(t)).collect();
        let contrast = self.contrast(on_stage, &texts, &text_lines, &in_text);
        let text_facts: Vec<TextFact> = texts
            .iter()
            .zip(text_lines)
            .zip(contrast)
            .map(|((t, lines), contrast)| TextFact {
                object: object(t, Bounds::of(t)),
                text: t.text(),
                content: t.content(),
                lines,
                font_size: t.font_size(),
                screen_font_size: t.font_size() * scale_of(t),
                opacity: t.drawn_fill_opacity(),
                missing_glyphs: t.missing_glyphs(),
                contrast,
                lit: in_screen_space(t)
                    || t.bounds().is_none_or(|(low, high)| self.stage.is_lit(low, high)),
            })
            .collect();
        // The small frame of the zoomed camera is on the part that it shows: it is no region.
        let zoomed = self.stage.used_zoomed();
        let in_small_frame = |m: &Mob| zoomed.is_some_and(|zoomed| zoomed.frame == *m);
        let regions: Vec<RegionFact> = members
            .iter()
            .filter(|m| is_region(m) && !in_text.contains(&m.id()) && !in_small_frame(m))
            .filter_map(|m| {
                let b = Bounds::own(m);
                (b.width() > 0.0 && b.height() > 0.0).then(|| RegionFact {
                    object: object(m, b),
                    opacity: m.fill_opacity().max(m.stroke_opacity()),
                    in_arrow: in_arrow.contains(&m.id()),
                })
            })
            .collect();
        let arrow_facts: Vec<ArrowFact> = arrows
            .iter()
            .map(|a| ArrowFact {
                object: object(a, Bounds::of(a)),
                start: a.start(),
                end: a.end(),
                opacity: a.stroke_opacity(),
            })
            .collect();
        let zoom = 1.0 + self.ambient_motion().zoom;
        let pixels = SCALE * f64::from(EXPORT_HEIGHT) / f64::from(PIXEL_HEIGHT) * zoom;
        let pictures: Vec<PictureFact> = members
            .iter()
            .filter_map(|m| {
                let file = m.image_file()?;
                let sides = {
                    let node = m.node();
                    let sub = node.path.subpaths.first()?;
                    let [Some(a), Some(b)] = [sub.curves.first(), sub.curves.get(1)] else {
                        return None;
                    };
                    [sub.start.sub(a[2]).norm(), a[2].sub(b[2]).norm()]
                        .map(|s| s * pixels * scale_of(m))
                };
                let larger = self.zoomed_scale(m);
                let sides = sides.map(|side| side * larger);
                Some(PictureFact {
                    object: object(m, Bounds::of(m)),
                    file: file.path.clone(),
                    export_pixels: sides,
                })
            })
            .collect();
        let area = SAFE_AREA;
        let half = area.half();
        let frame = [FRAME_WIDTH / 2.0, FRAME_HEIGHT / 2.0];
        let boxes: Vec<Bounds> = text_facts
            .iter()
            .map(|t| t.object.bounds)
            .chain(regions.iter().map(|r| r.object.bounds))
            .collect();
        StageFacts {
            place: self.place.clone(),
            moves: self.moment_count(),
            frame: Bounds { low: [-frame[0], -frame[1]], high: frame },
            camera: Camera {
                frame: Bounds {
                    low: centre.sub(frame.mul(1.0 / scale)),
                    high: centre.add(frame.mul(1.0 / scale)),
                },
            },
            margin: area.margin,
            safe_area: Bounds { low: [-half[0], -half[1]], high: half },
            notice_band: Bounds {
                low: [-frame[0], -frame[1]],
                high: [frame[0], aula_mobject::NOTICE_BAND - frame[1]],
            },
            caption_band: Bounds {
                low: [-frame[0], -frame[1]],
                high: [frame[0], -aula_mobject::CAPTION_BAND],
            },
            texts: text_facts,
            regions,
            arrows: arrow_facts,
            pictures,
            shared: self.shared,
            grid: Grid::new(boxes),
        }
    }

    /// For each text, the contrast of each of its lines on its backdrop: the frame background
    /// with each filled member that covers the line and is drawn before the text mixed over it,
    /// low to high in draw order. None for a line over a picture. A member that only crosses the
    /// line is not in the backdrop, and a stroke-only shape has no fill to mix.
    fn contrast(
        &self,
        on_stage: &Members,
        texts: &[&Mob],
        lines: &[Vec<Bounds>],
        in_text: &HashSet<usize>,
    ) -> Vec<Vec<Option<f64>>> {
        let members = &on_stage.all;
        let mut rank: HashMap<usize, (f64, usize)> = HashMap::new();
        for (index, m) in members.iter().enumerate() {
            rank.entry(m.id()).or_insert((on_stage.shown(m).z_index(), index));
        }
        let mut seen: HashSet<usize> = HashSet::new();
        let mut backdrop: Vec<(Backdrop, Bounds)> = members
            .iter()
            .filter(|m| !m.is_loop() && !in_text.contains(&m.id()) && seen.insert(m.id()))
            .filter_map(|m| {
                let opacity = m.fill_opacity();
                if opacity <= 0.0 {
                    return None;
                }
                let b = Bounds::own(m);
                (b.width() > 0.0 && b.height() > 0.0).then(|| {
                    let fill = m.fill_color();
                    (Backdrop { rank: rank[&m.id()], fill, opacity, image: m.is_image() }, b)
                })
            })
            .collect();
        backdrop
            .sort_by(|a, b| a.0.rank.0.total_cmp(&b.0.rank.0).then(a.0.rank.1.cmp(&b.0.rank.1)));
        let grid = Grid::new(backdrop.iter().map(|(_, b)| *b).collect());
        texts
            .iter()
            .zip(lines)
            .map(|(t, pieces)| {
                let text_rank = rank[&t.id()];
                pieces
                    .iter()
                    .map(|piece| {
                        let mut covering: Vec<usize> = grid
                            .candidates(piece, 0.0)
                            .into_iter()
                            .filter(|&k| {
                                backdrop[k].0.rank < text_rank && covers(&backdrop[k].1, piece)
                            })
                            .collect();
                        covering.sort_unstable();
                        if covering.iter().any(|&k| backdrop[k].0.image) {
                            return None;
                        }
                        let mut colour = self.background();
                        for &k in &covering {
                            let r = &backdrop[k].0;
                            colour = colour.lerp(r.fill, r.opacity.clamp(0.0, 1.0));
                        }
                        let drawn =
                            colour.lerp(t.fill_color(), t.drawn_fill_opacity().clamp(0.0, 1.0));
                        Some(aula_mobject::color::contrast(drawn, colour))
                    })
                    .collect()
            })
            .collect()
    }
}
