//! The layout audits of the order pass: `audit` after every animation, and the BRIEF check
//! (`note_removed`). The order pass has no clock: a text is brief when it leaves in the move
//! that shows it, so it is never on screen at the end of a move.

use std::collections::{HashMap, HashSet};

use aula_core::{Color, Mob, P, Vec2Ext};

use aula_core::limits::PICTURE_SIDE;
use aula_core::{FRAME_HEIGHT, FRAME_WIDTH, PIXEL_HEIGHT, SCALE};

use crate::camera::safe_area;
use crate::chapter::Chapter;

/// A text in a message: quoted, with escapes.
fn debug(text: &str) -> String {
    format!("{text:?}")
}
use crate::text::Place;

/// Text nearer than this to other text is a collision.
pub(crate) const TEXT_GAP: f64 = 0.06;

/// The height in pixels of the frames of `aula export` (`VIDEO` in
/// `packages/aula-cli-src/src/media.ts`): the check of the size of a picture plans for it.
pub(crate) const EXPORT_HEIGHT: u32 = 720;
/// Smallest font size.
pub(crate) const MIN_FONT: f64 = 14.0;

/// LAYOUT messages by key, in the order of their first message.
/// Each message starts with the chapter line of the call that raised it.
#[derive(Default, Debug)]
pub(crate) struct Layout {
    entries: Vec<(String, Place, String)>,
    /// The chapter line of the current call (the `play` or `hold` being audited).
    pub(crate) place: Place,
}

/// The stable code of a layout finding, from the kind in its key (`overlap|…`).
fn layout_code(key: &str) -> &'static str {
    match key.split('|').next().unwrap_or("") {
        "brief" => "layout-brief",
        "tiny" => "layout-tiny",
        "glyph" => "layout-glyph",
        "frame" => "layout-frame",
        "notice" => "notice-overlap",
        "caption" => "caption-overlap",
        "arrow" => "layout-arrow",
        "overlap" => "layout-overlap",
        "shape" => "layout-shape",
        "contrast" => "layout-contrast",
        "picture" => "picture-too-large",
        _ => unreachable!("no code for the layout key {key}"),
    }
}

/// The fix of a layout finding, from the kind in its key (`overlap|…`).
fn fix(key: &str) -> &'static str {
    match key.split('|').next().unwrap_or("") {
        "brief" => "keep the text on screen until a later move, or do not show it",
        "tiny" => "make the font size larger",
        "glyph" => "use characters that the font has, or draw the symbol as a shape",
        "frame" => {
            "move it into the safe area: the frame less the margin of the camera modes on each side, and clear of the docked heading by the same margin (see Safe area in the Chapters page)"
        }
        "notice" => {
            "move it up: the notice band takes the bottom of the frame, and the content stays above it by the margin of the camera modes (toEdge and toCorner take the top of the band as the bottom edge)"
        }
        "caption" => {
            "move it up: captions and the controls of a player cover the bottom quarter of the frame (y below −2), so a text stays above it"
        }
        "arrow" => "move the arrow or the text",
        "overlap" => "move one of the texts",
        "shape" => "move the text clear of the box, or fade the box before the caption",
        "contrast" => "use a colour with a contrast of 4.5:1 or more on its background",
        "picture" => {
            "show the picture smaller: aula draws it at the limit, so it is less sharp than the frame"
        }
        _ => unreachable!("no fix for the layout key {key}"),
    }
}

impl Layout {
    /// Keeps the first message of a key.
    pub(crate) fn keep_first(&mut self, key: String, message: String) {
        if !self.entries.iter().any(|(k, _, _)| *k == key) {
            self.entries.push((key, self.place.clone(), message));
        }
    }
    /// Sets the message of a key, keeping its order.
    pub(crate) fn set(&mut self, key: String, message: String) {
        match self.entries.iter_mut().find(|(k, _, _)| *k == key) {
            Some(entry) => {
                entry.1 = self.place.clone();
                entry.2 = message;
            }
            None => self.entries.push((key, self.place.clone(), message)),
        }
    }
    /// The findings, in order, each at the line of the call that showed it. A finding with the
    /// message and the place of one before it (a text and the group that holds it) is dropped.
    pub fn diagnostics(&self) -> Vec<aula_diagnostic::Diagnostic> {
        let mut seen: Vec<(&Place, &String)> = vec![];
        self.entries
            .iter()
            .filter(|(_, place, message)| {
                let new = !seen.contains(&(place, message));
                seen.push((place, message));
                new
            })
            .map(|(key, place, message)| {
                // A missing glyph draws a box that export and the player would ship, so it is
                // an error; the other layout findings are judgment calls and stay warnings.
                let diagnostic = if key.split('|').next() == Some("glyph") {
                    aula_diagnostic::Diagnostic::error(message.trim_start())
                } else {
                    aula_diagnostic::Diagnostic::warning(message.trim_start())
                };
                diagnostic.code(layout_code(key)).at(place.clone()).hint(fix(key))
            })
            .collect()
    }
}

/// The bounds of one object, measured once per audit.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Bx {
    /// Centre x.
    pub(crate) x: f64,
    /// Centre y.
    pub(crate) y: f64,
    /// Width.
    pub(crate) width: f64,
    /// Height.
    pub(crate) height: f64,
}

impl Bx {
    /// The box is inside the box of half width `half[0]` and half height `half[1]` about the
    /// centre of the frame.
    fn within(&self, half: [f64; 2]) -> bool {
        self.x.abs() + self.width / 2.0 <= half[0] && self.y.abs() + self.height / 2.0 <= half[1]
    }

    /// The box grown by `margin` on each side.
    fn grown(&self, margin: [f64; 2]) -> Bx {
        Bx { width: self.width + 2.0 * margin[0], height: self.height + 2.0 * margin[1], ..*self }
    }

    fn from_corners(lo: P, hi: P) -> Bx {
        Bx {
            x: (lo[0] + hi[0]) / 2.0,
            y: (lo[1] + hi[1]) / 2.0,
            width: hi[0] - lo[0],
            height: hi[1] - lo[1],
        }
    }

    fn of(m: &Mob) -> Bx {
        match m.bounds() {
            None => Bx { x: 0.0, y: 0.0, width: 0.0, height: 0.0 },
            Some((lo, hi)) => Bx::from_corners(lo, hi),
        }
    }

    /// The node's own path box (no children): a shape's stroke/fill region.
    fn own(m: &Mob) -> Bx {
        match m.own_bounds() {
            None => Bx { x: 0.0, y: 0.0, width: 0.0, height: 0.0 },
            Some((lo, hi)) => Bx::from_corners(lo, hi),
        }
    }
}

/// `Boxes`: one [`Bx`] per object. An audit keeps the boxes of the texts that it checked; the
/// next audit drops those of the texts that changed ([`Memo`]).
#[derive(Default)]
pub(crate) struct Boxes(HashMap<usize, Bx>);

/// What one audit leaves for the next one, so that a text or a region that did not change is
/// not compared again with another one that did not change: its findings are already kept
/// (each finding keeps its first message).
#[derive(Default)]
pub(crate) struct Memo {
    /// The count of the reads of the written nodes after the audit ([`aula_core::drains`]).
    drain: Option<u64>,
    /// The texts and the regions that the audit compared.
    texts: HashSet<usize>,
    regions: HashSet<usize>,
    /// The boxes of the texts and of their lines.
    boxes: Boxes,
    /// Per text, the ids in draw order of the backdrop members under it (filled shapes and
    /// pictures) at the last audit: a text is checked again for `layout-contrast` only when
    /// that list changes or one of them was written.
    contrast: HashMap<usize, Vec<usize>>,
}

impl Boxes {
    fn get(&mut self, m: &Mob) -> Bx {
        *self.0.entry(m.id()).or_insert_with(|| Bx::of(m))
    }
}

/// `point` lies inside `b` grown by `margin`.
pub(crate) fn inside(point: P, b: &Bx, margin: f64) -> bool {
    (point[0] - b.x).abs() < b.width / 2.0 + margin
        && (point[1] - b.y).abs() < b.height / 2.0 + margin
}

/// The boxes of a text for the overlap test: one for each line of a paragraph (the code lines
/// and the line numbers of `Code`), so that a label can sit in the empty space of a line. Any
/// other text is one box. A line with no characters has no box.
fn pieces(boxes: &mut Boxes, t: &Mob) -> Vec<Bx> {
    if t.class_name() == "Paragraph" {
        t.children().iter().filter(|l| l.bounds().is_some()).map(|l| boxes.get(l)).collect()
    } else {
        vec![boxes.get(t)]
    }
}

/// `p` and `q` are nearer than [`TEXT_GAP`].
fn touch(p: &Bx, q: &Bx) -> bool {
    let dx = (p.width + q.width) / 2.0 - (p.x - q.x).abs();
    let dy = (p.height + q.height) / 2.0 - (p.y - q.y).abs();
    dx > -TEXT_GAP && dy > -TEXT_GAP
}

/// The axis-aligned boxes share a positive area. Edges that only touch do not count.
fn overlap(p: &Bx, q: &Bx) -> bool {
    let dx = (p.width + q.width) / 2.0 - (p.x - q.x).abs();
    let dy = (p.height + q.height) / 2.0 - (p.y - q.y).abs();
    dx > 0.0 && dy > 0.0
}

/// `inner` lies fully inside `outer` (edges inclusive): a label drawn in its box.
fn covers(outer: &Bx, inner: &Bx) -> bool {
    let left = |b: &Bx| b.x - b.width / 2.0;
    let right = |b: &Bx| b.x + b.width / 2.0;
    let bottom = |b: &Bx| b.y - b.height / 2.0;
    let top = |b: &Bx| b.y + b.height / 2.0;
    left(inner) >= left(outer)
        && right(inner) <= right(outer)
        && bottom(inner) >= bottom(outer)
        && top(inner) <= top(outer)
}

/// `over` mixed over `under` by `alpha` (clamped to 0..=1), per channel in sRGB.
fn mix(over: Color, alpha: f64, under: Color) -> Color {
    let alpha = alpha.clamp(0.0, 1.0);
    Color {
        r: over.r * alpha + under.r * (1.0 - alpha),
        g: over.g * alpha + under.g * (1.0 - alpha),
        b: over.b * alpha + under.b * (1.0 - alpha),
    }
}

/// The relative luminance of a colour (WCAG 2.2), as in `theme.ts`.
fn luminance(c: Color) -> f64 {
    let linear = |v: f64| if v <= 0.04045 { v / 12.92 } else { ((v + 0.055) / 1.055).powf(2.4) };
    0.2126 * linear(c.r) + 0.7152 * linear(c.g) + 0.0722 * linear(c.b)
}

/// The contrast ratio of two colours (WCAG 2.2), as in `theme.ts`.
fn contrast_ratio(a: Color, b: Color) -> f64 {
    let (hi, lo) = (luminance(a).max(luminance(b)), luminance(a).min(luminance(b)));
    (hi + 0.05) / (lo + 0.05)
}

/// The colour of a text as it is drawn: its fill colour mixed by the highest fill opacity
/// drawn in its family (its glyphs, whatever the text node's own style says).
fn drawn_colour(t: &Mob, backdrop: Color) -> Color {
    mix(t.fill_color(), t.drawn_fill_opacity(), backdrop)
}

/// A stage member that can be the backdrop of a text: a filled shape, or a picture (whose
/// colours the audit does not know: a piece over one is not checked).
struct Backdrop {
    id: usize,
    /// The draw order: `z_index`, then the place in the stage family (a stable sort, as in
    /// the frame).
    rank: (f64, usize),
    bx: Bx,
    fill: Color,
    opacity: f64,
    image: bool,
}

/// A visible 2D painted region: closed outline, fill, or image. Open strokes (lines, arrow
/// shafts) are not regions; the arrow check samples the shaft. New closed or filled kinds
/// match this test with no kind list to maintain.
fn is_region(m: &Mob) -> bool {
    if !m.has_points() || m.is_text() {
        return false;
    }
    let fill = m.fill_opacity();
    let stroke = m.stroke_opacity();
    if fill <= 0.2 && stroke <= 0.2 {
        return false;
    }
    m.is_closed() || fill > 0.2 || m.is_image()
}

impl Chapter {
    fn family_members(&self) -> Vec<Mob> {
        self.stage.family()
    }

    /// Flags anything taken off screen before a viewer could read it.
    /// `after` holds the ids of every object on the stage after the play: a text that is still
    /// there (in another group) did not leave.
    pub(crate) fn note_removed(&mut self, m: &Mob, after: &HashSet<usize>) {
        let Some((since, _)) = self.shown_at.remove(&m.id()) else { return };
        let words: Vec<String> = m
            .family()
            .iter()
            .filter(|p| p.is_text() && !after.contains(&p.id()))
            .map(Mob::content)
            .collect();
        if let Some(first) = words.first()
            && since == self.moment()
        {
            let message = format!("brief: {} leaves in the move that shows it", debug(first));
            self.layout.set(format!("brief|{}", m.id()), message);
        }
    }

    /// The checks after every animation. A pair of a text and a text, or of a text and a
    /// region, that the audit before compared is compared again only when one of the two
    /// changed: a member was written ([`aula_core::take_written`]).
    pub(crate) fn audit(&mut self) {
        let mut memo = std::mem::take(&mut self.memo);
        let written: HashSet<usize> = aula_core::take_written().iter().map(Mob::id).collect();
        let complete = memo.drain == Some(aula_core::drains() - 1);
        memo.drain = Some(aula_core::drains());
        let members = self.family_members();
        // A text changed when a member of it was written, or when the audit before did not
        // see it.
        let changed = |t: &Mob, memo: &Memo| {
            !complete
                || !memo.texts.contains(&t.id())
                || t.family().iter().any(|m| written.contains(&m.id()))
        };
        let mut boxes = Boxes::default();
        let mut fresh: HashSet<usize> = HashSet::new();
        for p in members.iter().filter(|p| p.is_text()) {
            let old = !changed(p, &memo);
            for m in std::iter::once(p.clone()).chain(p.children()) {
                if let Some(b) = memo.boxes.0.get(&m.id()).filter(|_| old) {
                    boxes.0.insert(m.id(), *b);
                }
            }
            if !old {
                fresh.insert(p.id());
            }
        }
        let now = self.moment();
        let texts: Vec<Mob> = members
            .iter()
            .filter(|p| p.is_text() && p.drawn_fill_opacity() > 0.2)
            .filter(|p| boxes.get(p).width > 0.05)
            .cloned()
            .collect();
        let in_text: HashSet<usize> = texts.iter().flat_map(Mob::family).map(|m| m.id()).collect();
        // Text that fades out (rather than being removed) also needs reading time. The
        // chrome (the chapter card) has its own timing.
        let chrome: HashSet<usize> =
            self.chrome.iter().flat_map(|m| m.family()).map(|m| m.id()).collect();
        let visible: Vec<&Mob> = texts.iter().filter(|t| !chrome.contains(&t.id())).collect();
        self.record_screen(&visible);
        let visible_ids: HashSet<usize> = visible.iter().map(|t| t.id()).collect();
        let mut kept = Vec::new();
        for (key, since, text) in std::mem::take(&mut self.text_since) {
            if visible_ids.contains(&key) {
                kept.push((key, since, text));
            } else if since == now {
                self.layout.keep_first(
                    format!("brief|{key}"),
                    format!("brief: {} leaves in the move that shows it", debug(&text)),
                );
            }
        }
        self.text_since = kept;
        let since: HashSet<usize> = self.text_since.iter().map(|(k, _, _)| *k).collect();
        for t in &visible {
            if !since.contains(&t.id()) {
                self.text_since.push((t.id(), now, t.content()));
            }
        }
        for t in texts.iter().filter(|t| fresh.contains(&t.id())) {
            let size = t.font_size();
            if size < MIN_FONT {
                self.layout.keep_first(
                    format!("tiny|{}", t.content()),
                    format!("tiny text ({size:.0}): {}", debug(&t.content())),
                );
            }
            let missing: String = t.missing_glyphs().into_iter().collect();
            if !missing.is_empty() {
                self.layout.keep_first(
                    format!("glyph|{}", t.content()),
                    format!(
                        "no glyph for {} (a box is drawn): {}",
                        debug(&missing),
                        debug(&t.content())
                    ),
                );
            }
        }
        self.audit_safe_area(&members, &texts, &in_text, &chrome);
        self.audit_pictures(&members);
        let arrows: Vec<Mob> =
            members.iter().filter(|p| p.is_arrow() && p.stroke_opacity() > 0.2).cloned().collect();
        for line in &arrows {
            let (start, end) = (line.start(), line.end());
            for t in &texts {
                let b = boxes.get(t);
                if (2..23).any(|k| inside(start.add(end.sub(start).mul(k as f64 / 24.0)), &b, 0.02))
                {
                    let key = format!("arrow|{}|{:.2}|{:.2}", t.content(), start[0], start[1]);
                    self.layout
                        .keep_first(key, format!("arrow crosses text: {}", debug(&t.content())));
                }
            }
        }
        let parts: Vec<Vec<Bx>> = texts.iter().map(|t| pieces(&mut boxes, t)).collect();
        let is_fresh: Vec<bool> = texts.iter().map(|t| fresh.contains(&t.id())).collect();
        for (i, a) in texts.iter().enumerate() {
            for (j, b) in texts.iter().enumerate().skip(i + 1) {
                if !is_fresh[i] && !is_fresh[j] {
                    continue;
                }
                if parts[i].iter().any(|p| parts[j].iter().any(|q| touch(p, q))) {
                    let (ta, tb) = (a.content(), b.content());
                    let (lo, hi) = if ta <= tb { (&ta, &tb) } else { (&tb, &ta) };
                    self.layout.keep_first(
                        format!("overlap|{lo}|{hi}"),
                        format!("text overlap: {} / {}", debug(&ta), debug(&tb)),
                    );
                }
            }
        }
        // Text vs every visible painted region. Glyphs under a text and tips under an arrow are
        // skipped (those families already have their own checks). A label fully inside a region
        // is intentional; a partial cross of glyph boxes with a foreign region's stroke/fill is not.
        let in_arrow: HashSet<usize> =
            arrows.iter().flat_map(Mob::family).map(|m| m.id()).collect();
        let regions: Vec<(usize, Bx, bool)> = members
            .iter()
            .filter(|m| is_region(m))
            .filter(|m| !in_text.contains(&m.id()) && !in_arrow.contains(&m.id()))
            .filter_map(|m| {
                let b = Bx::own(m);
                let id = m.id();
                let fresh = !complete || !memo.regions.contains(&id) || written.contains(&id);
                (b.width > 0.0 && b.height > 0.0).then_some((id, b, fresh))
            })
            .collect();
        for (i, t) in texts.iter().enumerate() {
            for (id, shape, fresh) in &regions {
                if !is_fresh[i] && !fresh {
                    continue;
                }
                if parts[i].iter().any(|piece| overlap(piece, shape) && !covers(shape, piece)) {
                    self.layout.keep_first(
                        format!("shape|{}|{id}", t.content()),
                        format!("text overlaps shape: {}", debug(&t.content())),
                    );
                }
            }
        }
        // Text contrast (WCAG 2.2, at least 4.5:1 for every size): the backdrop of a piece
        // is the frame background with each filled region that covers the piece and is drawn
        // before the text mixed over it, low to high in draw order. A picture under the
        // piece skips it; a region that only crosses the piece is not in the backdrop (the
        // shape check above warns for it), and a stroke-only shape has no fill to mix. The
        // chrome (the card, the docked heading) is in `texts`, so it is checked too. A text
        // is checked again only when it changed or the backdrop under it changed (the list
        // in the memo differs, or a member of it was written).
        let mut rank: HashMap<usize, (f64, usize)> = HashMap::new();
        for (index, m) in members.iter().enumerate() {
            rank.entry(m.id()).or_insert((m.z_index(), index));
        }
        let mut seen: HashSet<usize> = HashSet::new();
        let mut backdrop: Vec<Backdrop> = members
            .iter()
            .filter(|m| !in_text.contains(&m.id()) && seen.insert(m.id()))
            .filter_map(|m| {
                let opacity = m.fill_opacity();
                if opacity <= 0.0 {
                    return None;
                }
                let bx = Bx::own(m);
                (bx.width > 0.0 && bx.height > 0.0).then(|| Backdrop {
                    id: m.id(),
                    rank: rank[&m.id()],
                    bx,
                    fill: m.fill_color(),
                    opacity,
                    image: m.is_image(),
                })
            })
            .collect();
        backdrop.sort_by(|a, b| a.rank.0.total_cmp(&b.rank.0).then(a.rank.1.cmp(&b.rank.1)));
        let mut contrast_memo: HashMap<usize, Vec<usize>> = HashMap::new();
        for (i, t) in texts.iter().enumerate() {
            let pieces = &parts[i];
            let text_rank = rank[&t.id()];
            let mut per_piece: Vec<Vec<usize>> = Vec::new();
            let mut under: HashSet<usize> = HashSet::new();
            for piece in pieces {
                let covering: Vec<usize> = backdrop
                    .iter()
                    .enumerate()
                    .filter(|(_, r)| r.rank < text_rank && covers(&r.bx, piece))
                    .map(|(k, _)| k)
                    .collect();
                for &k in &covering {
                    under.insert(backdrop[k].id);
                }
                per_piece.push(covering);
            }
            let under: Vec<usize> =
                backdrop.iter().map(|r| r.id).filter(|id| under.contains(id)).collect();
            let backdrop_changed = memo.contrast.get(&t.id()) != Some(&under)
                || under.iter().any(|id| written.contains(id));
            contrast_memo.insert(t.id(), under);
            if !is_fresh[i] && !backdrop_changed {
                continue;
            }
            for (at, _) in pieces.iter().enumerate() {
                let covering = &per_piece[at];
                if covering.iter().any(|&k| backdrop[k].image) {
                    continue;
                }
                let mut colour = self.background();
                for &k in covering {
                    let r = &backdrop[k];
                    colour = mix(r.fill, r.opacity, colour);
                }
                let ratio = contrast_ratio(drawn_colour(t, colour), colour);
                if ratio < 4.5 {
                    self.layout.keep_first(
                        format!("contrast|{}", t.content()),
                        format!(
                            "low contrast: {} has {:.1}:1 on its background",
                            debug(&t.content()),
                            ratio
                        ),
                    );
                    break;
                }
            }
        }
        memo.contrast = contrast_memo;
        memo.texts = texts.iter().map(Mob::id).collect();
        memo.regions = regions.iter().map(|r| r.0).collect();
        memo.boxes = boxes;
        self.memo = memo;
    }
}

impl Chapter {
    /// The safe area ([`crate::camera::safe_area`]): each text and each painted region of the
    /// content (not the chrome) must be in the frame less the margin of the camera modes, and
    /// clear of the visible chrome by the same margin. So no camera mode can move it out of the
    /// frame or onto the docked heading. With a notice band ([`aula_core::notice_band`]), the
    /// content must also be above the band by the margin (`notice-overlap`): the notice of the
    /// video is chrome in the band. A text of the content must also be above the caption band
    /// ([`aula_core::CAPTION_BAND`], the bottom quarter of the frame) (`caption-overlap`); a
    /// shape in it is no finding. One finding for a text: in the notice band only
    /// `notice-overlap`, out of the safe area only `layout-frame`. The chrome does not move: it needs only the frame. A
    /// region that is out of the frame, and so not seen, is no finding. `texts` are the visible
    /// texts; `in_text` the ids of their members; `members` every member of the stage; `chrome`
    /// the ids of the chrome.
    /// Each picture whose texture would need more than [`PICTURE_SIDE`] pixels for a side in
    /// the export (`aula-texture`): its size on screen at the end of the move, in pixels of the
    /// export, with the most zoom of the camera mode of the chapter.
    fn audit_pictures(&mut self, members: &[Mob]) {
        let zoom = 1.0 + self.camera_mode().zoom;
        let pixels = SCALE * f64::from(EXPORT_HEIGHT) / f64::from(PIXEL_HEIGHT) * zoom;
        for m in members {
            let Some(file) = m.image_file() else { continue };
            let sides = {
                let node = m.node();
                let Some(sub) = node.path.subpaths.first() else { continue };
                let [Some(a), Some(b)] = [sub.curves.first(), sub.curves.get(1)] else { continue };
                [sub.start.sub(a[2]).norm(), a[2].sub(b[2]).norm()].map(|s| s * pixels)
            };
            let most = sides[0].max(sides[1]);
            if most > f64::from(PICTURE_SIDE) {
                self.layout.keep_first(
                    format!("picture|{}", file.path),
                    format!(
                        "picture too large: {} shows {:.0}×{:.0} pixels in the {EXPORT_HEIGHT}p export, more than {PICTURE_SIDE} pixels for a side",
                        debug(&file.path),
                        sides[0],
                        sides[1],
                    ),
                );
            }
        }
    }

    fn audit_safe_area(
        &mut self,
        members: &[Mob],
        texts: &[Mob],
        in_text: &HashSet<usize>,
        chrome: &HashSet<usize>,
    ) {
        let area = safe_area();
        let frame = [FRAME_WIDTH / 2.0, FRAME_HEIGHT / 2.0];
        let band = aula_core::notice_band();
        let regions: Vec<Mob> = members
            .iter()
            .filter(|m| is_region(m))
            .filter(|m| !in_text.contains(&m.id()))
            .filter(|m| {
                let b = Bx::own(m);
                b.width > 0.0 && b.height > 0.0
            })
            .cloned()
            .collect();
        let of = |m: &Mob| if m.is_text() { Bx::of(m) } else { Bx::own(m) };
        let (heading, content): (Vec<&Mob>, Vec<&Mob>) =
            texts.iter().chain(&regions).partition(|m| chrome.contains(&m.id()));
        let keep_off: Vec<Bx> = heading.iter().map(|m| of(m).grown(area.margin)).collect();
        for m in heading.iter().filter(|m| m.is_text()) {
            if !of(m).within(frame) {
                self.layout.keep_first(
                    format!("frame|{}", m.content()),
                    format!("off-frame: {}", debug(&m.content())),
                );
            }
        }
        for m in content {
            let b = of(m);
            if !m.is_text()
                && !overlap(
                    &b,
                    &Bx { x: 0.0, y: 0.0, width: 2.0 * frame[0], height: 2.0 * frame[1] },
                )
            {
                continue;
            }
            let (key, what) = if m.is_text() {
                (m.content(), debug(&m.content()))
            } else {
                (m.id().to_string(), format!("a {}", m.class_name()))
            };
            if band > 0.0 && b.y - b.height / 2.0 < band - frame[1] + area.margin[1] {
                self.layout
                    .keep_first(format!("notice|{key}"), format!("in the notice band: {what}"));
                continue;
            }
            if b.within(area.half()) && !keep_off.iter().any(|c| overlap(&b, c)) {
                if m.is_text() && b.y - b.height / 2.0 < -aula_core::CAPTION_BAND {
                    self.layout.keep_first(
                        format!("caption|{key}"),
                        format!("in the caption band: {what}"),
                    );
                }
                continue;
            }
            self.layout.keep_first(format!("frame|{key}"), format!("out of the safe area: {what}"));
        }
    }
}
