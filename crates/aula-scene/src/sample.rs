//! The sampler: the picture of a scene at a time in seconds, as a flat command buffer. The web app (Canvas 2D, in a render
//! worker) and the export (vello_cpu) run this same code, so they show the same scene at the same
//! time.
//!
//! The buffer is `u32` words, and a number is the bits of an `f32`. Each command starts with its
//! op:
//!
//! | Op | Words after the op |
//! | --- | --- |
//! | [`op::CLEAR`] | the colour of the frame: red, green, blue |
//! | [`op::EMPTY`] | none: the frame starts transparent, because a clip shows behind it |
//! | [`op::FILL`] | the path (see below), the transform `a b c d e f`, red, green, blue, opacity |
//! | [`op::STROKE`] | the path, the transform, red, green, blue, opacity, the width, `cap + (join << 8)` |
//! | [`op::PICTURE`] | the picture, the transform, the opacity |
//! | [`op::CLIP`] | the path, the transform: the commands up to the next `UNCLIP` draw only in this path (non-zero rule) |
//! | [`op::UNCLIP`] | none |
//! | [`op::AREA`] | the path, the transform, the width of the soft edge in the pixels of the frame, the share |
//! | [`op::FOCUS`] | the size of the blur in the pixels of the frame |
//! | [`op::LIGHT`] | red, green, blue, the strength |
//!
//! The last three are the effects of the camera on all that is drawn before them. The [`op::AREA`]
//! commands just before an [`op::FOCUS`] or an [`op::LIGHT`] are its mask: the sum of the areas, each
//! filled with the non-zero rule, with its soft edge (its outline is in the middle of the edge), times
//! its share. The shares add up to 1. The focus shows the picture blurred where the mask is 0, and
//! as it is where the mask is 1. The size of the blur is the standard deviation of a Gaussian. The
//! light mixes the colour over the picture: `strength × (1 − mask)` of it.
//!
//! The order is that of ADR 71: the world, the focus, the light, the zoomed display, the fade at the
//! end of the chapter, then the things in screen space, which no effect changes. A frame over a
//! clip has only the things in screen space ([`Behind`]).
//!
//! A path is two words: its id and the word where its outline starts (the form of
//! [`crate::binary`]). An id that is not 0 is outline `id - 1` of the scene: it is in the words
//! of the scene, and it is the same on each frame that shows it, so a painter can keep what it
//! made of it. Id 0 is an outline between two outlines, which this function makes in the
//! geometry buffer of this frame ([`Frame::geometry`]). A fill fills all the paths of the outline
//! with the non-zero rule; a stroke strokes each path (a miter join has the limit 10). The
//! transform maps the points of the outline to the pixels of the frame:
//! `x' = a x + c y + e`, `y' = b x + d y + f`. A picture is drawn from (0, 0) to its size in
//! pixels.
//!
//! The time is exact: there is no nearest frame. A layer shows when `start <= time < stop`. For each
//! layer that shows (from the index of its second), the sampler
//! finds the segment at that time (a binary search), and computes it ([`crate::scene::Kind`]):
//! the progress `u` of a segment of an animation comes from its clock, and each clock is
//! computed one time for each frame.
//!
//! A loop layer ([`crate::scene::LoopLayer`]) has no command. For each layer that is in it, the
//! sampler puts the place and the opacity of the loop on the command, and finds the segment at the
//! part of the round that is done.
//!
//! The zoomed display ([`Space::ZoomedDisplay`]) draws its own fill, then the world a
//! second time: a `CLIP` with its outline, the commands of each layer in world space that is not of the
//! zoomed display itself, and an `UNCLIP`. In them, the box of the small frame goes to the corners of the
//! display.
//!
//! The sampler keeps its buffers ([`Sampler::new`] sizes them for the frame that needs the most):
//! after the first frame, a frame allocates only for the kinds that compute a path with the
//! functions of `aula-mobject` (`partial`, `border-fill` and `along`).
//!
//! A slide (#1262, #1311) is one of these frames split in two
//! ([`Sampler::frame_with_text`]): the picture, scaled to fit the top part of the frame, a
//! solid band across the bottom part, and the frame of a text scene in the band. The text's
//! outlines are copied into this frame's geometry and take the ambient motion at a nearer depth
//! ([`TEXT_DEPTH`]), so the picture and the text are one frame, painted by the same painter,
//! and never overlap.

use aula_mobject::SCALE;
use aula_mobject::camera_effect::CameraEffect;
use aula_mobject::declare::{Window, pixel};
use aula_mobject::geometry::{Affine, IDENTITY, apply, compose};
use aula_mobject::path::{part_piece, part_range, point_at_share};
use aula_mobject::rate::{Named, smooth, table_at};
use aula_timing::FPS;

use crate::binary::{LOOP, LayerRef, NO_LOOP, PICTURE, SceneView, SegmentRef, TIME, kind, window};
use crate::layers::{Screen, Shown, World};
use crate::scene::{RATE_LOOP, RATE_TABLE, Space, View};

/// The ops of the commands.
pub mod op {
    /// Fill the frame with a colour.
    pub const CLEAR: u32 = 0;
    /// Fill an outline.
    pub const FILL: u32 = 1;
    /// Stroke an outline.
    pub const STROKE: u32 = 2;
    /// Draw a picture.
    pub const PICTURE: u32 = 3;
    /// Draw only in an outline, up to the next `UNCLIP`. A clip is never in another clip.
    pub const CLIP: u32 = 4;
    /// Draw on the full frame again.
    pub const UNCLIP: u32 = 5;
    /// An area of the mask of the next effect.
    pub const AREA: u32 = 6;
    /// Blur what is drawn, outside the mask.
    pub const FOCUS: u32 = 8;
    /// Mix a colour over what is drawn, outside the mask.
    pub const LIGHT: u32 = 7;
    /// Make the frame transparent: a clip shows behind it.
    pub const EMPTY: u32 = 9;

    /// The words of a `CLEAR` command, the op word included.
    pub const CLEAR_WORDS: u32 = 4;
    /// The words of a `FILL` command, the op word included.
    pub const FILL_WORDS: u32 = 13;
    /// The words of a `STROKE` command, the op word included.
    pub const STROKE_WORDS: u32 = 15;
    /// The words of a `PICTURE` command, the op word included.
    pub const PICTURE_WORDS: u32 = 9;
    /// The words of an `AREA` command, the op word included.
    pub const AREA_WORDS: u32 = 11;
    /// The words of a `FOCUS` command, the op word included.
    pub const FOCUS_WORDS: u32 = 2;
    /// The words of a `LIGHT` command, the op word included.
    pub const LIGHT_WORDS: u32 = 5;
    /// The words of a `CLIP` command, the op word included.
    pub const CLIP_WORDS: u32 = 9;
    /// The words of an `UNCLIP` command: the op word.
    pub const UNCLIP_WORDS: u32 = 1;
    /// The words of an `EMPTY` command: the op word.
    pub const EMPTY_WORDS: u32 = 1;

    /// The words of a command `op` that is not the first of a frame, and the place of its transform in
    /// them; none for `CLEAR`, for `EMPTY` and for a word that is no op.
    pub fn layout(op: u32) -> Option<(usize, Option<usize>)> {
        let (words, transform) = match op {
            FILL => (FILL_WORDS, Some(3)),
            STROKE => (STROKE_WORDS, Some(3)),
            PICTURE => (PICTURE_WORDS, Some(2)),
            CLIP => (CLIP_WORDS, Some(3)),
            UNCLIP => (UNCLIP_WORDS, None),
            AREA => (AREA_WORDS, Some(3)),
            FOCUS => (FOCUS_WORDS, None),
            LIGHT => (LIGHT_WORDS, None),
            _ => return None,
        };
        Some((words as usize, transform))
    }
}

/// How far the light of strength 1 takes the picture outside its area to the colour of the background.
const LIGHT_MOST: f64 = 0.6;
/// The size of the blur of a focus of strength 1, in the pixels of the frame.
const BLUR_MOST: f64 = 4.8;

/// The most words of one layer's commands: a fill and a stroke.
const LAYER_WORDS: usize = op::FILL_WORDS as usize + op::STROKE_WORDS as usize;
/// The words of the commands of a frame that are of no layer: the last fill is the fade at the end.
const FRAME_WORDS: usize =
    (op::CLEAR_WORDS + op::FOCUS_WORDS + op::LIGHT_WORDS + op::FILL_WORDS) as usize;
/// The words of the outline of a sheet ([`append_sheet`]): the number of paths, then the points and
/// the closed flag of its one path, then 13 points.
const SHEET_WORDS: usize = 3 + 2 * 13;

/// The sampler of one scene ([the module](self)). It owns the scene buffer.
pub struct Sampler {
    bytes: Vec<u8>,
    commands: Vec<u32>,
    geometry: Vec<u32>,
    /// The value of each clock, and the frame (`stamp`) that computed it.
    clocks: Vec<(u32, f64)>,
    stamp: u32,
    /// The layers of the nodes of the index of a frame, in the order that they draw.
    layers: Vec<u32>,
    /// The loop layers of a frame, each with where it is.
    loops: Vec<(u32, Option<Round>)>,
}

/// Where a loop is at the time of one frame: the map of its round to the pixels of the frame, its
/// opacity, and the part of the round that is done.
#[derive(Clone, Copy, Debug)]
struct Round {
    place: Affine,
    opacity: f64,
    done: f64,
}

/// What screen space is over in a frame.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Behind {
    /// The world of the chapter.
    World,
    /// The picture of a clip (`embed`), which the painter puts there: the frame starts with
    /// [`op::EMPTY`], and has only screen space.
    Clip,
}

/// The command buffer of one frame.
#[derive(Clone, Copy, Debug)]
pub struct Frame<'a> {
    /// The commands.
    pub commands: &'a [u32],
    /// The outlines between keys, which the commands with path id 0 point into.
    pub geometry: &'a [u32],
}

/// A frame copied out of a sampler, to compose into another sampler's frame
/// ([`Sampler::frame_with_text`]): its commands and geometry, and, of a text scene, the
/// words and the word where each outline starts, so its outlines can be copied into the
/// other frame's geometry.
#[derive(Clone, Debug, Default)]
pub struct OwnedFrame {
    /// The commands of the frame, with their clear first.
    pub commands: Vec<u32>,
    /// The outlines between keys of the frame.
    pub geometry: Vec<u32>,
    /// The words of its scene (a text scene only; empty for a picture frame).
    pub words: Vec<u32>,
    /// The word where each outline of its scene starts (a text scene only).
    pub outlines: Vec<u32>,
}

/// How far past rest the ambient motion of a slide's text goes, in times the ambient motion of its picture
/// (#1262, #1312): the same existing ambient motion, at a nearer depth, so the text
/// and the picture move at different speeds (parallax). Three times past rest (#1312, was
/// 1.5: too small to see), so a point of the text travels three times as far as the same
/// point of the scene at the picture's depth, and about five times as far as the picture
/// scaled into the top part of the slide. The ambient motion of a chapter never goes past its most
/// (`aula_stage::ambient_motion`: a zoom of 2 %, a drift of 0.11 units), so the text grows by at
/// most 6 % and shifts by at most 0.33 units: the tallest text of the band's inner box
/// (2.2 units) stays inside the band (2.67 units) at the most, and legible throughout. The
/// widest text of that box (10.8 units, #1349) likewise keeps at least 1 unit at each side of
/// the frame (14.22 units) even at that most: 10.8 × 1.06 = 11.4.
pub const TEXT_DEPTH: f64 = 3.0;

/// The share of the frame's height that a paragraph slide's text band takes (#1311): the
/// bottom third (240 of 720 pixels). The picture takes the top two thirds, scaled to fit.
/// `slideTextScene` (`aula-site`) sizes its text to the band's inner box by this share:
/// at most 10.8 by 2.2 scene units (a frame is 14.22 by 8), centred in its own scene, and this
/// sampler moves that centred text into the band.
pub const SLIDE_BAND_SHARE: f64 = 1.0 / 3.0;

/// The margin, as a share of the frame's height, kept inside the top part around a slide's
/// picture (#1311): 12 of 480 pixels. The pulse of the ambient motion of a chapter (a scale of 1.02 at most) moves
/// a scaled picture at most about 5 of those pixels past its fit, so the picture never reaches
/// the band, even at the frame's edge and even mid-pulse; its content keeps the safe area's
/// larger margin on top of this.
const SLIDE_PICTURE_MARGIN_SHARE: f64 = 0.025;

/// `ambient_motion` taken `depth` times as far from rest (the identity): a scale of `s`
/// becomes `1 + depth (s − 1)`, and a translation is taken `depth` times.
fn depth_of(ambient_motion: Affine, depth: f64) -> Affine {
    [
        1.0 + depth * (ambient_motion[0] - 1.0),
        depth * ambient_motion[1],
        depth * ambient_motion[2],
        1.0 + depth * (ambient_motion[3] - 1.0),
        depth * ambient_motion[4],
        depth * ambient_motion[5],
    ]
}

/// The number of words of the outline that starts at word `at` of `words`.
fn outline_len(words: &[u32], at: u32) -> u32 {
    let paths = words[at as usize];
    let mut k = at + 1;
    for _ in 0..paths {
        let points = words[k as usize];
        k += 2 + 2 * points;
    }
    k - at
}

/// The words of the geometry that segment `seg` can need on one frame.
fn geometry_words(scene: &SceneView, seg: &SegmentRef) -> u32 {
    match seg.kind {
        // A part of an outline has at most its paths and points.
        kind::MORPH | kind::PARTIAL | kind::BORDER_FILL => {
            scene.outline_words(scene.outline(scene.word(seg.data)))
        }
        // Between two keys with one outline, the shape is that outline, moved.
        kind::KEYS => {
            let of = |k: u32| scene.word(scene.key(seg.data, k).outline);
            let keys = 0..scene.word(seg.data);
            match keys.clone().all(|k| of(k) == of(0)) {
                true => 0,
                false => keys.map(|k| scene.outline_words(scene.outline(of(k)))).max().unwrap_or(0),
            }
        }
        _ => 0,
    }
}

/// Appends the commands of `text` (after its clear) to `commands`, under the transform `m`. An
/// outline of the scene of `text` (a path id that is not 0) is copied into `geometry` and drawn
/// with id 0: a painter resolves an id in one scene only, and the geometry of a frame is its own.
/// Only the fills and the strokes of `text` draw: a text scene has no picture and no zoomed display.
fn copy_frame(text: &OwnedFrame, m: Affine, commands: &mut Vec<u32>, geometry: &mut Vec<u32>) {
    if text.commands.len() <= 4 || text.words.is_empty() {
        return;
    }
    let geo_base = geometry.len() as u32;
    geometry.extend_from_slice(&text.geometry);
    let mut i = 4;
    while i < text.commands.len() {
        let op = text.commands[i];
        let Some((size, _)) = op::layout(op) else { return };
        if i + size > text.commands.len() {
            return;
        }
        if matches!(op, op::FILL | op::STROKE) && f32::from_bits(text.commands[i + 12]) > 0.0 {
            let (id, at) = (text.commands[i + 1], text.commands[i + 2]);
            let (id, at) = if id == 0 {
                (0, at + geo_base)
            } else {
                // The outline of the text scene at word `text_at` of its words.
                let text_at = text.outlines[(id - 1) as usize];
                let len = outline_len(&text.words, text_at) as usize;
                let at = geometry.len() as u32;
                geometry.extend_from_slice(&text.words[text_at as usize..text_at as usize + len]);
                (0, at)
            };
            let t: Affine =
                std::array::from_fn(|k| f64::from(f32::from_bits(text.commands[i + 3 + k])));
            commands.extend([op, id, at]);
            push_transform(commands, compose(m, t));
            commands.extend_from_slice(&text.commands[i + 9..i + size]);
        }
        i += size;
    }
}

/// The frame `frame` of a text scene ([`Sampler::owned_text_frame`]) as draw commands to paint
/// over another frame: its commands with no clear, each outline in its own geometry (path id 0).
pub fn overlay(frame: &OwnedFrame) -> (Vec<u32>, Vec<u32>) {
    let (mut commands, mut geometry) = (Vec::new(), Vec::new());
    copy_frame(frame, IDENTITY, &mut commands, &mut geometry);
    (commands, geometry)
}

impl Sampler {
    /// The sampler of the scene buffer `bytes`, or why it is not a scene of this build. It sizes
    /// its buffers for the frame with the most commands and outlines between keys.
    pub fn new(bytes: Vec<u8>) -> Result<Sampler, String> {
        let scene = SceneView::new(&bytes)?;
        // The words that each layer can need on one frame, added over the layers that show
        // together (a sweep over their starts and stops).
        let mut events: Vec<(f64, i64)> = Vec::with_capacity(2 * scene.layers());
        let mut geometry: Vec<(f64, i64)> = Vec::with_capacity(2 * scene.layers());
        for i in 0..scene.layers() {
            let layer = scene.layer(i);
            events.push((layer.start, 1));
            events.push((layer.stop, -1));
            let most = (layer.first..layer.first + layer.segments)
                .map(|k| {
                    let seg = scene.segment(k);
                    // A stretched loop makes the outline of a stroke again.
                    let again = match layer.parent {
                        NO_LOOP => 0,
                        _ if seg.kind == kind::KEYS => 0,
                        _ => scene.outline_words(scene.outline(scene.word(seg.data))),
                    };
                    geometry_words(&scene, &seg) + again
                })
                .max()
                .unwrap_or(0);
            if most > 0 {
                geometry.push((layer.start, i64::from(most)));
                geometry.push((layer.stop, -i64::from(most)));
            }
        }
        let peak = |events: &mut Vec<(f64, i64)>| {
            // A layer stops before the next one starts at the same time.
            events.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
            let (mut now, mut most) = (0i64, 0i64);
            for e in events.iter() {
                now += e.1;
                most = most.max(now);
            }
            most as usize
        };
        // A zoomed display draws the layers a second time.
        let times = if scene.zoomed_displays() { 2 } else { 1 };
        let clip = (op::CLIP_WORDS + op::UNCLIP_WORDS) as usize * (times - 1);
        let commands_most = FRAME_WORDS + clip + times * LAYER_WORDS * peak(&mut events);
        let geometry_most = SHEET_WORDS + times * peak(&mut geometry);
        let clocks = vec![(0, 0.0); scene.clocks()];
        let layers = Vec::with_capacity(scene.layers());
        let count = (0..scene.layers()).filter(|&i| scene.layer(i).flags & LOOP != 0).count();
        Ok(Sampler {
            bytes,
            commands: Vec::with_capacity(commands_most),
            geometry: Vec::with_capacity(geometry_most),
            clocks,
            stamp: 0,
            layers,
            loops: Vec::with_capacity(count),
        })
    }

    /// The scene, read in place.
    pub fn scene(&self) -> SceneView<'_> {
        SceneView::new(&self.bytes).expect("checked in `new`")
    }

    /// The commands of the picture at `seconds`, with the ambient motion at its second `ambient_seconds` (issue
    /// #1247). The export and the player at 1× give `seconds`; the player at speed `s`
    /// gives `seconds / s`, so the ambient motion moves at its 1× pace in real time. A time before the scene
    /// is its start, and a time after it is its end. `behind` is what screen space is over.
    pub fn frame(&mut self, seconds: f64, ambient_seconds: f64, behind: Behind) -> Frame<'_> {
        self.sample(seconds, ambient_seconds, behind)
    }

    /// The commands of frame `frame` of the export, at [`FPS`] and at 1×. `behind` is what screen space is over.
    pub fn nth_frame(&mut self, frame: u32, behind: Behind) -> Frame<'_> {
        let seconds = f64::from(frame) / FPS;
        self.sample(seconds, seconds, behind)
    }

    /// An owned copy of the frame at `seconds` of a text scene, with the words of its scene: the frame a
    /// slide paints over its picture ([`Sampler::frame_with_text`]). The ambient motion is the
    /// identity (the picture's sampler gives the ambient motion, at a depth).
    pub fn owned_text_frame(&mut self, seconds: f64) -> OwnedFrame {
        let frame = self.sample(seconds, 0.0, Behind::World);
        let (commands, geometry) = (frame.commands.to_vec(), frame.geometry.to_vec());
        let scene = SceneView::new(&self.bytes).expect("checked in `new`");
        let words = (0..scene.words() as u32).map(|i| scene.word(i)).collect();
        let outlines = (0..scene.outlines()).map(|i| scene.outline(i)).collect();
        OwnedFrame { commands, geometry, words, outlines }
    }

    /// The commands of the picture at `seconds` of this scene, split in two for a paragraph slide
    /// (#1311): this frame's picture scaled to fit the top part of the frame, a solid band
    /// (the frame's background colour) across the bottom part, and the frame `text` of a text
    /// scene in the band, with no shadow. The text scene puts its text centred in its frame,
    /// sized to the band's inner box; the translation below moves that centre to the band's
    /// centre. The text then takes the ambient motion at `ambient_seconds`, at [`TEXT_DEPTH`]: the same existing
    /// ambient motion path as the picture, taken farther from rest, so the text and the picture move
    /// at different speeds (parallax). The objects in screen space, such as the
    /// notice, are scaled with the picture. An empty
    /// `text` gives this frame alone, unscaled and without a band.
    pub fn frame_with_text(
        &mut self,
        seconds: f64,
        ambient_seconds: f64,
        text: &OwnedFrame,
    ) -> Frame<'_> {
        let (ambient_motion, size) = {
            let scene = SceneView::new(&self.bytes).expect("checked in `new`");
            (
                ambient_motion_at(&scene, moment(&scene, ambient_seconds)),
                (f64::from(scene.width()), f64::from(scene.height())),
            )
        };
        self.sample(seconds, ambient_seconds, Behind::World);
        if !(text.commands.len() <= 4 || text.words.is_empty()) {
            let (w, h) = size;
            let close = {
                let scene = SceneView::new(&self.bytes).expect("checked in `new`");
                let mut clocks = Clocks { values: &mut self.clocks, stamp: self.stamp };
                camera_frame_at(&scene, moment(&scene, seconds), &mut clocks).is_some()
            };
            let picture = self.fit_picture_to_top(w, h);
            if close {
                self.append_edges(picture, w, h);
            }
            self.append_band(w, h);
            let band_centre = h - h * SLIDE_BAND_SHARE / 2.0;
            let into_band: Affine = [1.0, 0.0, 0.0, 1.0, 0.0, band_centre - h / 2.0];
            self.append_text(text, compose(into_band, depth_of(ambient_motion, TEXT_DEPTH)));
        }
        Frame { commands: &self.commands, geometry: &self.geometry }
    }

    /// Premultiplies every command of this frame (after its clear) by `fit`: the whole frame
    /// scaled to fit the top part of the frame, centred in it with [`SLIDE_PICTURE_MARGIN_SHARE`]
    /// to spare around, so the picture keeps its aspect and letterboxes inside the top part. Gives the
    /// box of the picture: its left, its top, its right and its bottom.
    fn fit_picture_to_top(&mut self, w: f64, h: f64) -> [f64; 4] {
        let margin = h * SLIDE_PICTURE_MARGIN_SHARE;
        let top = h * (1.0 - SLIDE_BAND_SHARE);
        let (aw, ah) = (w - 2.0 * margin, top - 2.0 * margin);
        let s = (aw / w).min(ah / h);
        let fit: Affine =
            [s, 0.0, 0.0, s, margin + (aw - w * s) / 2.0, margin + (ah - h * s) / 2.0];
        let shown = [fit[4], fit[5], fit[4] + s * w, fit[5] + s * h];
        let mut i = 4;
        while i < self.commands.len() {
            let Some((size, transform)) = op::layout(self.commands[i]) else { return shown };
            if i + size > self.commands.len() {
                return shown;
            }
            if let Some(at) = transform.map(|at| i + at) {
                let t: Affine =
                    std::array::from_fn(|k| f64::from(f32::from_bits(self.commands[at + k])));
                push_transform_at(&mut self.commands, at, compose(fit, t));
            }
            // The soft edge and the blur are smaller with the picture.
            let length = match self.commands[i] {
                op::AREA => Some(i + 9),
                op::FOCUS => Some(i + 1),
                _ => None,
            };
            if let Some(at) = length {
                let pixels = f64::from(f32::from_bits(self.commands[at]));
                self.commands[at] = ((s * pixels) as f32).to_bits();
            }
            i += size;
        }
        shown
    }

    /// Covers what is around the `picture` of a slide in the top part: a camera that is close to a part
    /// leaves the other parts of the scene outside its frame.
    fn append_edges(&mut self, [left, above, right, below]: [f64; 4], w: f64, h: f64) {
        self.append_sheet([0.0, 0.0], [w, above]);
        self.append_sheet([0.0, above], [left, below]);
        self.append_sheet([right, above], [w, below]);
        self.append_sheet([0.0, below], [w, h]);
    }

    /// Appends the band across the bottom part. It draws after the picture and before the text, so no
    /// picture command can show under the text.
    fn append_band(&mut self, w: f64, h: f64) {
        self.append_sheet([0.0, h * (1.0 - SLIDE_BAND_SHARE)], [w, h]);
    }

    /// [`append_sheet`] at full opacity.
    fn append_sheet(&mut self, from: [f64; 2], to: [f64; 2]) {
        append_sheet(&mut self.commands, &mut self.geometry, from, to, 1.0);
    }

    /// Appends the commands of `text` (after its clear) to this frame's commands, under the
    /// transform `m` ([`copy_frame`]).
    fn append_text(&mut self, text: &OwnedFrame, m: Affine) {
        copy_frame(text, m, &mut self.commands, &mut self.geometry);
    }

    /// The commands of the picture at `seconds`.
    fn sample(&mut self, seconds: f64, ambient_seconds: f64, behind: Behind) -> Frame<'_> {
        let scene = SceneView::new(&self.bytes).expect("checked in `new`");
        let t = moment(&scene, seconds);
        self.stamp = self.stamp.wrapping_add(1);
        if self.stamp == 0 {
            self.clocks.fill((0, 0.0));
            self.stamp = 1;
        }
        let mut out = Out {
            commands: &mut self.commands,
            geometry: &mut self.geometry,
            clocks: Clocks { values: &mut self.clocks, stamp: self.stamp },
            loops: &mut self.loops,
        };
        out.commands.clear();
        out.loops.clear();
        out.geometry.clear();
        let now = t + NEAR;
        // A layer is in one node of the path of the second of `now`: the lists of the nodes have no
        // layer in common, and together they are in the drawing order once sorted.
        self.layers.clear();
        for range in scene.nodes(now) {
            self.layers.extend(range.map(|i| scene.indexed(i) as u32));
        }
        self.layers.sort_unstable();
        self.layers.retain(|&id| {
            let layer = scene.layer(id as usize);
            now >= layer.start && now < layer.stop && layer.flags & LOOP == 0
        });
        let shown = Shown { scene, t, ids: &self.layers };
        let screen = match behind {
            Behind::Clip => Screen::over_clip(out, shown),
            Behind::World => {
                // The ambient motion is on the screen, after the camera frame: it moves the screen by
                // the same pixels at each size of the frame.
                let ambient = ambient_motion_at(&scene, moment(&scene, ambient_seconds));
                let frame = camera_frame_at(&scene, t, &mut out.clocks);
                let view = frame.map_or(ambient, |frame| compose(ambient, frame));
                let mut world = World::new(out, shown, view);
                world.objects();
                world.effect(CameraEffect::Focus);
                world.effect(CameraEffect::Light);
                world.zoomed_display();
                world.end_fade();
                world.screen()
            }
        };
        screen.objects();
        Frame { commands: &self.commands, geometry: &self.geometry }
    }

    /// The commands of the last frame of [`Sampler::frame`].
    pub fn last(&self) -> Frame<'_> {
        Frame { commands: &self.commands, geometry: &self.geometry }
    }
}

/// Appends one fill of the rectangle from its top left corner to its bottom right one, in the
/// geometry of the frame, in the background colour of its clear.
pub(crate) fn append_sheet(
    commands: &mut Vec<u32>,
    geometry: &mut Vec<u32>,
    [left, top]: [f64; 2],
    [right, bottom]: [f64; 2],
    opacity: f64,
) {
    let at = geometry.len() as u32;
    // One closed path of 13 points: four straight edges, by thirds.
    let corners = [[left, top], [right, top], [right, bottom], [left, bottom]];
    geometry.extend([1, 13, 1]);
    geometry.extend([(corners[0][0] as f32).to_bits(), (corners[0][1] as f32).to_bits()]);
    for edge in 0..4 {
        let (a, b) = (corners[edge], corners[(edge + 1) % 4]);
        for part in 1..=3 {
            let t = f64::from(part) / 3.0;
            geometry.extend([
                ((a[0] + t * (b[0] - a[0])) as f32).to_bits(),
                ((a[1] + t * (b[1] - a[1])) as f32).to_bits(),
            ]);
        }
    }
    let background: [u32; 3] = [commands[1], commands[2], commands[3]];
    commands.extend([op::FILL, 0, at]);
    push_transform(commands, IDENTITY);
    commands.extend(background);
    commands.push((opacity as f32).to_bits());
}

/// How much of world space the fade at the end of the scene hides at time `t`: 0 before it, 1 on
/// the last frame. As in an animation, its first frame shows its first step.
pub(crate) fn end_fade_at(scene: &SceneView, t: f64) -> f64 {
    let fade = scene.end_fade();
    let start = scene.seconds() - fade;
    if fade == 0.0 || t + NEAR < start {
        return 0.0;
    }
    smooth(((t - start + 1.0 / FPS) / fade).min(1.0))
}

/// The float error of a time, in seconds: a caller computes the time of a start or of a stop in
/// another way than the engine did, and gets the picture of that time.
const NEAR: f64 = 1e-8;

/// The time `seconds` of the scene: from its start to just before its end.
fn moment(scene: &SceneView, seconds: f64) -> f64 {
    seconds.clamp(0.0, scene.seconds() - 2.0 * NEAR)
}

/// The buffers that one frame writes, and its clocks.
pub(crate) struct Out<'a> {
    pub(crate) commands: &'a mut Vec<u32>,
    pub(crate) geometry: &'a mut Vec<u32>,
    clocks: Clocks<'a>,
    /// The loop layers that the frame computed.
    loops: &'a mut Vec<(u32, Option<Round>)>,
}

/// The values of the clocks at the time of one frame.
pub(crate) struct Clocks<'a> {
    values: &'a mut [(u32, f64)],
    stamp: u32,
}

impl Clocks<'_> {
    /// The value of clock `id` at time `t`.
    fn at(&mut self, scene: &SceneView, id: u32, t: f64) -> f64 {
        let Some(&(stamp, value)) = self.values.get(id as usize) else { return 1.0 };
        if stamp == self.stamp {
            return value;
        }
        let c = scene.clock(id);
        let parent = if c.parent == TIME { t } else { self.at(scene, c.parent, t) };
        let x = c.a * parent - c.b;
        let value = if c.rate == RATE_LOOP { part_of_round(x) } else { rate(scene, c.rate, x) };
        self.values[id as usize] = (self.stamp, value);
        value
    }
}

/// The part of the round that is done after `rounds` rounds. The end of a round is the start of the
/// next one, also with the float error of the time.
fn part_of_round(rounds: f64) -> f64 {
    let whole = rounds.round();
    if (rounds - whole).abs() < NEAR { 0.0 } else { rounds.rem_euclid(1.0) }
}

/// Rate `id` of the scene at `x` (clamped to 0 to 1).
fn rate(scene: &SceneView, id: u32, x: f64) -> f64 {
    let x = x.clamp(0.0, 1.0);
    if id & RATE_TABLE != 0 {
        let at = scene.rate_table(id & !RATE_TABLE);
        return table_at(|k| scene.float(at + k as u32), x);
    }
    Named::of(id).map_or(x, |n| n.function()(x))
}

/// The segment at time `t` of the `count` segments from `first`: the last one whose `from` is before
/// `t`, or the first.
fn segment_at(scene: &SceneView, (first, count): (u32, u32), t: f64) -> SegmentRef {
    let (mut lo, mut hi) = (0, count);
    while lo < hi {
        let mid = (lo + hi) / 2;
        if scene.segment(first + mid).from < t {
            lo = mid + 1;
        } else {
            hi = mid;
        }
    }
    scene.segment(first + lo.saturating_sub(1))
}

/// The transform of the ambient motion at time `t`; the identity with no ambient motion.
fn ambient_motion_at(scene: &SceneView, t: f64) -> Affine {
    let n = scene.ambient_motion_keys();
    if n == 0 {
        return IDENTITY;
    }
    let (w, h) = (f64::from(scene.width()), f64::from(scene.height()));
    let mut key = scene.ambient_motion_key(0);
    let (mut position, mut scale) = ([key[1], key[2]], key[3]);
    if t > key[0] {
        for i in 1..n {
            let next = scene.ambient_motion_key(i);
            if t <= next[0] {
                let e = aula_stage::ambient_motion::ease(
                    [key[4], key[5], key[6], key[7]],
                    (t - key[0]) / (next[0] - key[0]),
                );
                position = [key[1] + e * (next[1] - key[1]), key[2] + e * (next[2] - key[2])];
                scale = key[3] + e * (next[3] - key[3]);
                break;
            }
            key = next;
            (position, scale) = ([key[1], key[2]], key[3]);
        }
    }
    // translate(position) · scale(scale) · translate(-centre)
    let (cx, cy) = (w / 2.0, h / 2.0);
    [scale, 0.0, 0.0, scale, position[0] - scale * cx, position[1] - scale * cy]
}

/// The transform from the scene to the screen by the camera frame at time `t`: the part of the scene
/// that the frame is on fills the screen. None when the camera shows the full picture.
fn camera_frame_at(scene: &SceneView, t: f64, clocks: &mut Clocks) -> Option<Affine> {
    let segments = scene.camera_frame();
    if segments.1 == 0 {
        return None;
    }
    let [x, y, width, _] = view_at(scene, segments, t, clocks);
    let (w, h) = (f64::from(scene.width()), f64::from(scene.height()));
    let k = w / width;
    let to_screen = [k, 0.0, 0.0, k, w / 2.0 - k * x, h / 2.0 - k * y];
    (to_screen != IDENTITY).then_some(to_screen)
}

/// The view of `segments` (those of the camera frame or of the small frame of the zoomed camera) at time `t`:
/// its centre, its width and its height. With no segment, it is the full picture.
fn view_at(scene: &SceneView, segments: (u32, u32), t: f64, clocks: &mut Clocks) -> [f64; 4] {
    if segments.1 == 0 {
        let View { centre: [x, y], width, height } = View::FULL;
        return [x, y, width, height].map(f64::from);
    }
    let seg = segment_at(scene, segments, t - NEAR);
    let view = |at: u32| [0, 1, 2, 3].map(|k| f64::from(scene.float(at + k)));
    let between = |a: u32, b: u32, u: f64| {
        let (a, b) = (view(a), view(b));
        std::array::from_fn(|k| lerp(a[k], b[k], u))
    };
    match seg.kind {
        kind::VIEW_MOVE => between(seg.data, seg.data + 4, progress(scene, &seg, t, clocks)),
        kind::VIEW_KEYS => {
            let u = progress(scene, &seg, t, clocks);
            let (a, b, w) = keys_at(scene.word(seg.data), u, |k| scene.view_key(seg.data, k).0);
            between(scene.view_key(seg.data, a).1, scene.view_key(seg.data, b).1, w)
        }
        _ => view(seg.data),
    }
}

/// The zoomed display at one time.
pub(crate) struct ZoomedNow {
    /// The path of the display, and the transform that places it, as in [`Drawn`].
    pub(crate) path: [u32; 2],
    pub(crate) outline: Affine,
    /// The transform from the box of the small frame to the corners of the display.
    pub(crate) place: Affine,
    /// The opacity of the fill of the display.
    pub(crate) opacity: f64,
}

/// The zoomed display `layer` at time `t`; none when it does not show, or when a path that an
/// animation draws has not its three corners yet.
pub(crate) fn zoomed_at(
    scene: &SceneView,
    layer: &LayerRef,
    t: f64,
    out: &mut Out,
) -> Option<ZoomedNow> {
    let (drawn, _) = drawn_in_loop(scene, layer, t, out)?;
    let opacity = drawn.paint[3].min(1.0);
    let [id, at] = drawn.path;
    let points = if id == 0 { out.geometry[at as usize + 1] } else { scene.word(at + 1) };
    if opacity < SHOWN || points < 7 {
        return None;
    }
    let [x, y, width, height] = view_at(scene, scene.zoomed_frame(), t, &mut out.clocks);
    let place = onto(corners(scene, &drawn, out), [width, height]);
    let place = compose(place, moved([width / 2.0 - x, height / 2.0 - y]));
    Some(ZoomedNow { path: drawn.path, outline: drawn.place, place, opacity })
}

/// The transform of a box of the size `size`, from (0, 0), onto the parallelogram with these corners: the
/// top right one, the top left one and the bottom left one.
fn onto([top_right, top_left, bottom_left]: [[f64; 2]; 3], [w, h]: [f64; 2]) -> Affine {
    let across = [(top_right[0] - top_left[0]) / w, (top_right[1] - top_left[1]) / w];
    let down = [(bottom_left[0] - top_left[0]) / h, (bottom_left[1] - top_left[1]) / h];
    [across[0], across[1], down[0], down[1], top_left[0], top_left[1]]
}

/// The keys around the progress `u` of `count` keys, whose progress `at` gives, and the share of the
/// way from the first one to the second one.
fn keys_at(count: u32, u: f64, at: impl Fn(u32) -> f64) -> (u32, u32, f64) {
    let last = count - 1;
    // The last key at or before `u`, or the first one.
    let (mut lo, mut hi) = (0, last + 1);
    while hi - lo > 1 {
        let mid = (lo + hi) / 2;
        if at(mid) <= u { lo = mid } else { hi = mid }
    }
    let next = (lo + 1).min(last);
    let length = at(next) - at(lo);
    (lo, next, if length > 0.0 { ((u - at(lo)) / length).max(0.0) } else { 0.0 })
}

pub(crate) fn push_transform(commands: &mut Vec<u32>, m: Affine) {
    commands.extend(m.map(|x| (x as f32).to_bits()));
}

/// Rewrites the transform at word `at` of `commands` to `m`.
fn push_transform_at(commands: &mut [u32], at: usize, m: Affine) {
    for (k, x) in m.iter().enumerate() {
        commands[at + k] = (*x as f32).to_bits();
    }
}

/// Where loop layer `id` is at time `t`; none when it does not show, or when a loop that it is in
/// does not.
fn round_at(scene: &SceneView, id: u32, t: f64, out: &mut Out) -> Option<Round> {
    if let Some((_, round)) = out.loops.iter().rev().find(|(loop_, _)| *loop_ == id) {
        return *round;
    }
    let layer = scene.layer(id as usize);
    let round = (|| {
        let (drawn, outer) = drawn_in_loop(scene, &layer, t, out)?;
        let opacity = drawn.paint[3];
        if opacity < SHOWN {
            return None;
        }
        let [x, o, y] = corners(scene, &drawn, out);
        // In the round, the three points are the pixels of (1, 0), (0, 0) and (0, 1), and y is down.
        let across = [(x[0] - o[0]) / SCALE, (x[1] - o[1]) / SCALE];
        let down = [(o[0] - y[0]) / SCALE, (o[1] - y[1]) / SCALE];
        let origin = pixel([0.0, 0.0]);
        let place = [
            across[0],
            across[1],
            down[0],
            down[1],
            o[0] - across[0] * origin[0] - down[0] * origin[1],
            o[1] - across[1] * origin[0] - down[1] * origin[1],
        ];
        let (place, opacity) = match outer {
            Some(outer) => (compose(outer.place, place), outer.opacity * opacity.min(1.0)),
            None => (place, opacity.min(1.0)),
        };
        Some(Round { place, opacity, done: out.clocks.at(scene, layer.extra, t) })
    })();
    out.loops.push((id, round));
    round
}

/// What `layer` draws at time `t`, in its loop, and where the loop is.
fn drawn_in_loop(
    scene: &SceneView,
    layer: &LayerRef,
    t: f64,
    out: &mut Out,
) -> Option<(Drawn, Option<Round>)> {
    let round = match layer.parent {
        NO_LOOP => None,
        id => Some(round_at(scene, id, t, out)?),
    };
    let seg = segment_at(scene, (layer.first, layer.segments), round.map_or(t - NEAR, |r| r.done));
    Some((drawn(scene, &seg, t, out)?, round))
}

/// The first three vertices of the first path of `drawn`, in pixels.
fn corners(scene: &SceneView, drawn: &Drawn, out: &Out) -> [[f64; 2]; 3] {
    let ([id, at], m) = (drawn.path, drawn.place);
    // The words of the outline: the number of paths, then the points and the closed flag of the
    // first path, then its points. The vertices are three points apart.
    let corner = |k: u32| {
        let word = |i: u32| {
            let w = at + 3 + 6 * k + i;
            let bits = if id == 0 { out.geometry[w as usize] } else { scene.word(w) };
            f64::from(f32::from_bits(bits))
        };
        apply(&m, [word(0), word(1)])
    };
    [corner(0), corner(1), corner(2)]
}

/// The transform (its pixels to the pixels of the frame, with no ambient motion) and the opacity of
/// picture layer `layer` at time `t`; none when it does not show. The picture is on the corners of
/// its rectangle at `t`: the first three vertices of the first path of the outline are its top
/// right, its top left and its bottom left corner.
fn picture_at(scene: &SceneView, layer: &LayerRef, t: f64, out: &mut Out) -> Option<(Affine, f64)> {
    let (drawn, round) = drawn_in_loop(scene, layer, t, out)?;
    let opacity = drawn.paint[3].min(1.0) * round.map_or(1.0, |r| r.opacity);
    if opacity < SHOWN {
        return None;
    }
    let size = scene.picture(layer.extra as usize);
    let m = onto(corners(scene, &drawn, out), [f64::from(size.width), f64::from(size.height)]);
    Some((round.map_or(m, |r| compose(r.place, m)), opacity))
}

/// The commands of `layer` at time `t`, in the view `view` and with its opacity `by` times.
pub(crate) fn commands_of(
    scene: &SceneView,
    layer: &LayerRef,
    t: f64,
    (view, by): (Affine, f64),
    out: &mut Out,
) {
    if layer.flags & PICTURE != 0 {
        picture(scene, layer, t, (view, by), out);
    } else {
        shape(scene, layer, t, (view, by), out);
    }
}

/// The commands of the effect `kind` of the camera: its `areas` that show, each in its view, then the
/// effect. While one area goes out and another one comes in, each has the share of its strength, and
/// the effect has the sum of their strengths.
pub(crate) fn effect(
    scene: &SceneView,
    kind: CameraEffect,
    areas: impl Iterator<Item = (LayerRef, Affine)>,
    t: f64,
    out: &mut Out,
) {
    let bits = |x: f64| (x as f32).to_bits();
    let first = out.commands.len();
    let mut sum = 0.0;
    for (layer, view) in areas {
        let Some((Drawn { path, place, paint }, _)) = drawn_in_loop(scene, &layer, t, out) else {
            continue;
        };
        if paint[3] < SHOWN {
            continue;
        }
        let m = compose(view, place);
        let scale = (m[0] * m[3] - m[1] * m[2]).abs().sqrt();
        sum += paint[3];
        out.commands.extend([op::AREA, path[0], path[1]]);
        push_transform(out.commands, m);
        out.commands.extend([bits(paint[8] * scale), bits(paint[3])]);
    }
    if out.commands.len() == first {
        return;
    }
    for area in out.commands[first..].as_chunks_mut::<{ op::AREA_WORDS as usize }>().0 {
        area[10] = bits(f64::from(f32::from_bits(area[10])) / sum);
    }
    let strength = sum.min(1.0);
    match kind {
        CameraEffect::Focus => out.commands.extend([op::FOCUS, bits(strength * BLUR_MOST)]),
        CameraEffect::Light => {
            out.commands.push(op::LIGHT);
            out.commands.extend(scene.background().map(f32::to_bits));
            out.commands.push(bits(strength * LIGHT_MOST));
        }
    }
}

fn picture(scene: &SceneView, layer: &LayerRef, t: f64, (view, by): (Affine, f64), out: &mut Out) {
    let Some((m, opacity)) = picture_at(scene, layer, t, out) else { return };
    out.commands.push(op::PICTURE);
    out.commands.push(layer.extra);
    push_transform(out.commands, compose(view, m));
    out.commands.push(((opacity * by) as f32).to_bits());
}

/// The largest scale of each picture of `scene` on the frames where it shows: for picture `i`,
/// the most length of the first column (`a`, `b`) and of the second column (`c`, `d`) of the
/// transforms of its [`op::PICTURE`] commands, over every frame, with the ambient motion, in the
/// zoomed display too. So picture `i` is never shown larger than `width × reach[i][0]` by `height × reach[i][1]` pixels of the
/// frame. A picture that never shows has `[0, 0]`. It reads the picture layers only, at each
/// 1/60 second. Between two of these moments a picture can be larger by a part of one step: a texture
/// needs no more. The scene has the result ([`PictureRef::reach`](crate::binary::PictureRef::reach)).
pub(crate) fn picture_reach(scene: &SceneView) -> Vec<[f64; 2]> {
    let mut reach = vec![[0.0f64; 2]; scene.pictures()];
    let mut clocks = vec![(0, 0.0); scene.clocks()];
    let (mut commands, mut geometry, mut loops) = (Vec::new(), Vec::new(), Vec::new());
    let mut stamp = 0;
    let displays: Vec<LayerRef> = (0..scene.layers())
        .map(|i| scene.layer(i))
        .filter(|layer| layer.space() == Space::ZoomedDisplay)
        .collect();
    for i in 0..scene.layers() {
        let layer = scene.layer(i);
        let Some(most) = reach.get_mut(layer.extra as usize).filter(|_| layer.flags & PICTURE != 0)
        else {
            continue;
        };
        let steps = ((layer.stop - layer.start) * FPS).round() as u32;
        for k in 0..steps {
            let t = layer.start + f64::from(k) / FPS;
            stamp += 1;
            geometry.clear();
            loops.clear();
            let mut out = Out {
                commands: &mut commands,
                geometry: &mut geometry,
                clocks: Clocks { values: &mut clocks, stamp },
                loops: &mut loops,
            };
            let view = if layer.space() == Space::Screen {
                IDENTITY
            } else {
                let ambient = ambient_motion_at(scene, t);
                let frame = camera_frame_at(scene, t, &mut out.clocks);
                frame.map_or(ambient, |frame| compose(ambient, frame))
            };
            let Some((m, _)) = picture_at(scene, &layer, t, &mut out) else { continue };
            let mut shows = |m: Affine| {
                most[0] = most[0].max(m[0].hypot(m[1]));
                most[1] = most[1].max(m[2].hypot(m[3]));
            };
            shows(compose(view, m));
            if layer.space() != Space::World {
                continue;
            }
            for display in displays.iter().filter(|d| t + NEAR >= d.start && t + NEAR < d.stop) {
                if let Some(zoomed) = zoomed_at(scene, display, t, &mut out) {
                    shows(compose(view, compose(zoomed.place, m)));
                }
            }
        }
    }
    reach
}

/// The fill and the stroke of a shape at one time: the fill red, green, blue and opacity, then
/// the stroke red, green, blue, opacity and width (in the pixels of the outline).
type Paint = [f64; 9];

/// Paint `k` (9 numbers) of the data at word `at`.
fn paint(scene: &SceneView, at: u32) -> Paint {
    std::array::from_fn(|k| f64::from(scene.float(at + k as u32)))
}

/// `a` to `b` at `u`; `b` from `u` = 1 on.
fn lerp(a: f64, b: f64, u: f64) -> f64 {
    if u >= 1.0 { b } else { a + u * (b - a) }
}

/// The progress of segment `seg` at time `t`: `rate(clamp(a × clock − b))`, 1 within 1e-9 of 1.
fn progress(scene: &SceneView, seg: &SegmentRef, t: f64, clocks: &mut Clocks) -> f64 {
    let clock = clocks.at(scene, seg.clock, t);
    let u = rate(scene, seg.rate, seg.a * clock - seg.b);
    if (u - 1.0).abs() < 1e-9 { 1.0 } else { u }
}

/// The commands of a shape: outline `path` placed by `m`, with paint `p`.
/// The least opacity that a command draws, and the least width of a stroke in pixels: less does not
/// show. So the float noise of a progress computed at another time than the engine's draws nothing.
const SHOWN: f64 = 0.00005;
const THINNEST: f64 = 0.0005;

fn draw(layer: &LayerRef, path: [u32; 2], m: Affine, p: &Paint, commands: &mut Vec<u32>) {
    let bits = |x: f64| (x as f32).to_bits();
    if p[3] >= SHOWN {
        commands.extend([op::FILL, path[0], path[1]]);
        push_transform(commands, m);
        commands.extend([bits(p[0]), bits(p[1]), bits(p[2]), bits(p[3].min(1.0))]);
    }
    if p[7] >= SHOWN && p[8] >= THINNEST {
        commands.extend([op::STROKE, path[0], path[1]]);
        push_transform(commands, m);
        commands.extend([bits(p[4]), bits(p[5]), bits(p[6]), bits(p[7].min(1.0)), bits(p[8])]);
        commands.push(layer.extra);
    }
}

/// The path of outline `id` of the scene.
fn pool(scene: &SceneView, id: u32) -> [u32; 2] {
    [id + 1, scene.outline(id)]
}

/// What a segment draws at one time: the path of its outline (its id and its word, as in a
/// command), the transform that places it, and its paint.
struct Drawn {
    path: [u32; 2],
    place: Affine,
    paint: Paint,
}

fn shape(scene: &SceneView, layer: &LayerRef, t: f64, (view, by): (Affine, f64), out: &mut Out) {
    let Some((drawn, round)) = drawn_in_loop(scene, layer, t, out) else { return };
    let Drawn { path, place, mut paint } = match round {
        Some(round) => in_round(scene, drawn, &round, out.geometry),
        None => drawn,
    };
    if by < 1.0 {
        paint[3] = paint[3].min(1.0) * by;
        paint[7] = paint[7].min(1.0) * by;
    }
    draw(layer, path, compose(view, place), &paint, out.commands);
}

/// `drawn` at the place and with the opacity of its loop. A stroke keeps its width in the frame,
/// as that of a shape that is scaled. When the loop is stretched, no width of the outline does
/// this: the outline of a stroke is made again at its place.
fn in_round(scene: &SceneView, drawn: Drawn, round: &Round, geometry: &mut Vec<u32>) -> Drawn {
    let Drawn { path, place, mut paint } = drawn;
    paint[3] = paint[3].min(1.0) * round.opacity;
    paint[7] = paint[7].min(1.0) * round.opacity;
    let m = compose(round.place, place);
    let [a, b, c, d, ..] = round.place;
    let scale = (a * d - b * c).abs().sqrt();
    let similar = (a * a + b * b - c * c - d * d).abs() < 1e-6 && (a * c + b * d).abs() < 1e-6;
    if similar || paint[7] < SHOWN {
        paint[8] /= scale.max(1e-9);
        return Drawn { path, place: m, paint };
    }
    // The width is in the pixels of the outline, which its own place scales.
    paint[8] *= place[0].hypot(place[1]);
    let at = geometry.len();
    let words =
        if path[0] == 0 { outline_len(geometry, path[1]) } else { scene.outline_words(path[1]) };
    for k in path[1]..path[1] + words {
        geometry.push(if path[0] == 0 { geometry[k as usize] } else { scene.word(k) });
    }
    let mut k = at + 1;
    for _ in 0..geometry[at] {
        let points = geometry[k] as usize;
        k += 2;
        for point in geometry[k..k + 2 * points].as_chunks_mut::<2>().0 {
            let p = apply(&m, point.map(|w| f64::from(f32::from_bits(w))));
            *point = p.map(|x| (x as f32).to_bits());
        }
        k += 2 * points;
    }
    Drawn { path: [0, at as u32], place: IDENTITY, paint }
}

/// The transform that moves by `at`.
fn moved(at: [f64; 2]) -> Affine {
    [1.0, 0.0, 0.0, 1.0, at[0], at[1]]
}

/// What segment `seg` draws at time `t`, with no ambient motion; none when it draws nothing.
fn drawn(scene: &SceneView, seg: &SegmentRef, t: f64, out: &mut Out) -> Option<Drawn> {
    let (d, f) = (seg.data, |k: u32| f64::from(scene.float(seg.data + k)));
    // The paint at the start, and the paint at the end of an animation.
    let at = d + kind::paint_at(seg.kind).unwrap_or(0);
    let (start, last) = (|| paint(scene, at), || paint(scene, at + 9));
    let of_pool =
        |id: u32, place: Affine, paint: Paint| Some(Drawn { path: pool(scene, id), place, paint });
    match seg.kind {
        kind::HOLD => of_pool(scene.word(d), moved([f(1), f(2)]), start()),
        kind::TRANSFORM => {
            let u = progress(scene, seg, t, &mut out.clocks);
            let end = |k: u32| lerp(f(3 + k), f(8 + k), u);
            let (centre, position, scale, angle) =
                ([f(1), f(2)], [end(0), end(1)], [end(2), end(3)], end(4));
            let (a, b) = (start(), last());
            let mut p: Paint = std::array::from_fn(|k| lerp(a[k], b[k], u));
            // The stroke width is in the pixels of the frame, and the outline scales.
            p[8] /= scale[0].abs().max(1e-9);
            let (sin, cos) = angle.sin_cos();
            let turn = [
                cos,
                sin,
                -sin,
                cos,
                centre[0] - cos * centre[0] + sin * centre[1],
                centre[1] - sin * centre[0] - cos * centre[1],
            ];
            let place = [scale[0], 0.0, 0.0, scale[1], position[0], position[1]];
            of_pool(scene.word(d), compose(turn, place), p)
        }
        kind::MORPH => {
            let u = progress(scene, seg, t, &mut out.clocks);
            let (a, b) = (start(), last());
            let p: Paint = std::array::from_fn(|k| lerp(a[k], b[k], u));
            Some(morph(scene, [placed(scene, d), placed(scene, d + 3)], (u, f(6)), p, out))
        }
        kind::KEYS => {
            let u = progress(scene, seg, t, &mut out.clocks);
            let key = |k: u32| scene.key(d, k);
            let (first, next, w) = keys_at(scene.word(d), u, |k| key(k).at);
            let ends = [key(first), key(next)];
            // A shape that changes in one step does so in the middle of the step: at its ends, it is
            // one of the two keys, also when `u` is not exact.
            let w = if ends[0].step { w.round() } else { w };
            let [a, b] = ends.map(|key| paint(scene, key.paint));
            let p: Paint = std::array::from_fn(|k| lerp(a[k], b[k], w));
            Some(morph(scene, ends.map(|key| placed(scene, key.outline)), (w, 0.0), p, out))
        }
        kind::PARTIAL => {
            let u = progress(scene, seg, t, &mut out.clocks);
            let window = match scene.word(d + 3) {
                window::CREATE => Window::Create,
                window::UNCREATE => Window::Uncreate,
                _ => Window::Flash(f(4)),
            };
            let (path, place) =
                part(scene, (scene.word(d), [f(1), f(2)]), window.at(u), out.geometry)?;
            Some(Drawn { path, place, paint: start() })
        }
        kind::BORDER_FILL => {
            let u = progress(scene, seg, t, &mut out.clocks);
            let placed = (scene.word(d), [f(1), f(2)]);
            let (border, fill) = (start(), last());
            if u < 0.5 {
                let (path, place) = part(scene, placed, (0.0, 2.0 * u), out.geometry)?;
                return Some(Drawn { path, place, paint: border });
            }
            let p: Paint = std::array::from_fn(|k| lerp(border[k], fill[k], 2.0 * u - 1.0));
            of_pool(placed.0, moved(placed.1), p)
        }
        kind::ALONG => {
            let u = progress(scene, seg, t, &mut out.clocks);
            let route = Curves::of(scene, scene.outline(scene.word(d + 3)), [f(4), f(5)]);
            let at = point_at_share(route.map(|(_, c)| c), u).unwrap_or([f(4), f(5)]);
            let place = [f(1) + at[0] - f(6), f(2) + at[1] - f(7)];
            of_pool(scene.word(d), moved(place), start())
        }
        _ => None,
    }
}

/// The part `(from, to)` of outline `id` of the scene, whose first point is at `at`, counted by
/// curve ([`aula_mobject::path::part_range`]), and the transform that places it: the whole
/// outline, a path in `geometry` (id 0), or nothing.
fn part(
    scene: &SceneView,
    (id, at): (u32, [f64; 2]),
    (from, to): (f64, f64),
    g: &mut Vec<u32>,
) -> Option<([u32; 2], Affine)> {
    let w = scene.outline(id);
    let total = Curves::of(scene, w, at).count();
    let range = part_range(total, from, to)?;
    if range.0 <= 0.0 && range.1 >= total as f64 {
        return Some((pool(scene, id), moved(at)));
    }
    // The pieces, each path open: the number of paths, then for each path its number of points,
    // 0 (open) and its points.
    let start = g.len();
    g.push(0);
    let mut path: Option<(u32, usize)> = None;
    let point = |q: [f64; 2], g: &mut Vec<u32>| {
        g.extend([(q[0] as f32).to_bits(), (q[1] as f32).to_bits()]);
    };
    for (index, (k, curve)) in Curves::of(scene, w, at).enumerate() {
        let Some(piece) = part_piece(index, &curve, range) else { continue };
        let head = match path {
            Some((open, head)) if open == k => head,
            _ => {
                g[start] += 1;
                let head = g.len();
                g.extend([1, 0]);
                point(piece[0], g);
                path = Some((k, head));
                head
            }
        };
        g[head] += 3;
        piece[1..].iter().for_each(|&q| point(q, g));
    }
    Some(([0, start as u32], IDENTITY))
}

/// The curves of the outline at word `w` of the scene, with its first point at `at` (pixels): each
/// with the number of its path.
#[derive(Clone)]
struct Curves<'a> {
    scene: &'a SceneView<'a>,
    /// The paths left after the one being read.
    paths: u32,
    /// The number of the path being read.
    path: u32,
    /// The curves left in the path being read.
    curves: u32,
    /// The word of the next point.
    next: u32,
    /// The end of the last curve.
    last: [f64; 2],
    at: [f64; 2],
}

impl<'a> Curves<'a> {
    fn of(scene: &'a SceneView<'a>, w: u32, at: [f64; 2]) -> Curves<'a> {
        Curves { scene, paths: scene.word(w), path: u32::MAX, curves: 0, next: w + 1, last: at, at }
    }

    fn point(&self, k: u32) -> [f64; 2] {
        let w = self.next + 2 * k;
        [
            f64::from(self.scene.float(w)) + self.at[0],
            f64::from(self.scene.float(w + 1)) + self.at[1],
        ]
    }
}

impl Iterator for Curves<'_> {
    type Item = (u32, [[f64; 2]; 4]);

    fn next(&mut self) -> Option<Self::Item> {
        while self.curves == 0 {
            if self.paths == 0 {
                return None;
            }
            self.paths -= 1;
            self.path = self.path.wrapping_add(1);
            let points = self.scene.word(self.next);
            self.next += 2;
            if points == 0 {
                continue;
            }
            self.last = self.point(0);
            self.next += 2;
            self.curves = (points - 1) / 3;
        }
        let c = [self.last, self.point(0), self.point(1), self.point(2)];
        self.last = c[3];
        self.next += 6;
        self.curves -= 1;
        Some((self.path, c))
    }
}

/// The placed outline at word `at` of the scene: its number, and the place of its first point.
fn placed(scene: &SceneView, at: u32) -> (u32, [f64; 2]) {
    (scene.word(at), [f64::from(scene.float(at + 1)), f64::from(scene.float(at + 2))])
}

/// The shape at `u` between two placed outlines, with paint `paint`: each point goes on a line, or
/// on an arc of `arc` radians. An outline of the scene, or an outline between the two in the
/// geometry (id 0).
fn morph(
    scene: &SceneView,
    [(ia, at_a), (ib, at_b)]: [(u32, [f64; 2]); 2],
    (u, arc): (f64, f64),
    paint: Paint,
    out: &mut Out,
) -> Drawn {
    let of_pool = |id: u32, at: [f64; 2]| Drawn { path: pool(scene, id), place: moved(at), paint };
    let line = |p: [f64; 2], q: [f64; 2]| [p[0] + u * (q[0] - p[0]), p[1] + u * (q[1] - p[1])];
    if u == 0.0 {
        return of_pool(ia, at_a);
    }
    if u >= 1.0 {
        return of_pool(ib, at_b);
    }
    if ia == ib && arc == 0.0 {
        return of_pool(ia, line(at_a, at_b));
    }
    let (wa, wb) = (scene.outline(ia), scene.outline(ib));
    let path = between(scene, (wa, at_a), (wb, at_b), out.geometry, |p, q| match arc {
        0.0 => line(p, q),
        _ => aula_mobject::anim::along_arc(p, q, u, arc),
    });
    match path {
        Some(path) => Drawn { path, place: IDENTITY, paint },
        None => of_pool(ia, at_a),
    }
}

/// The outline between the outlines at words `a` and `b` of the scene (each with the place of
/// its first point), point by point with `f`, in `geometry`: none when the two have not the
/// same paths and points. A path is closed when it is closed in both.
fn between(
    scene: &SceneView,
    (a, at_a): (u32, [f64; 2]),
    (b, at_b): (u32, [f64; 2]),
    geometry: &mut Vec<u32>,
    f: impl Fn([f64; 2], [f64; 2]) -> [f64; 2],
) -> Option<[u32; 2]> {
    let n = scene.outline_words(a);
    let same = n == scene.outline_words(b) && {
        let (mut i, paths) = (1, scene.word(a));
        let mut same = paths == scene.word(b);
        for _ in 0..paths {
            if !same {
                break;
            }
            same = scene.word(a + i) == scene.word(b + i);
            i += 2 + 2 * scene.word(a + i);
        }
        same
    };
    if !same {
        return None;
    }
    let at = geometry.len() as u32;
    let paths = scene.word(a);
    geometry.push(paths);
    let mut i = 1;
    let point = |w: u32, at: [f64; 2]| {
        [f64::from(scene.float(w)) + at[0], f64::from(scene.float(w + 1)) + at[1]]
    };
    for _ in 0..paths {
        let points = scene.word(a + i);
        geometry.extend([points, scene.word(a + i + 1) & scene.word(b + i + 1)]);
        i += 2;
        for k in 0..points {
            let q = f(point(a + i + 2 * k, at_a), point(b + i + 2 * k, at_b));
            geometry.extend([(q[0] as f32).to_bits(), (q[1] as f32).to_bits()]);
        }
        i += 2 * points;
    }
    Some([0, at])
}

#[cfg(test)]
mod tests {
    use std::cell::RefCell;
    use std::rc::Rc;

    use aula_mobject::anim::Stage;
    use aula_mobject::limits::Count;
    use aula_mobject::shapes::rectangle;
    use aula_mobject::{Color, Mob};
    use aula_stage::FrameSink;
    use aula_stage::ambient_motion::{EASE, Key, View};

    use super::*;
    use crate::{Recorder, Recording};

    /// One command, as numbers: the op, then its words (a number as `f32`).
    #[derive(Debug, PartialEq)]
    struct Command {
        op: u32,
        path: [u32; 2],
        transform: [f32; 6],
        color: [f32; 4],
    }

    /// The time of frame `k`, in seconds.
    fn at(k: impl Into<f64>) -> f64 {
        k.into() / FPS
    }

    /// The number of the frames of the scene of `s`.
    fn frames(s: &Sampler) -> u32 {
        s.scene().frames() as u32
    }

    fn f(w: u32) -> f32 {
        f32::from_bits(w)
    }

    /// The commands of `frame`, after the clear.
    fn commands(frame: Frame) -> Vec<Command> {
        let c = frame.commands;
        assert_eq!(c[0], op::CLEAR);
        let mut out = vec![];
        let mut i = 4;
        while i < c.len() {
            let t = |k: usize| std::array::from_fn(|j| f(c[k + j]));
            match c[i] {
                op::FILL | op::STROKE => {
                    let color = [f(c[i + 9]), f(c[i + 10]), f(c[i + 11]), f(c[i + 12])];
                    out.push(Command {
                        op: c[i],
                        path: [c[i + 1], c[i + 2]],
                        transform: t(i + 3),
                        color,
                    });
                    i += if c[i] == op::FILL { 13 } else { 15 };
                }
                op::PICTURE => {
                    let color = [0.0, 0.0, 0.0, f(c[i + 8])];
                    out.push(Command { op: c[i], path: [c[i + 1], 0], transform: t(i + 2), color });
                    i += 9;
                }
                other => panic!("op {other}"),
            }
        }
        out
    }

    /// The fill commands of `frame`.
    fn fills(frame: Frame) -> Vec<Command> {
        commands(frame).into_iter().filter(|c| c.op == op::FILL).collect()
    }

    /// The points of the outline at word `at` of `geometry` (path id 0 commands).
    fn outline_points(geometry: &[u32], at: u32) -> Vec<[f64; 2]> {
        let mut out = vec![];
        let mut i = at as usize + 1;
        for _ in 0..geometry[at as usize] {
            let points = geometry[i] as usize;
            i += 2;
            for k in 0..points {
                out.push([
                    f64::from(f(geometry[i + 2 * k])),
                    f64::from(f(geometry[i + 2 * k + 1])),
                ]);
            }
            i += 2 * points;
        }
        out
    }

    /// The bounds of command `c` (path id 0, in the frame's geometry) under its transform.
    fn bounds(frame: Frame, c: &Command) -> ([f64; 2], [f64; 2]) {
        let t = c.transform;
        let mapped = outline_points(frame.geometry, c.path[1]).into_iter().map(|[x, y]| {
            [
                f64::from(t[0]) * x + f64::from(t[2]) * y + f64::from(t[4]),
                f64::from(t[1]) * x + f64::from(t[3]) * y + f64::from(t[5]),
            ]
        });
        mapped.fold(
            ([f64::INFINITY, f64::INFINITY], [f64::NEG_INFINITY, f64::NEG_INFINITY]),
            |(lo, hi), p| ([lo[0].min(p[0]), lo[1].min(p[1])], [hi[0].max(p[0]), hi[1].max(p[1])]),
        )
    }

    /// The scale of a slide's picture fit (its top part), for a frame of `w` by `h` (#1311).
    fn top_fit(w: f64, h: f64) -> f64 {
        let margin = h * SLIDE_PICTURE_MARGIN_SHARE;
        ((w - 2.0 * margin) / w).min(((h * (1.0 - SLIDE_BAND_SHARE)) - 2.0 * margin) / h)
    }

    fn sampler(r: &Recording) -> Sampler {
        let bytes = r.scene([0.0, 0.0, 0.0]).to_bytes();
        Sampler::new(bytes).unwrap()
    }

    #[test]
    fn a_moving_rectangle_keeps_its_path_and_moves_its_transform() {
        let mut r = Recording::default();
        let rect = rectangle(2.0, 1.0).set_fill(Color::hex("#FF0000"), 1.0);
        for _ in 0..3 {
            r.frame(std::slice::from_ref(&rect));
        }
        rect.shift([1.0, 0.0]);
        r.frame(std::slice::from_ref(&rect));
        let mut s = sampler(&r);
        assert_eq!(s.scene().seconds(), at(4));
        let at = |s: &mut Sampler, k| fills(s.frame(at(k), at(k), Behind::World));
        let (first, last) = (at(&mut s, 0), at(&mut s, 3));
        assert_eq!(first.len(), 1);
        assert_eq!(first[0].color, [1.0, 0.0, 0.0, 1.0]);
        // The same key of the outline: the same path id, and only the transform moves (about
        // 60 px per unit).
        assert_eq!(first[0].path, last[0].path);
        assert_ne!(first[0].path[0], 0);
        let x = |c: &[Command]| c[0].transform[4];
        assert!((x(&last) - x(&first) - 60.047).abs() < 1e-3, "{} {}", x(&first), x(&last));
        // Halfway between frames 2 and 3.
        assert_eq!(x(&at(&mut s, 2)), x(&first));
    }

    #[test]
    fn bring_to_back_changes_the_layer_on_top() {
        let red = rectangle(1.0, 1.0).set_fill(Color::hex("#FF0000"), 1.0);
        let blue = rectangle(1.0, 1.0).set_fill(Color::hex("#0000FF"), 1.0);
        let mut stage = Stage::of(vec![red.clone(), blue.clone()]);
        let mut r = Recording::default();
        r.frame(stage.mobjects());
        r.frame(stage.mobjects());
        stage.bring_to_back(std::slice::from_ref(&blue));
        r.frame(stage.mobjects());
        r.frame(stage.mobjects());
        let mut s = sampler(&r);
        let top =
            |s: &mut Sampler, k| fills(s.frame(at(k), at(k), Behind::World)).last().unwrap().color;
        assert_eq!(top(&mut s, 1), [0.0, 0.0, 1.0, 1.0], "blue is on top before");
        assert_eq!(top(&mut s, 2), [1.0, 0.0, 0.0, 1.0], "red is on top after");
    }

    #[test]
    fn a_morph_draws_an_outline_between_its_keys() {
        use aula_mobject::anim::transform;
        let from = rectangle(1.0, 1.0).set_fill(Color::hex("#FFFFFF"), 1.0);
        let to = aula_mobject::shapes::circle(1.0).set_fill(Color::hex("#FFFFFF"), 1.0);
        let mut stage = Stage::of(vec![from.clone()]);
        let mut r = Recording::default();
        r.frame(stage.mobjects());
        let mut anim = transform(&from, &to);
        anim.0.begin(&mut stage);
        r.steps(8, None);
        for k in 1..=8 {
            anim.0.interpolate(k as f64 / 8.0, &mut stage);
            r.frame(stage.mobjects());
        }
        r.played();
        anim.0.finish(&mut stage);
        r.frame(stage.mobjects());
        let mut s = sampler(&r);
        let ids: Vec<u32> =
            (0..10).map(|k| fills(s.frame(at(k), at(k), Behind::World))[0].path[0]).collect();
        // The first and the last look are keys of the scene; the morph changes the path.
        assert_ne!(ids[0], 0);
        assert_ne!(ids[0], ids[9]);
        assert_eq!(ids[8], ids[9], "the last key holds");
    }

    #[test]
    fn a_slide_scales_its_picture_to_the_top_and_draws_its_text_at_a_nearer_depth() {
        use aula_stage::ambient_motion::{EASE, Key, View};
        // The picture: a red box, with an ambient motion.
        let recording = Rc::new(RefCell::new(Recording::default()));
        let mut sink = Recorder(recording.clone());
        let red = rectangle(2.0, 1.0).set_fill(Color::hex("#FF0000"), 1.0);
        for at in 0..120 {
            sink.frame(std::slice::from_ref(&red), Some(f64::from(at)));
        }
        let away = View { zoom: 0.5, shift: [1.0, 0.0] };
        sink.ambient_motion(&[
            Key { frame: 30, view: View::default(), ease: EASE },
            Key { frame: 60, view: away, ease: EASE },
        ]);
        let mut s = sampler(&recording.borrow());
        // The text: a green box centred in its own scene, with no ambient motion (as `slideTextScene`
        // puts its text).
        let mut text_recording = Recording::default();
        let green = rectangle(1.0, 1.0).set_fill(Color::hex("#00FF00"), 1.0);
        text_recording.frame(std::slice::from_ref(&green));
        let mut text = sampler(&text_recording);
        let owned = text.owned_text_frame(0.0);
        let frame = s.frame_with_text(at(75), at(75), &owned);
        let drawn = commands(frame);
        assert_eq!(
            drawn.len(),
            5,
            "the picture (fill, stroke), the band (fill) and its text (fill, stroke): {drawn:?}"
        );
        assert_eq!(drawn[0].color, [1.0, 0.0, 0.0, 1.0], "the picture first");
        // The band: the background colour (black in this scene), at full opacity, before the text.
        assert_eq!(drawn[2].color, [0.0, 0.0, 0.0, 1.0], "the solid band");
        assert_eq!(drawn[3].color, [0.0, 1.0, 0.0, 1.0], "the text in the band");
        // The picture at the ambient motion (a scale of 1.5), scaled into the top part; the text at
        // the same ambient motion taken TEXT_DEPTH times as far from rest: 1 + TEXT_DEPTH × 0.5.
        let (w, h) = (f64::from(s.scene().width()), f64::from(s.scene().height()));
        assert_eq!(drawn[0].transform[0], (1.5 * top_fit(w, h)) as f32);
        assert_eq!(drawn[3].transform[0], (1.0 + TEXT_DEPTH * 0.5) as f32);
        // The text's outline is in this frame's geometry (id 0), not in its own scene, and it
        // is drawn once: no shadow copy.
        assert_eq!(drawn[3].path[0], 0);
        assert_eq!(drawn.iter().filter(|c| c.color == [0.0, 1.0, 0.0, 1.0]).count(), 1);
    }

    #[test]
    fn a_slide_text_travels_farther_than_its_picture_in_an_ambient_motion() {
        use aula_stage::ambient_motion::{EASE, Key, View};
        // The picture: a red box that does not itself move, with the ambient motion of
        // `a_slide_scales_its_picture_to_the_top_and_draws_its_text_at_a_nearer_depth` (rest at
        // frame 30, one unit right and half as large again at frame 60). Only the ambient motion moves
        // either layer, so the travels below are the ambient motion's, at the picture's depth (scaled
        // into the top part) and at the text's depth (not scaled).
        let recording = Rc::new(RefCell::new(Recording::default()));
        let mut sink = Recorder(recording.clone());
        // The same 1x1 box as the text below, centred in its scene: the two origins are the
        // same point of the frame, so their travels differ only by the depth (and the fit).
        let red = rectangle(1.0, 1.0).set_fill(Color::hex("#FF0000"), 1.0);
        for at in 0..120 {
            sink.frame(std::slice::from_ref(&red), Some(f64::from(at)));
        }
        sink.ambient_motion(&[
            Key { frame: 30, view: View::default(), ease: EASE },
            Key { frame: 60, view: View { zoom: 0.5, shift: [1.0, 0.0] }, ease: EASE },
        ]);
        let mut s = sampler(&recording.borrow());
        let mut text_recording = Recording::default();
        let green = rectangle(1.0, 1.0).set_fill(Color::hex("#00FF00"), 1.0);
        text_recording.frame(std::slice::from_ref(&green));
        let mut text = sampler(&text_recording);
        let owned = text.owned_text_frame(0.0);
        // The centre (the transform of the shape's own origin) and the scale of the picture
        // fill and of the text fill at rest (frame 30) and moved (frame 75).
        let at = |s: &mut Sampler, k: u32| {
            let drawn = commands(s.frame_with_text(at(k), at(k), &owned));
            let centre = |c: &Command| [f64::from(c.transform[4]), f64::from(c.transform[5])];
            (
                centre(&drawn[0]),
                centre(&drawn[3]),
                f64::from(drawn[0].transform[0]),
                f64::from(drawn[3].transform[0]),
            )
        };
        let (pic_rest, text_rest, pic_scale_rest, text_scale_rest) = at(&mut s, 30);
        let (pic_moved, text_moved, pic_scale_moved, text_scale_moved) = at(&mut s, 75);
        let travel = |a: [f64; 2], b: [f64; 2]| (b[0] - a[0]).hypot(b[1] - a[1]);
        let (pic_travel, text_travel) =
            (travel(pic_rest, pic_moved), travel(text_rest, text_moved));
        let (w, h) = (f64::from(s.scene().width()), f64::from(s.scene().height()));
        // The picture's scale without its fit into the top part, and each layer's growth from
        // rest: the text grows TEXT_DEPTH times as much (its depth), in the same ambient motion.
        let pic_growth = pic_scale_moved / top_fit(w, h) - pic_scale_rest / top_fit(w, h);
        let text_growth = text_scale_moved - text_scale_rest;
        let ratio = text_travel / pic_travel;
        assert!(
            ratio >= 4.0,
            "pinned separation: the text centre travels {text_travel:.1} px and the picture \
             centre {pic_travel:.1} px in the same move (ratio {ratio:.2} < 4.0; picture growth \
             {pic_growth:.3}, text growth {text_growth:.3})"
        );
        assert!(
            (text_growth / pic_growth - TEXT_DEPTH).abs() < 1e-3,
            "the text growth is TEXT_DEPTH times the picture's: {text_growth} vs {pic_growth}"
        );
    }

    #[test]
    fn a_slide_text_stays_in_its_band_at_the_most_of_the_ambient_motion() {
        use aula_stage::ambient_motion::{EASE, Key, View};
        // The ambient motion of a chapter never goes past its most (`aula_stage::ambient_motion`):
        // `breathe` grows the content by 2 % (zoom 0.02) and a drift shifts it by 0.11 units.
        // No ambient motion does both, but together they bound each one. The text at TEXT_DEPTH grows
        // by at most TEXT_DEPTH x 2 % and shifts by at most TEXT_DEPTH x 0.11 units; even the
        // widest and tallest text of the band's inner box (10.8 x 2.2 units, `slideTextScene`)
        // must stay inside the band (the bottom third) at that most, so no word reaches the
        // picture above the band or the frame's bottom edge.
        let recording = Rc::new(RefCell::new(Recording::default()));
        let mut sink = Recorder(recording.clone());
        let red = rectangle(1.0, 1.0).set_fill(Color::hex("#FF0000"), 1.0);
        for at in 0..120 {
            sink.frame(std::slice::from_ref(&red), Some(f64::from(at)));
        }
        sink.ambient_motion(&[
            Key { frame: 30, view: View::default(), ease: EASE },
            Key { frame: 60, view: View { zoom: 0.02, shift: [0.11, 0.0] }, ease: EASE },
        ]);
        let mut s = sampler(&recording.borrow());
        let mut text_recording = Recording::default();
        let green = rectangle(10.8, 2.2).set_fill(Color::hex("#00FF00"), 1.0);
        text_recording.frame(std::slice::from_ref(&green));
        let mut text = sampler(&text_recording);
        let owned = text.owned_text_frame(0.0);
        let h = f64::from(s.scene().height());
        let frame = s.frame_with_text(at(75), at(75), &owned);
        let drawn = commands(frame);
        let green = drawn.iter().find(|c| c.color == [0.0, 1.0, 0.0, 1.0]).expect("the text");
        let top = h * (1.0 - SLIDE_BAND_SHARE);
        let (lo, hi) = bounds(frame, green);
        assert!(
            lo[1] >= top && hi[1] <= h,
            "the tallest text ({lo:?}..{hi:?}) stays in the band ({top}..{h}) at the most"
        );
        assert!(
            f64::from(green.transform[0]) <= 1.0 + TEXT_DEPTH * 0.02 + 1e-6,
            "the text grows by TEXT_DEPTH x the zoom of `breathe` at most: {}",
            green.transform[0]
        );
    }

    #[test]
    fn a_slide_puts_its_picture_in_the_top_and_its_text_in_the_band() {
        // At rest: the picture frame scaled into the top part (its corners mapped by its
        // transform stay above the band), the band across the bottom third, and the centred
        // text moved into the band, drawn once with no shadow.
        let mut recording = Recording::default();
        let red = rectangle(2.0, 1.0).set_fill(Color::hex("#FF0000"), 1.0);
        for _ in 0..3 {
            recording.frame(std::slice::from_ref(&red));
        }
        let mut s = sampler(&recording);
        let (w, h) = (f64::from(s.scene().width()), f64::from(s.scene().height()));
        let top = h * (1.0 - SLIDE_BAND_SHARE);
        let plain = commands(s.frame(at(0), at(0), Behind::World));
        let mut text_recording = Recording::default();
        let green = rectangle(1.0, 1.0).set_fill(Color::hex("#00FF00"), 1.0);
        text_recording.frame(std::slice::from_ref(&green));
        let mut text = sampler(&text_recording);
        let owned = text.owned_text_frame(0.0);
        let frame = s.frame_with_text(at(0), at(0), &owned);
        let drawn = commands(frame);
        assert_eq!(drawn.len(), 5, "{drawn:?}");
        // The picture: its transform is the plain frame's transform under the fit into the
        // top part, and that fit takes the frame's corners into the top part.
        let margin = h * SLIDE_PICTURE_MARGIN_SHARE;
        let (aw, ah) = (w - 2.0 * margin, top - 2.0 * margin);
        let scale = top_fit(w, h);
        let fit: Affine = [
            scale,
            0.0,
            0.0,
            scale,
            margin + (aw - w * scale) / 2.0,
            margin + (ah - h * scale) / 2.0,
        ];
        for [x, y] in [[0.0, 0.0], [w, 0.0], [0.0, h], [w, h]] {
            let (px, py) = (fit[0] * x + fit[4], fit[3] * y + fit[5]);
            assert!(
                px >= 0.0 && px <= w && py >= 0.0 && py < top,
                "the corner ({px}, {py}) is in the top part"
            );
        }
        let plain_t: Affine = std::array::from_fn(|k| f64::from(plain[0].transform[k]));
        let expect = compose(fit, plain_t);
        let got: Affine = std::array::from_fn(|k| f64::from(drawn[0].transform[k]));
        assert_eq!(got, expect.map(|x| f64::from(x as f32)), "scaled to fit, aspect kept");
        // The band: one solid fill, its outline across the whole bottom third.
        let band = &drawn[2];
        assert_eq!(band.color, [0.0, 0.0, 0.0, 1.0], "the background colour, opaque");
        assert_eq!(&frame.geometry[band.path[1] as usize..band.path[1] as usize + 3], &[1, 13, 1]);
        let (lo, hi) = bounds(frame, band);
        assert!(
            (lo[0] - 0.0).abs() < 1e-3 && (lo[1] - top).abs() < 1e-3,
            "the band starts at ({lo:?})"
        );
        assert!((hi[0] - w).abs() < 1e-3 && (hi[1] - h).abs() < 1e-3, "the band ends at ({hi:?})");
        // The text: in the band only, once (no shadow copy).
        let greens: Vec<_> = drawn.iter().filter(|c| c.color == [0.0, 1.0, 0.0, 1.0]).collect();
        assert_eq!(greens.len(), 1, "one text fill, no shadow: {drawn:?}");
        let (lo, hi) = bounds(frame, greens[0]);
        assert!(lo[1] >= top && hi[1] <= h, "the text ({lo:?}..{hi:?}) is in the band");
        assert!(lo[0] >= 0.0 && hi[0] <= w, "the text is in the frame");
    }

    #[test]
    fn the_ambient_motion_reads_its_own_time() {
        // The player at speed 2 (issue #1247) draws frame `2n` with the ambient motion of frame `n`: the
        // ambient motion keeps its 1x pace in real time. Here the content does not move, so the frame is
        // the frame `n` at 1x, and the ambient motion of frame `2n` is another view.
        let recording = Rc::new(RefCell::new(Recording::default()));
        let mut sink = Recorder(recording.clone());
        let box_ = rectangle(2.0, 1.0).set_fill(Color::hex("#FF0000"), 1.0);
        for at in 0..120 {
            sink.frame(std::slice::from_ref(&box_), Some(f64::from(at)));
        }
        let away = View { zoom: 0.5, shift: [1.0, 0.0] };
        sink.ambient_motion(&[
            Key { frame: 0, view: View::default(), ease: EASE },
            Key { frame: 110, view: away, ease: EASE },
        ]);
        let mut s = sampler(&recording.borrow());
        for n in [10u32, 25, 40, 55] {
            let at_1x = fills(s.frame(at(n), at(n), Behind::World));
            let at_2x = fills(s.frame(at(2 * n), at(n), Behind::World));
            assert_eq!(at_2x, at_1x, "{n}");
            assert_ne!(fills(s.frame(at(2 * n), at(2 * n), Behind::World)), at_1x, "{n}");
        }
        // An ambient motion between two frames (speed 1.5) is on the curve between them.
        let between =
            fills(s.frame(at(30), (20.0 + 1.0 / 3.0) / FPS, Behind::World))[0].transform[0];
        let (a, b) = (
            fills(s.frame(at(20), at(20), Behind::World))[0].transform[0],
            fills(s.frame(at(21), at(21), Behind::World))[0].transform[0],
        );
        assert!(a < between && between < b);
    }

    /// A loop has a place at each moment: between two frames, it is the place of the formula, and
    /// not a place on the line between the places of the two frames.
    #[test]
    fn a_loop_between_two_frames_is_at_the_place_of_its_formula() {
        use aula_mobject::motion::{Pivot, rotating};
        let mark = rectangle(0.2, 0.2).set_fill(Color::hex("#FF0000"), 1.0).shift([2.0, 0.0]);
        // One round is 0.1 seconds: 6 frames.
        let turn =
            rotating(&mark, std::f64::consts::TAU, Pivot::Point([0.0, 0.0])).with_run_time(0.1);
        let turning = crate::looped(turn, 0.0).unwrap();
        let mut r = Recording::default();
        for k in 0..30 {
            r.record(std::slice::from_ref(&turning), Some(f64::from(k)));
        }
        let bytes = r.scene([0.0; 3]).to_bytes();
        let scene = SceneView::new(&bytes).unwrap();
        let layer = (0..scene.layers()).map(|i| scene.layer(i)).find(|l| l.parent != NO_LOOP);
        let layer = layer.unwrap();
        let words: Vec<u32> = (0..scene.words() as u32).map(|k| scene.word(k)).collect();
        // Six times in each frame.
        for step in 0..150u32 {
            let t = f64::from(step) / 6.0;
            let mut clocks = vec![(0, 0.0); scene.clocks()];
            let (mut commands, mut geometry, mut loops) =
                (vec![op::CLEAR, 0, 0, 0], vec![], vec![]);
            let mut out = Out {
                commands: &mut commands,
                geometry: &mut geometry,
                clocks: Clocks { values: &mut clocks, stamp: 1 },
                loops: &mut loops,
            };
            shape(&scene, &layer, at(t), (IDENTITY, 1.0), &mut out);
            let frame = Frame { commands: &commands, geometry: &geometry };
            let [fill] = <[Command; 1]>::try_from(fills(frame)).unwrap();
            let [a, b, c, d, e, f] = fill.transform.map(f64::from);
            let points = outline_points(&words, fill.path[1]);
            // The middle of the square: of its first and its third corner (points 0 and 6).
            let [x, y] = [0, 1].map(|k| (points[0][k] + points[6][k]) / 2.0);
            let middle = [a * x + c * y + e, b * x + d * y + f];
            // The loop starts one frame before frame 0.
            let (sin, cos) = ((t + 1.0) / 6.0 * std::f64::consts::TAU).sin_cos();
            let right = pixel([2.0 * cos, 2.0 * sin]);
            let away = (middle[0] - right[0]).hypot(middle[1] - right[1]);
            assert!(away < 0.01, "{t}: {middle:?} {right:?}");
        }
    }

    #[test]
    fn bytes_that_are_not_a_scene_are_refused() {
        let mut bytes = Recording::default().scene([0.0; 3]).to_bytes();
        assert!(Sampler::new(bytes[..8].to_vec()).is_err());
        bytes[0] = 0;
        assert_eq!(Sampler::new(bytes).err().unwrap(), "the bytes are not an aula scene");
    }

    /// The commands of a frame with their outlines: for each command, its op, its paint (the
    /// colour and the opacity, and the width of a stroke in the pixels of the frame), the
    /// structure of its outline (paths, then the points and the closed flag of each) and its
    /// points in the pixels of the frame.
    type Drawn = Vec<(u32, Vec<f32>, Vec<u32>, Vec<f32>)>;

    fn drawn(s: &mut Sampler, k: u32) -> Drawn {
        let scene_words: Vec<u32> = {
            let scene = s.scene();
            (0..scene.words() as u32).map(|i| scene.word(i)).collect()
        };
        let frame = s.frame(at(k), at(k), Behind::World);
        let (c, geometry) = (frame.commands, frame.geometry);
        let mut out = vec![];
        let mut i = 4;
        while i < c.len() {
            let size = match c[i] {
                op::FILL => 13,
                op::STROKE => 15,
                _ => 9,
            };
            if c[i] == op::PICTURE {
                out.push((
                    c[i],
                    c[i + 1..i + size].iter().map(|w| f(*w)).collect(),
                    vec![],
                    vec![],
                ));
                i += size;
                continue;
            }
            let m: Vec<f32> = c[i + 3..i + 9].iter().map(|w| f(*w)).collect();
            let words: &[u32] = if c[i + 1] == 0 { geometry } else { &scene_words };
            let at = c[i + 2] as usize;
            let (mut structure, mut points) = (vec![words[at]], vec![]);
            let mut j = at + 1;
            for _ in 0..words[at] {
                let n = words[j] as usize;
                structure.extend([words[j], words[j + 1]]);
                for p in words[j + 2..j + 2 + 2 * n].chunks(2) {
                    let (x, y) = (f(p[0]), f(p[1]));
                    points.extend([m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]);
                }
                j += 2 + 2 * n;
            }
            let mut paint: Vec<f32> = c[i + 9..i + 13].iter().map(|w| f(*w)).collect();
            if c[i] == op::STROKE {
                let scale = (m[0] * m[3] - m[1] * m[2]).abs().sqrt();
                paint.push(f(c[i + 13]) * scale);
            }
            out.push((c[i], paint, structure, points));
            i += size;
        }
        out
    }

    /// Plays `moves` in a scene at 60 frames a second, with the recording of the scene (it keeps
    /// a straight morph as its ends, and leaves out the keys on a line) and with one that keeps
    /// every look and every key; the samplers of both.
    fn both(moves: impl Fn(&mut aula_stage::Chapter)) -> (Sampler, Sampler) {
        let make = |every: bool| {
            let recording = Rc::new(RefCell::new(if every {
                Recording::oracle()
            } else {
                Recording::default()
            }));
            let mut chapter = aula_stage::Chapter::scene(
                aula_mobject::color::BLACK,
                Some(Box::new(Recorder(recording.clone()))),
            );
            moves(&mut chapter);
            chapter.finish().unwrap();
            drop(chapter);
            sampler(&recording.borrow())
        };
        (make(false), make(true))
    }

    /// Each frame of the two samplers draws the same commands, with outlines within
    /// [`POINT_ERROR`](crate::keys::POINT_ERROR) of each other. The outlines of `kept` keep
    /// more outlines than `lines` has.
    fn assert_same_frames(lines: &mut Sampler, kept: &mut Sampler) {
        let frames = frames(lines);
        assert_eq!(lines.scene().seconds(), kept.scene().seconds());
        for k in 0..frames {
            let (a, b) = (drawn(lines, k), drawn(kept, k));
            assert_eq!(a.len(), b.len(), "frame {k}");
            for (x, y) in a.iter().zip(&b) {
                assert_eq!((x.0, &x.2), (y.0, &y.2), "frame {k}");
                let near = |p: &[f32], q: &[f32], e: f32| {
                    p.iter().zip(q).map(|(p, q)| (p - q).abs()).fold(0.0, f32::max) <= e
                };
                assert!(near(&x.1, &y.1, 0.01), "frame {k}: {:?} and {:?}", x.1, y.1);
                // The outlines of the two are rounded to 0.001 px.
                let error = (crate::keys::POINT_ERROR + 0.001) as f32;
                let miss = x.3.iter().zip(&y.3).map(|(p, q)| (p - q).abs()).fold(0.0, f32::max);
                assert!(
                    near(&x.3, &y.3, error),
                    "frame {k}: the outlines differ by {miss} ({:?} {:?})",
                    &x.3[..4.min(x.3.len())],
                    &y.3[..4.min(y.3.len())]
                );
            }
        }
    }

    /// The number of outlines of the scene of `s`.
    fn outline_count(s: &Sampler) -> u32 {
        s.scene().outlines()
    }

    fn here() -> aula_diagnostic::Location {
        aula_diagnostic::Location::new(file!(), line!(), column!())
    }

    fn play(c: &mut aula_stage::Chapter, anim: aula_mobject::anim::Anim, seconds: f64) {
        c.play(&here(), aula_stage::Play { anims: vec![anim], run_time: Some(seconds) }).unwrap();
    }

    /// #861: a straight morph is its two end outlines and one number for each frame, and the
    /// frames are those of a recording that keeps every look: with the `smooth` rate, with a
    /// rate that turns back, with a `lag_ratio`, and with a fill and a stroke that change.
    #[test]
    fn a_straight_morph_draws_the_frames_of_every_look() {
        use aula_mobject::anim::{replacement_transform, transform};
        use aula_mobject::rate::there_and_back;
        use aula_mobject::shapes::{circle, line, star};
        let painted = |m: Mob, fill: &str, stroke: &str| {
            m.set_fill(Color::hex(fill), 0.8).set_stroke(Color::hex(stroke), 4.0, 1.0)
        };
        let column = |n: usize, x: f64| {
            Mob::group((0..n).map(|k| {
                let y = 2.0 - k as f64;
                line([x, y], [x + 1.0, y + 0.3]).set_stroke(Color::hex("#FFFFFF"), 2.0, 1.0)
            }))
        };
        let scenes: [Box<dyn Fn(&mut aula_stage::Chapter)>; 4] = [
            Box::new(|c| {
                let from = rectangle(2.0, 1.0).set_stroke(Color::hex("#FFFFFF"), 3.0, 1.0);
                c.add(&from);
                play(c, transform(&from, &circle(1.5).shift([2.0, 0.5])), 2.0);
            }),
            Box::new(move |c| {
                let from = painted(
                    star(Count::fixed::<5>(), 1.0, None, 2.0, std::f64::consts::FRAC_PI_2).unwrap(),
                    "#FF0000",
                    "#00FF00",
                );
                c.add(&from);
                let to = painted(circle(1.0), "#0000FF", "#FFFF00").shift([-2.0, 0.0]);
                play(c, transform(&from, &to).rate(there_and_back), 2.0);
            }),
            Box::new(move |c| {
                let from = column(5, -3.0);
                c.add(&from);
                let to = Mob::group((0..3).map(|k| {
                    circle(0.4).set_stroke(Color::hex("#FFFFFF"), 2.0, 1.0).shift([2.0, k as f64])
                }));
                play(c, replacement_transform(&from, &to).lag_ratio(0.5), 2.0);
            }),
            Box::new(move |c| {
                let from = painted(rectangle(1.0, 2.0), "#FF0000", "#FFFFFF");
                c.add(&from);
                let to = painted(circle(0.5), "#00FFFF", "#FF00FF").shift([1.0, 1.0]);
                play(c, replacement_transform(&from, &to), 1.0);
            }),
        ];
        for (n, moves) in scenes.iter().enumerate() {
            println!("scene {n}");
            let (mut lines, mut kept) = both(&**moves);
            assert_same_frames(&mut lines, &mut kept);
            let (few, many) = (outline_count(&lines), outline_count(&kept));
            assert!(few < many / 4, "scene {n}: {few} outlines, and {many} with every look");
        }
    }

    /// A transform along an arc is its two end outlines and the angle (#901): it draws the
    /// frames of every look.
    #[test]
    fn a_morph_along_an_arc_is_its_two_outlines() {
        use aula_mobject::anim::transform;
        use aula_mobject::shapes::circle;
        let (mut lines, mut kept) = both(|c| {
            let from = rectangle(2.0, 1.0).set_fill(Color::hex("#FF0000"), 1.0);
            c.add(&from);
            let to = circle(1.0).set_fill(Color::hex("#FF0000"), 1.0).shift([3.0, 0.0]);
            play(c, transform(&from, &to).path_arc(std::f64::consts::FRAC_PI_2), 1.0);
        });
        assert_same_frames(&mut lines, &mut kept);
        assert!(outline_count(&lines) <= 3, "{}", outline_count(&lines));
        assert!(outline_count(&kept) >= 50, "{}", outline_count(&kept));
    }

    /// The animations that declare what they do (#901) draw the frames of every look: a turn,
    /// a lagged start of morphs with a rate, a succession on one object, a fade in and a fade
    /// out, a rate of the project (a table), and a play of animations of different lengths.
    #[test]
    fn declared_animations_draw_the_frames_of_every_look() {
        use aula_mobject::anim::{fade_in, fade_out, lagged_start, succession, transform};
        use aula_mobject::motion::rotate;
        use aula_mobject::rate::Named;
        use aula_mobject::shapes::{circle, star};
        let painted = |m: Mob| {
            m.set_fill(Color::hex("#FF8800"), 0.7).set_stroke(Color::hex("#FFFFFF"), 3.0, 1.0)
        };
        let scenes: [Box<dyn Fn(&mut aula_stage::Chapter)>; 6] = [
            Box::new(move |c| {
                let s = painted(
                    star(Count::fixed::<5>(), 1.0, None, 2.0, std::f64::consts::FRAC_PI_2).unwrap(),
                )
                .shift([1.0, 0.0]);
                c.add(&s);
                play(c, rotate(&s, 2.0, [0.5, 0.5]), 1.5);
            }),
            Box::new(move |c| {
                let from: Vec<Mob> = (0..6)
                    .map(|k| painted(rectangle(0.5, 0.5)).shift([k as f64 - 3.0, 0.0]))
                    .collect();
                for m in &from {
                    c.add(m);
                }
                let anims = from
                    .iter()
                    .enumerate()
                    .map(|(k, m)| {
                        let to = painted(circle(0.3)).shift([k as f64 - 3.0, 1.5]);
                        transform(m, &to).rate(Named::EaseOutBounce)
                    })
                    .collect();
                play(c, lagged_start(anims, 0.3).rate(Named::ThereAndBack), 2.0);
            }),
            Box::new(move |c| {
                let m = painted(rectangle(1.0, 1.0));
                c.add(&m);
                let a = painted(circle(0.5)).shift([2.0, 0.0]);
                let b = painted(rectangle(0.5, 2.0)).shift([-2.0, 1.0]);
                play(c, succession(vec![transform(&m, &a), transform(&m, &b)]), 2.0);
            }),
            Box::new(move |c| {
                let m = painted(
                    star(Count::fixed::<6>(), 1.0, None, 2.0, std::f64::consts::FRAC_PI_2).unwrap(),
                );
                play(c, fade_in(&m).shift([0.0, 1.0]), 1.0);
                play(c, fade_out(&m), 1.0);
            }),
            Box::new(move |c| {
                let m = painted(rectangle(2.0, 1.0));
                c.add(&m);
                let to = painted(circle(1.0)).shift([1.0, -1.0]);
                play(c, transform(&m, &to).rate(|t: f64| t * t * (3.0 - 2.0 * t) * t), 4.0);
            }),
            Box::new(move |c| {
                let (a, b) = (painted(rectangle(1.0, 1.0)), painted(circle(0.5)).shift([2.0, 0.0]));
                c.add(&a);
                c.add(&b);
                let anims = vec![
                    transform(&a, &painted(circle(0.4)).shift([-2.0, 1.0])).with_run_time(1.5),
                    rotate(&b, 1.0, [2.0, 0.0]).with_run_time(0.5),
                ];
                c.play(&here(), aula_stage::Play { anims, run_time: None }).unwrap();
            }),
        ];
        for (n, moves) in scenes.iter().enumerate() {
            println!("scene {n}");
            let (mut lines, mut kept) = both(&**moves);
            assert_same_frames(&mut lines, &mut kept);
            let (few, many) = (lines.bytes.len(), kept.bytes.len());
            assert!(few < many / 3, "scene {n}: {few} bytes, and {many} with every look");
        }
    }

    /// The path kinds (#901 step 4): `Create`, `Uncreate`, `Write`, `Unwrite`,
    /// `DrawBorderThenFill`, the passing flash of `Circumscribe` and of `Flash`, with lags and
    /// their rates. The frames are those of every look, and the scene is much smaller.
    #[test]
    fn the_path_kinds_draw_the_frames_of_every_look() {
        use aula_mobject::anim::{create, grow_arrow, uncreate, wait};
        use aula_mobject::effects::{
            CircumscribeOpts, Frame, circumscribe, draw_border_then_fill, flash, unwrite, write,
        };
        use aula_mobject::shapes::{ArrowOpts, arrow, circle, star};
        let painted = |m: Mob| {
            m.set_fill(Color::hex("#22AA88"), 0.8).set_stroke(Color::hex("#FFEE00"), 3.0, 1.0)
        };
        let row = move |n: usize| {
            Mob::group((0..n).map(|k| {
                let m = if k % 2 == 0 {
                    star(Count::fixed::<5>(), 0.4, None, 2.0, std::f64::consts::FRAC_PI_2).unwrap()
                } else {
                    circle(0.3)
                };
                painted(m).shift([k as f64 - n as f64 / 2.0, 0.0])
            }))
        };
        let scenes: [Box<dyn Fn(&mut aula_stage::Chapter)>; 6] = [
            Box::new(move |c| {
                let g = row(5);
                play(c, create(&g), 2.0);
                play(c, uncreate(&g), 1.5);
            }),
            // An arrow that grows (a morph), waits, and is undrawn: its shaft, then its tip.
            Box::new(move |c| {
                let a = arrow([-2.0, -1.0], [2.0, 1.0], ArrowOpts::default());
                play(c, grow_arrow(&a, None), 1.0);
                play(c, wait(), 1.0);
                play(c, uncreate(&a), 1.0);
            }),
            Box::new(move |c| {
                let g = row(16);
                play(c, write(&g, false), 2.0);
                play(c, unwrite(&g, true), 2.0);
            }),
            Box::new(move |c| {
                let g = row(3);
                play(c, draw_border_then_fill(&g, Some(4.0), Some(Color::hex("#FF0000"))), 2.0);
            }),
            Box::new(move |c| {
                let m = painted(
                    star(Count::fixed::<5>(), 1.0, None, 2.0, std::f64::consts::FRAC_PI_2).unwrap(),
                );
                c.add(&m);
                let o = CircumscribeOpts {
                    shape: Frame::Circle,
                    fade_in: false,
                    fade_out: false,
                    time_width: 0.3,
                    buff: 0.2,
                    color: Color::hex("#FFFF00"),
                    stroke_width: 4.0,
                };
                play(c, circumscribe(&m, o), 1.5);
            }),
            Box::new(move |c| {
                play(
                    c,
                    flash(
                        [1.0, 1.0],
                        0.3,
                        Count::fixed::<12>(),
                        0.5,
                        3.0,
                        Color::hex("#FFFFFF"),
                        1.0,
                    ),
                    1.0,
                );
            }),
        ];
        for (n, moves) in scenes.iter().enumerate() {
            println!("scene {n}");
            let (mut lines, mut kept) = both(&**moves);
            assert_same_frames(&mut lines, &mut kept);
            let (few, many) = (lines.bytes.len(), kept.bytes.len());
            assert!(few < many / 3, "scene {n}: {few} bytes, and {many} with every look");
        }
    }

    /// A text that morphs into a text whose glyphs have fewer contours (#901): each glyph pads
    /// its path with closed points, so its two ends have the same form and it is declared, and
    /// the same for the matching of shapes back. The frames are those of every look.
    #[test]
    fn a_text_morph_with_padded_contours_is_declared() {
        use aula_mobject::anim::{Mismatches, transform, transform_matching_shapes};
        let text = |s: &str| aula_mobject::text::text(s, 14.0, Color::hex("#FFFFFF")).unwrap();
        let (mut lines, mut kept) = both(|c| {
            let (first, back) = (text("abode dog"), text("abode dog"));
            c.add(&first);
            play(c, transform(&first, &text("climb kit")), 2.0);
            play(c, transform_matching_shapes(&first, &back, &[], Mismatches::Fade), 2.0);
        });
        assert_same_frames(&mut lines, &mut kept);
        let (few, many) = (lines.bytes.len(), kept.bytes.len());
        assert!(few < many / 3, "{few} bytes, and {many} with every look");
    }

    /// A declared leaf that another writer changes during the animation (here an updater of
    /// another object) is drawn as it is: the recording keeps its looks from that frame.
    #[test]
    fn a_declared_leaf_that_another_writer_changes_draws_as_it_is() {
        use aula_mobject::anim::transform;
        use aula_mobject::shapes::circle;
        let (mut lines, mut kept) = both(|c| {
            let m = rectangle(1.0, 1.0).set_fill(Color::hex("#00FF00"), 1.0);
            c.add(&m);
            let pusher = circle(0.1).set_fill(Color::hex("#FFFFFF"), 1.0).shift([3.0, 3.0]);
            let target = m.clone();
            pusher.add_updater(move |_| {
                target.shift([0.0, 0.02]);
            });
            c.add(&pusher);
            play(c, transform(&m, &circle(0.5).set_fill(Color::hex("#0000FF"), 1.0)), 1.0);
        });
        assert_same_frames(&mut lines, &mut kept);
    }

    /// #1148: dots that an updater moves faster and faster (a curve in time, as a stream whose
    /// speed a tracker animates) are drawn within the error of a point of every look: a step
    /// that is not a key is within `POINT_ERROR` of the line.
    #[test]
    fn a_position_that_speeds_up_draws_the_frames_of_every_look() {
        use aula_mobject::shapes::circle;
        let (mut lines, mut kept) = both(|c| {
            for k in 0..12 {
                let dot = circle(0.05).set_fill(Color::hex("#FFFFFF"), 1.0).shift([-6.0, 0.0]);
                let gain = 0.3 + 0.07 * k as f64;
                // The updater runs one time when it is added: it is then at speed 0.
                let speed = std::cell::Cell::new(-gain / 240.0);
                dot.add_updater(move |m| {
                    speed.set(speed.get() + gain / 240.0);
                    m.shift([speed.get() / 240.0, 0.0]);
                });
                c.add(&dot);
            }
            c.hold(&here(), Some(4.0)).unwrap();
        });
        let frames = frames(&lines);
        assert_eq!(lines.scene().seconds(), kept.scene().seconds());
        let mut most: f32 = 0.0;
        for k in 0..frames {
            let (a, b) = (drawn(&mut lines, k), drawn(&mut kept, k));
            assert_eq!(a.len(), b.len(), "frame {k}");
            for (x, y) in a.iter().zip(&b) {
                assert_eq!((x.0, &x.2), (y.0, &y.2), "frame {k}");
                most = x.3.iter().zip(&y.3).map(|(p, q)| (p - q).abs()).fold(most, f32::max);
            }
        }
        // The step that is not a key, and the outlines of each side rounded to 0.001 px.
        let error = (crate::keys::POINT_ERROR + 0.001) as f32;
        assert!(most <= error, "the outlines differ by {most} px");
        assert!(most > 0.0, "the scene keeps every key");
    }

    /// The keys of the segment of `s` that has the most, or none.
    fn most_keys(s: &Sampler) -> Vec<crate::binary::KeyRef> {
        let scene = s.scene();
        let mut most = Vec::new();
        for layer in (0..scene.layers()).map(|i| scene.layer(i)) {
            for seg in (layer.first..layer.first + layer.segments).map(|k| scene.segment(k)) {
                if seg.kind == kind::KEYS && scene.word(seg.data) as usize > most.len() {
                    most = (0..scene.word(seg.data)).map(|k| scene.key(seg.data, k)).collect();
                }
            }
        }
        most
    }

    /// An object goes to `[3, 1]` in `seconds`, and an updater draws a shape again with `draw`, from
    /// the centre of the object.
    fn followed(
        rate: aula_mobject::rate::Named,
        seconds: f64,
        draw: impl Fn([f64; 2]) -> Mob + Copy + 'static,
    ) -> (Sampler, Sampler) {
        both(|c| {
            let m = rectangle(1.0, 1.0).set_fill(Color::hex("#00FF00"), 1.0);
            c.add(&m);
            let target = m.clone();
            let shape = draw([0.0, 0.0]);
            shape.add_updater(move |shape| {
                shape.become_copy_of(&draw(target.get_center()));
            });
            c.add(&shape);
            let to = m.copy().shift([3.0, 1.0]);
            play(c, aula_mobject::anim::transform(&m, &to).rate(rate), seconds);
        })
    }

    /// A shape that code draws again beside an object has two keys, because the keys are on the
    /// speed curve of the play; when the curve turns back, they are on its time.
    #[test]
    fn a_shape_that_follows_an_object_has_two_keys() {
        use aula_mobject::rate::Named;
        let label = |at: [f64; 2]| {
            rectangle(0.5, 0.2).set_fill(Color::hex("#FF0000"), 1.0).move_to([at[0], at[1] + 1.0])
        };
        let plays = [
            (Named::Smooth, 1.0, 2..=2),
            (Named::Smooth, 8.0, 2..=2),
            (Named::ThereAndBack, 1.0, 3..=90),
        ];
        for (rate, seconds, keys) in plays {
            let (mut few, mut kept) = followed(rate, seconds, label);
            assert_same_frames(&mut few, &mut kept);
            let count = most_keys(&few).len();
            assert!(keys.contains(&count), "{rate:?}, {seconds} s: {count} keys");
        }
    }

    /// Where the number of points changes, the shape changes in one step: no line, and no shape
    /// between the two.
    #[test]
    fn a_shape_whose_points_change_changes_in_one_step() {
        use aula_mobject::shapes::star;
        let (mut few, mut kept) = followed(aula_mobject::rate::Named::Smooth, 1.0, |at| {
            let corners = if at[0] < 1.5 { Count::fixed::<5>() } else { Count::fixed::<6>() };
            let star = star(corners, 0.5, None, 2.0, std::f64::consts::FRAC_PI_2).unwrap();
            star.set_fill(Color::hex("#FF0000"), 1.0).move_to([at[0], at[1] + 1.0])
        });
        assert_same_frames(&mut few, &mut kept);
        let steps: Vec<bool> = most_keys(&few).iter().map(|key| key.step).collect();
        assert_eq!(steps, [false, true, false, false], "a line, a step, and a line");
    }

    /// Two animations of one object in one play, and nested groups: a lagged start of a
    /// succession and of a lagged start. The frames are those of every look.
    #[test]
    fn shared_objects_and_nested_groups_draw_the_frames_of_every_look() {
        use aula_mobject::anim::{lagged_start, succession, transform};
        use aula_mobject::motion::rotate;
        use aula_mobject::shapes::{circle, star};
        let painted = |m: Mob| {
            m.set_fill(Color::hex("#22AAFF"), 0.6).set_stroke(Color::hex("#FFFFFF"), 2.0, 1.0)
        };
        let scenes: [Box<dyn Fn(&mut aula_stage::Chapter)>; 3] = [
            Box::new(move |c| {
                let m = painted(rectangle(1.0, 2.0));
                c.add(&m);
                let to = painted(
                    star(Count::fixed::<5>(), 1.0, None, 2.0, std::f64::consts::FRAC_PI_2).unwrap(),
                )
                .shift([1.0, 0.0]);
                let anims = vec![transform(&m, &to), rotate(&m, 1.0, [0.0, 0.0])];
                c.play(&here(), aula_stage::Play { anims, run_time: Some(1.0) }).unwrap();
            }),
            Box::new(move |c| {
                let ms: Vec<Mob> = (0..4)
                    .map(|k| painted(rectangle(0.6, 0.6)).shift([k as f64 - 2.0, -1.0]))
                    .collect();
                for m in &ms {
                    c.add(m);
                }
                let to = |k: usize, y: f64| painted(circle(0.3)).shift([k as f64 - 2.0, y]);
                let first = succession(vec![
                    transform(&ms[0], &to(0, 1.0)),
                    transform(&ms[0], &to(0, 2.0)),
                ]);
                let inner =
                    lagged_start((1..4).map(|k| transform(&ms[k], &to(k, 1.5))).collect(), 0.4);
                play(c, lagged_start(vec![first, inner], 0.5), 2.0);
            }),
            // A leaf that is twice in the family of the group that turns and fades out.
            Box::new(move |c| {
                let leaf = painted(rectangle(0.5, 0.5));
                let tile = Mob::group([painted(rectangle(1.0, 1.0)), leaf.clone()]);
                let all = Mob::group([tile, leaf]);
                c.add(&all);
                play(c, rotate(&all, 1.0, [0.0, 0.0]), 1.0);
                play(c, aula_mobject::anim::fade_out(&all), 1.0);
            }),
        ];
        for (n, moves) in scenes.iter().enumerate() {
            println!("scene {n}");
            let (mut lines, mut kept) = both(&**moves);
            assert_same_frames(&mut lines, &mut kept);
        }
    }

    /// Each built-in rate draws the frames of every look.
    #[test]
    fn each_built_in_rate_draws_the_frames_of_every_look() {
        use aula_mobject::anim::transform;
        use aula_mobject::rate::Named;
        use aula_mobject::shapes::circle;
        let (mut lines, mut kept) = both(|c| {
            let m = rectangle(1.0, 1.0).set_fill(Color::hex("#FF0000"), 1.0);
            c.add(&m);
            for (k, rate) in Named::ALL.iter().enumerate() {
                let x = if k % 2 == 0 { 2.0 } else { -2.0 };
                let to = circle(0.5).set_fill(Color::hex("#00FF00"), 0.5).shift([x, 0.5]);
                play(c, transform(&m, &to).rate(*rate), 0.5);
            }
        });
        assert_same_frames(&mut lines, &mut kept);
    }

    /// A shape shows when `start <= time < stop`, also when the caller computes the time of its start
    /// or of its stop with a float error. The layer starts and stops between two frames of 1/60 second.
    #[test]
    fn a_shape_shows_from_its_start_to_just_before_its_stop() {
        let mut r = Recording::default();
        r.frame(&[]);
        r.frame(&[rectangle(1.0, 1.0).set_fill(Color::hex("#FF0000"), 1.0)]);
        r.frame(&[]);
        let mut scene = r.scene([0.0; 3]);
        assert_eq!((scene.layers[0].start, scene.layers[0].stop), (at(1), at(2)));
        (scene.seconds, scene.layers[0].start, scene.layers[0].stop) = (3.0, 1.2345, 2.0);
        let mut s = Sampler::new(scene.to_bytes()).unwrap();
        let mut shows = |t: f64| !fills(s.frame(t, t, Behind::World)).is_empty();
        let error = 1e-12;
        for (t, shown) in
            [(0.5, false), (1.2344, false), (1.2345, true), (1.9999, true), (2.0, false)]
        {
            assert_eq!(shows(t), shown, "{t} s");
            assert_eq!(shows(t - error), shown, "just before {t} s");
            assert_eq!(shows(t + error), shown, "just after {t} s");
        }
    }

    /// A scene of 1 000 layers that each show for 10 frames: the commands of a frame name only
    /// the layers of that frame, and frames sampled in reverse order equal frames sampled in
    /// order.
    #[test]
    fn a_frame_draws_only_its_layers_in_any_order_of_frames() {
        use crate::scene::{Content, Kind, Layer, Path, Placed, Scene, Segment, Shape};
        let square = vec![Path {
            closed: true,
            points: vec![[0.0, 0.0], [4.0, 0.0], [4.0, 0.0], [4.0, 0.0], [4.0, 4.0], [4.0, 4.0]],
        }];
        let layers = 1000u32;
        let layer = |i: u32| Layer {
            start: at(i),
            stop: at(i + 10),
            space: Space::World,
            parent: None,
            content: Content::Shape(Shape {
                segments: vec![Segment {
                    from: f64::NEG_INFINITY,
                    kind: Kind::Hold {
                        outline: Placed { outline: 0, at: [(i % 200) as f32, (i / 200) as f32] },
                        paint: [i as f32 / layers as f32, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0],
                    },
                }],
                cap: 1,
                join: 1,
            }),
        };
        let scene = Scene {
            width: 854,
            height: 480,
            seconds: at(layers + 10),
            background: [0.0; 3],
            ambient_motion: vec![],
            camera_frame: vec![],
            zoomed_frame: vec![],
            end_fade: 0.0,
            layers: (0..layers).map(layer).collect(),
            outlines: vec![square],
            clocks: vec![],
            rates: vec![],
            pictures: vec![],
        };
        let mut s = Sampler::new(scene.to_bytes()).unwrap();
        let frames = frames(&s);
        let names = |s: &mut Sampler, k: u32| -> Vec<u32> {
            fills(s.frame(at(k), at(k), Behind::World))
                .iter()
                .map(|c| (c.color[0] * layers as f32).round() as u32)
                .collect()
        };
        let forward: Vec<Vec<u32>> = (0..frames).map(|k| names(&mut s, k)).collect();
        for (k, drawn) in forward.iter().enumerate() {
            let k = k as u32;
            let shows: Vec<u32> = (k.saturating_sub(9)..=k.min(layers - 1)).collect();
            assert_eq!(drawn, &shows, "frame {k}");
        }
        let mut s = Sampler::new(scene.to_bytes()).unwrap();
        for k in (0..frames).rev() {
            assert_eq!(names(&mut s, k), forward[k as usize], "frame {k} in reverse");
        }
    }
}
