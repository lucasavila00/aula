//! The frames of a scene on the CPU: the sampler of `aula-scene` gives the commands of a frame,
//! and vello_cpu draws them.
//!
//! [`Player::png`] renders any single frame directly, as a PNG file, [`Player::still`] as a review
//! still with the guide of the safe area, and [`Player::rgba`] as raw pixels at another size, for a
//! video. CPU rendering is the reference: the same scene renders the same pixels on every run.
//!
//! The curves are Cairo's chords (as Manim's camera draws them), and a stroke is its outline merged
//! into one shape with the non-zero rule, as Cairo fills it. A path that is a key of the scene is the
//! same on each frame that shows the key: its chords and its stroke outline are kept while the
//! frames use them, so a frame that shows only keys that the frame before it showed does not
//! allocate.

use std::collections::HashMap;

use aula_scene::sample::op;
use aula_scene::{Behind, Sampler, SceneView};
use i_overlay::core::fill_rule::FillRule;
use i_overlay::float::simplify::SimplifyShape;
use vello_cpu::kurbo::{
    self, Affine, BezPath, Cap, Join, PathEl, Point, Shape, Stroke, StrokeOpts,
};
use vello_cpu::peniko::Fill;
use vello_cpu::{Pixmap, RasterizerSettings, RenderContext, Resources, TargetInit};

use crate::effects::{Area, Effects, What};
use crate::embed::{self, ClipPicture};
use crate::picture::Pictures;

/// How far a chord may leave its curve, in pixels: Cairo's default tolerance, which Manim's
/// camera keeps.
const CHORD: f64 = 0.1;

/// How far the lines of round joins and caps may leave their arcs, in pixels.
const ARC: f64 = 0.025;

/// The steps of the scale of a kept path: 64 in each doubling. A path keeps its chords while the
/// scale of its transform stays in one step (the ambient motion changes it a little on each frame).
const STEPS: f64 = 64.0;

/// Pixels per unit of `transform`.
fn scale(transform: Affine) -> f64 {
    transform.determinant().abs().sqrt().max(1e-9)
}

/// The step of `scale`, and the scale of that step.
fn step(scale: f64) -> (i32, f64) {
    let k = (scale.log2() * STEPS).round() as i32;
    (k, (f64::from(k) / STEPS).exp2())
}

/// The largest distance (squared) of the handles `b` and `c` from the chord `a`–`d`
/// (`_cairo_spline_error_squared`).
fn chord_error(a: Point, b: Point, c: Point, d: Point) -> f64 {
    let chord = d - a;
    let v = chord.hypot2();
    let off = |p: Point| {
        let q = p - a;
        let u = q.dot(chord);
        let r = if v == 0.0 || u <= 0.0 {
            q
        } else if u >= v {
            q - chord
        } else {
            q - chord * (u / v)
        };
        r.hypot2()
    };
    off(b).max(off(c))
}

/// Appends the chords of the cubic `a b c d` that Cairo draws, within `tolerance2` (squared).
fn split(a: Point, b: Point, c: Point, d: Point, tolerance2: f64, depth: u32, out: &mut BezPath) {
    let error = chord_error(a, b, c, d);
    if depth == 0 || error.is_nan() || error < tolerance2 {
        out.line_to(d);
        return;
    }
    let (ab, bc, cd) = (a.midpoint(b), b.midpoint(c), c.midpoint(d));
    let (abc, bcd) = (ab.midpoint(bc), bc.midpoint(cd));
    let m = abc.midpoint(bcd);
    split(a, ab, abc, m, tolerance2, depth - 1, out);
    split(m, bcd, cd, d, tolerance2, depth - 1, out);
}

/// The outline that starts at word `at` (the form of `aula_scene::binary`), as chords within
/// `tolerance` pixels of its curves, into `out`; `closed` gives each path its closing line.
fn chords(word: &impl Fn(u32) -> u32, at: u32, tolerance: f64, out: &mut BezPath) {
    out.truncate(0);
    let tolerance2 = tolerance * tolerance;
    let point = |k: u32| {
        Point::new(f64::from(f32::from_bits(word(k))), f64::from(f32::from_bits(word(k + 1))))
    };
    let paths = word(at);
    let mut i = at + 1;
    for _ in 0..paths {
        let (points, closed) = (word(i), word(i + 1) != 0);
        i += 2;
        if points > 0 {
            let mut last = point(i);
            out.move_to(last);
            let mut k = 1;
            while k + 2 < points {
                let (b, c, d) = (point(i + 2 * k), point(i + 2 * k + 2), point(i + 2 * k + 4));
                split(last, b, c, d, tolerance2, 24, out);
                last = d;
                k += 3;
            }
            if closed {
                out.close_path();
            }
        }
        i += 2 * points;
    }
}

/// The outline of the chords `path` stroked with `stroke`, as straight lines that do not overlap.
///
/// Where the outline crosses itself (the inner side of a join), vello_cpu would add the coverage of
/// both layers and draw the pixels too bright, so the outline is first merged into one shape with
/// the non-zero rule, as Cairo fills it.
fn outline(path: &BezPath, stroke: &Stroke, tolerance: f64) -> BezPath {
    let expanded = kurbo::stroke(path.iter(), stroke, &StrokeOpts::default(), tolerance);
    let mut contours: Vec<Vec<[f64; 2]>> = Vec::new();
    kurbo::flatten(expanded.iter(), tolerance, |el| match el {
        PathEl::MoveTo(p) => contours.push(vec![[p.x, p.y]]),
        PathEl::LineTo(p) => {
            if let Some(c) = contours.last_mut() {
                c.push([p.x, p.y]);
            }
        }
        _ => {}
    });
    let mut out = BezPath::new();
    for shape in contours.simplify_shape(FillRule::NonZero) {
        for contour in shape {
            let mut points = contour.iter().map(|p| Point::new(p[0], p[1]));
            let Some(first) = points.next() else { continue };
            out.move_to(first);
            points.for_each(|p| out.line_to(p));
            out.close_path();
        }
    }
    out
}

/// The paths kept for one key of the scene: its chords and its stroke outline, each for the
/// step of scale (and the stroke) it was made for.
#[derive(Default)]
struct Kept {
    /// The frame that used it last.
    used: u64,
    fill: Option<(i32, BezPath)>,
    stroke: Option<([u32; 3], BezPath)>,
}

/// The paths of a frame: the kept paths of the keys, and the buffers of the paths between keys.
#[derive(Default)]
struct Paths {
    /// By the path id, and true for a path in the zoomed display: it shows a key a second time, at another scale.
    kept: HashMap<(u32, bool), Kept>,
    /// The number of the frame that draws now.
    frame: u64,
    chords: BezPath,
}

/// A review still: the pixels of a frame, with its guides and what it shows of a clip.
pub struct ReviewStill(pub(crate) Pixmap);

impl ReviewStill {
    /// The PNG file of the still.
    pub fn png(self) -> Vec<u8> {
        crate::encode::png(self.0)
    }
}

/// A parsed scene, ready to render frames.
pub struct Player {
    sampler: Sampler,
    pictures: Pictures,
    paths: Paths,
    effects: Effects,
    resources: Resources,
    context: RenderContext,
    pixmap: Pixmap,
    /// The context and the pixels of [`Player::rgba`], made for its first size.
    sized: Option<(RenderContext, Pixmap)>,
}

impl Player {
    /// The player of a scene buffer. `file` gives the file of a picture from its name, the SHA-256
    /// of its bytes in lowercase hexadecimal. The error is the one of `file`, or it says why the
    /// buffer is not a scene, or which picture does not decode.
    pub fn load<E: From<String>>(
        bytes: Vec<u8>,
        file: impl Fn(&str) -> Result<Vec<u8>, E>,
    ) -> Result<Player, E> {
        let sampler = Sampler::new(bytes)?;
        let scene = sampler.scene();
        let pictures = Pictures::load(&scene, file)?;
        let (w, h) = (scene.width() as u16, scene.height() as u16);
        Ok(Player {
            sampler,
            pictures,
            paths: Paths::default(),
            effects: Effects::default(),
            resources: Resources::new(),
            context: RenderContext::new(w, h),
            pixmap: Pixmap::new(w, h),
            sized: None,
        })
    }

    /// The player of `scene`, with the pictures that it has.
    #[cfg(test)]
    pub(crate) fn of(scene: &aula_scene::Scene) -> Result<Player, String> {
        Player::load(scene.to_bytes(), |name| {
            let picture = scene.pictures.iter().find(|picture| picture.name() == name);
            picture.map(|p| p.file.bytes.clone()).ok_or_else(|| format!("no picture {name}"))
        })
    }

    /// The scene.
    #[cfg(test)]
    pub(crate) fn scene(&self) -> aula_scene::SceneView<'_> {
        self.sampler.scene()
    }

    /// The pictures and their textures.
    #[cfg(test)]
    pub(crate) fn pictures(&self) -> &Pictures {
        &self.pictures
    }

    /// Number of frames.
    #[cfg(test)]
    pub(crate) fn frames(&self) -> usize {
        self.sampler.scene().frames()
    }

    /// Renders frame `frame` and returns its RGBA pixels (opaque: the scene clears the frame).
    pub(crate) fn frame(&mut self, frame: u32) -> &[u8] {
        let Player { sampler, pictures, paths, effects, resources, context, pixmap, .. } = self;
        draw(
            sampler,
            pictures,
            (paths, effects),
            resources,
            (frame, Behind::World),
            Affine::IDENTITY,
            (context, pixmap),
            false,
            |_| {},
        )
    }

    /// Renders frame `frame` at `width`×`height` pixels and returns its RGBA pixels: the
    /// picture is scaled to `height`, from the top left corner. A wider picture is cut at the
    /// right edge (854×480 at 720 pixels is 1281 pixels wide). `over` (commands and their
    /// outlines, each FILL with path id 0, such as a caption of the engine) is drawn over it. The
    /// pixels have straight alpha, which ffmpeg takes: with [`Behind::Clip`] they are transparent
    /// where the clip shows.
    pub fn rgba(
        &mut self,
        frame: u32,
        width: u16,
        height: u16,
        over: Option<(&[u32], &[u32])>,
        behind: Behind,
    ) -> &[u8] {
        if self.sized.as_ref().is_none_or(|(_, p)| p.width() != width || p.height() != height) {
            self.sized = Some((RenderContext::new(width, height), Pixmap::new(width, height)));
        }
        let scale = f64::from(height) / f64::from(self.sampler.scene().height());
        let Player { sampler, pictures, paths, effects, resources, sized, .. } = self;
        let Some((context, pixmap)) = sized else { unreachable!("made above") };
        draw(
            sampler,
            pictures,
            (paths, effects),
            resources,
            (frame, behind),
            Affine::scale(scale),
            (context, pixmap),
            false,
            |context| {
                if let Some((c, geometry)) = over {
                    fill_over(context, c, geometry, Affine::scale(scale));
                }
            },
        );
        if behind == Behind::Clip {
            straight_alpha(pixmap.data_as_u8_slice_mut());
        }
        pixmap.data_as_u8_slice()
    }

    /// Renders frame `frame` as a PNG file.
    pub fn png(&mut self, frame: u32) -> Vec<u8> {
        self.frame(frame);
        crate::encode::png(self.pixmap.clone())
    }

    /// Renders frame `frame` at `width`×`height` pixels as a PNG file: the pixels of [`Player::rgba`].
    pub fn sized_png(&mut self, frame: u32, width: u16, height: u16) -> Vec<u8> {
        self.rgba(frame, width, height, None, Behind::World);
        let Some((_, pixmap)) = &self.sized else { unreachable!("made above") };
        crate::encode::png(pixmap.clone())
    }

    /// Renders frame `frame` as a review still: the picture of [`Player::png`], with (when
    /// `guides`) the safe area ([`aula_mobject::SAFE_AREA`]) drawn over it as a thin
    /// dashed line, with its bottom edge at the top of the notice band, always reserved, and the
    /// top of the caption band as a second amber dashed line. Without `guides` it is the frame as
    /// the player and the export show it. With `clip`, its picture or its card shows in place of the
    /// world, below screen space.
    ///
    /// # Errors
    ///
    /// The picture of `clip` does not decode.
    pub fn still(
        &mut self,
        frame: u32,
        guides: bool,
        clip: Option<&ClipPicture<'_>>,
    ) -> Result<ReviewStill, String> {
        let (w, h) = (f64::from(self.pixmap.width()), f64::from(self.pixmap.height()));
        let Player { sampler, pictures, paths, effects, resources, context, pixmap, .. } = self;
        if let Some(clip) = clip {
            embed::draw(clip, sampler.scene().background(), (context, pixmap), resources)?;
        }
        let behind = if clip.is_some() { Behind::Clip } else { Behind::World };
        draw(
            sampler,
            pictures,
            (paths, effects),
            resources,
            (frame, behind),
            Affine::IDENTITY,
            (context, pixmap),
            clip.is_some(),
            |c| {
                if guides {
                    guide(c, w, h);
                }
            },
        );
        Ok(ReviewStill(self.pixmap.clone()))
    }
}

/// Divides the colours of `pixels` by their alpha.
fn straight_alpha(pixels: &mut [u8]) {
    for pixel in pixels.as_chunks_mut::<4>().0 {
        let alpha = u32::from(pixel[3]);
        if alpha != 0 && alpha != 255 {
            for color in &mut pixel[..3] {
                *color = ((u32::from(*color) * 255 + alpha / 2) / alpha).min(255) as u8;
            }
        }
    }
}

/// The colour of the guide of the safe area: a light blue, half transparent.
const GUIDE: [f32; 4] = [0.45, 0.7, 1.0, 0.55];

/// The colour of the guide of the caption band: amber.
const CAPTION_GUIDE: [f32; 4] = [1.0, 0.72, 0.2, 0.85];

/// Draws the edge of the safe area as a dashed line, 1 pixel wide, on a picture of `w`×`h`
/// pixels of the whole frame. The bottom edge is the top of the notice band
/// ([`aula_mobject::NOTICE_BAND`]). It also draws the top of the caption band
/// ([`aula_mobject::CAPTION_BAND`], y −2) as a second dashed horizontal line, from the left edge
/// to the right edge of the safe-area guide, in amber.
fn guide(context: &mut RenderContext, w: f64, h: f64) {
    let [hx, hy] = aula_mobject::SAFE_AREA.half();
    let per_unit = w / aula_mobject::FRAME_WIDTH;
    let (left, right) = (w / 2.0 - hx * per_unit, w / 2.0 + hx * per_unit);
    let (top, bottom) =
        (h / 2.0 - hy * per_unit, h / 2.0 + (hy - aula_mobject::NOTICE_BAND) * per_unit);
    let (dash, gap) = (6.0, 4.0);
    let mut path = BezPath::new();
    let mut segment = |x0: f64, y0: f64, x1: f64, y1: f64| {
        path.extend(kurbo::Rect::new(x0, y0, x1, y1).path_elements(0.1));
    };
    let mut x = left;
    while x < right {
        let end = (x + dash).min(right);
        segment(x, top - 0.5, end, top + 0.5);
        segment(x, bottom - 0.5, end, bottom + 0.5);
        x += dash + gap;
    }
    let mut y = top;
    while y < bottom {
        let end = (y + dash).min(bottom);
        segment(left - 0.5, y, left + 0.5, end);
        segment(right - 0.5, y, right + 0.5, end);
        y += dash + gap;
    }
    context.set_transform(Affine::IDENTITY);
    context.set_paint(vello_cpu::color::AlphaColor::<vello_cpu::color::Srgb>::new(GUIDE));
    context.set_fill_rule(Fill::NonZero);
    context.fill_path(&path);
    // The top of the caption band: y −2, edge to edge of the safe-area guide, in amber.
    let caption_y = h / 2.0 + aula_mobject::CAPTION_BAND * per_unit;
    let mut caption = BezPath::new();
    let mut x = left;
    while x < right {
        let end = (x + dash).min(right);
        caption
            .extend(kurbo::Rect::new(x, caption_y - 0.5, end, caption_y + 0.5).path_elements(0.1));
        x += dash + gap;
    }
    context.set_paint(vello_cpu::color::AlphaColor::<vello_cpu::color::Srgb>::new(CAPTION_GUIDE));
    context.fill_path(&caption);
}

/// The stroke of the words of a stroke command: its width, and `cap | join << 8`.
fn stroke_of(width: f64, ends: u32) -> Stroke {
    let cap = match ends & 0xFF {
        2 => Cap::Round,
        3 => Cap::Square,
        _ => Cap::Butt,
    };
    let join = match ends >> 8 {
        2 => Join::Round,
        3 => Join::Bevel,
        _ => Join::Miter,
    };
    Stroke::new(width).with_caps(cap).with_join(join).with_miter_limit(10.0)
}

/// Draws the FILL commands `c` (each with path id 0: an outline of `geometry`) with
/// `transform`, as `draw` draws those of a frame.
fn fill_over(context: &mut RenderContext, c: &[u32], geometry: &[u32], transform: Affine) {
    let f = |k: usize| f64::from(f32::from_bits(c[k]));
    let mut path = BezPath::new();
    for i in (0..c.len()).step_by(13) {
        assert_eq!((c[i], c[i + 1]), (op::FILL, 0), "an overlay has only fills of its outlines");
        let m =
            transform * Affine::new([f(i + 3), f(i + 4), f(i + 5), f(i + 6), f(i + 7), f(i + 8)]);
        chords(&|k| geometry[k as usize], c[i + 2], CHORD / scale(m), &mut path);
        context.set_transform(m);
        context.set_paint(vello_cpu::color::AlphaColor::<vello_cpu::color::Srgb>::new(
            [f(i + 9), f(i + 10), f(i + 11), f(i + 12)].map(|x| x as f32),
        ));
        context.fill_path(&path);
    }
}

/// Puts what `context` has on `pixmap`: over the pixels that are there when `drawn`, else on none. The
/// context is then empty.
pub(crate) fn put(
    context: &mut RenderContext,
    pixmap: &mut Pixmap,
    resources: &mut Resources,
    drawn: bool,
) {
    context.flush();
    let target_init =
        if drawn { TargetInit::SrcOver } else { RasterizerSettings::default().target_init };
    let settings = RasterizerSettings { target_init, ..RasterizerSettings::default() };
    context.render_with(&mut *pixmap, resources, settings);
    context.reset();
    context.set_fill_rule(Fill::NonZero);
}

/// Draws frame `frame` of the scene of `sampler` with `transform` into `pixmap`, then `over` on
/// top; its RGBA pixels. It goes over the pixels that are there when `drawn`: those of a clip.
fn draw<'a>(
    sampler: &mut Sampler,
    pictures: &mut Pictures,
    (paths, effects): (&mut Paths, &mut Effects),
    resources: &mut Resources,
    (frame, behind): (u32, Behind),
    transform: Affine,
    (context, pixmap): (&mut RenderContext, &'a mut Pixmap),
    mut drawn: bool,
    over: impl FnOnce(&mut RenderContext),
) -> &'a [u8] {
    pictures.prepare(&sampler.scene(), scale(transform));
    sampler.nth_frame(frame, behind);
    let scene: SceneView = sampler.scene();
    let commands = sampler.last();
    let (c, geometry) = (commands.commands, commands.geometry);
    let f = |k: usize| f64::from(f32::from_bits(c[k]));
    let affine = |k: usize| {
        transform * Affine::new([f(k), f(k + 1), f(k + 2), f(k + 3), f(k + 4), f(k + 5)])
    };
    let color = |k: usize| {
        vello_cpu::color::AlphaColor::<vello_cpu::color::Srgb>::new(
            [f(k), f(k + 1), f(k + 2), f(k + 3)].map(|x| x as f32),
        )
    };
    paths.frame += 1;
    let now = paths.frame;
    context.reset();
    context.set_fill_rule(Fill::NonZero);
    let mut i = 0;
    let mut clipped = false;
    while i < c.len() {
        match c[i] {
            op::AREA => {
                put(context, pixmap, resources, drawn);
                drawn = true;
                let (width, height) = (usize::from(pixmap.width()), usize::from(pixmap.height()));
                let pixels = pixmap.data_as_u8_slice_mut().as_chunks_mut::<4>().0;
                let mut first = i;
                while c[first] == op::AREA {
                    first += op::AREA_WORDS as usize;
                }
                let blur =
                    if c[first] == op::FOCUS { f(first + 1) * scale(transform) } else { 0.0 };
                effects.start(width, height, f64::from(scene.height()) * scale(transform), blur);
                // The focus is before the light. A light with no focus goes directly on the picture.
                let mut blurred = false;
                while c.get(i) == Some(&op::AREA) {
                    let mut areas: Vec<Area> = Vec::new();
                    while c[i] == op::AREA {
                        let m = affine(i + 3);
                        let (id, at) = (c[i + 1], c[i + 2]);
                        let word =
                            |k: u32| if id == 0 { geometry[k as usize] } else { scene.word(k) };
                        let mut path = BezPath::new();
                        chords(&word, at, CHORD / scale(m), &mut path);
                        let soft_edge = f(i + 9) * scale(transform);
                        areas.push(Area { path, transform: m, soft_edge, share: f(i + 10) });
                        i += op::AREA_WORDS as usize;
                    }
                    effects.soft_mask(&areas, resources);
                    if c[i] == op::FOCUS {
                        let size = f(i + 1) * scale(transform);
                        effects.blur(pixels, size);
                        effects.mix(&What::Blur, effects.blur_share(size));
                        blurred = true;
                        i += op::FOCUS_WORDS as usize;
                    } else {
                        let color = [1, 2, 3].map(|k| (f(i + k) * 255.0).round() as u8);
                        if blurred {
                            effects.mix(&What::Color(color), f(i + 4));
                        } else {
                            effects.light(pixels, color, f(i + 4));
                        }
                        i += op::LIGHT_WORDS as usize;
                    }
                }
                if blurred {
                    effects.lay(pixels);
                }
            }
            op::CLEAR => {
                let (w, h) = (f64::from(scene.width()), f64::from(scene.height()));
                context.set_transform(transform);
                context.set_paint(vello_cpu::color::AlphaColor::<vello_cpu::color::Srgb>::new(
                    [f(i + 1), f(i + 2), f(i + 3), 1.0].map(|x| x as f32),
                ));
                context.fill_rect(&kurbo::Rect::new(0.0, 0.0, w, h));
                i += 4;
            }
            // `put` makes the pixels transparent, or leaves those of the clip.
            op::EMPTY => i += op::EMPTY_WORDS as usize,
            op::FILL | op::STROKE => {
                let (id, at) = (c[i + 1], c[i + 2]);
                let m = affine(i + 3);
                let (key, s) = step(scale(m));
                let stroke = (c[i] == op::STROKE).then(|| (f(i + 13), c[i + 14]));
                let tolerance = CHORD / if id == 0 { scale(m) } else { s };
                let path: &BezPath = if id == 0 {
                    chords(&|k| geometry[k as usize], at, tolerance, &mut paths.chords);
                    if let Some((width, ends)) = stroke {
                        paths.chords =
                            outline(&paths.chords, &stroke_of(width, ends), ARC / scale(m));
                    }
                    &paths.chords
                } else {
                    let kept = paths.kept.entry((id, clipped)).or_default();
                    kept.used = now;
                    let word = |k: u32| scene.word(k);
                    match stroke {
                        None => {
                            if kept.fill.as_ref().is_none_or(|(k, _)| *k != key) {
                                let mut out = kept.fill.take().map(|(_, p)| p).unwrap_or_default();
                                chords(&word, at, tolerance, &mut out);
                                kept.fill = Some((key, out));
                            }
                            &kept.fill.as_ref().expect("made above").1
                        }
                        Some((width, ends)) => {
                            let wanted = [key as u32, (width as f32).to_bits(), ends];
                            if kept.stroke.as_ref().is_none_or(|(k, _)| *k != wanted) {
                                chords(&word, at, tolerance, &mut paths.chords);
                                let out = outline(&paths.chords, &stroke_of(width, ends), ARC / s);
                                kept.stroke = Some((wanted, out));
                            }
                            &kept.stroke.as_ref().expect("made above").1
                        }
                    }
                };
                context.set_transform(m);
                context.set_paint(color(i + 9));
                context.fill_path(path);
                i += if c[i] == op::FILL { 13 } else { 15 };
            }
            op::PICTURE => {
                pictures.draw(context, c[i + 1] as usize, affine(i + 2), f(i + 8));
                i += 9;
            }
            op::CLIP => {
                let (id, at, m) = (c[i + 1], c[i + 2], affine(i + 3));
                let word = |k: u32| if id == 0 { geometry[k as usize] } else { scene.word(k) };
                chords(&word, at, CHORD / scale(m), &mut paths.chords);
                context.set_transform(m);
                context.push_clip_path(&paths.chords);
                clipped = true;
                i += op::CLIP_WORDS as usize;
            }
            op::UNCLIP => {
                context.pop_clip();
                clipped = false;
                i += op::UNCLIP_WORDS as usize;
            }
            other => unreachable!("the sampler writes no op {other}"),
        }
    }
    paths.kept.retain(|_, kept| kept.used == now);
    over(context);
    put(context, pixmap, resources, drawn);
    pixmap.data_as_u8_slice()
}

#[cfg(test)]
mod tests {
    use std::cell::RefCell;
    use std::f64::consts::FRAC_PI_2;
    use std::rc::Rc;

    use aula_mobject::Color;
    use aula_mobject::shapes::{arc, rectangle};
    use aula_scene::scene::{
        Content, Kind, Layer, Placed, RateClock, Scene, Segment, ShapeKey, ShapeLayer, Space, TIME,
        Timing,
    };
    use aula_scene::{Recorder, Recording};
    use aula_stage::FrameSink;
    use aula_timing::FPS;
    use vello_cpu::kurbo::{BezPath, PathEl};

    use super::{Behind, Player, chords};

    fn load(recording: &Recording) -> Player {
        Player::of(&recording.scene([0.0, 0.0, 0.0])).unwrap()
    }

    /// 120 frames of a white bar (in screen space) and a red box (the content), with the ambient
    /// motion `keys` (none: no ambient motion).
    fn ambient_motion_scene(keys: &[aula_stage::ambient_motion::Key]) -> Player {
        let recording = Rc::new(RefCell::new(Recording::default()));
        let mut sink = Recorder(recording.clone());
        let bar = rectangle(3.0, 0.4).set_fill(Color::hex("#FFFFFF"), 1.0).shift([-5.0, 3.4]);
        let box_ = rectangle(2.0, 1.0).set_fill(Color::hex("#FF0000"), 1.0);
        let ids: Vec<usize> = bar.family().iter().map(|m| m.id()).collect();
        sink.fixed_in_frame(&ids);
        for at in 0..120 {
            sink.frame(&[bar.clone(), box_.clone()], Some(f64::from(at)));
        }
        if !keys.is_empty() {
            sink.ambient_motion(keys);
        }
        load(&recording.borrow())
    }

    /// Manim's `Arc(radius=1, angle=PI / 2)` has 8 cubics. Cairo draws each one as 2 chords: the
    /// handles of each half are 0.0965 px from its chord, within its tolerance of 0.1 px. With
    /// points rounded to 0.01 px, 2 halves went past 0.1 and the renderer drew 18 chords (#470).
    #[test]
    fn the_chords_of_an_arc_are_cairos() {
        let mut recording = Recording::default();
        recording.frame(&[arc(1.0, 0.0, FRAC_PI_2, aula_mobject::shapes::ARC_COMPONENTS)]);
        let bytes = recording.scene([0.0; 3]).to_bytes();
        let scene = aula_scene::SceneView::new(&bytes).unwrap();
        let hold = scene.segment(scene.layer(0).first);
        let outline = scene.outline(scene.word(hold.data));
        let mut path = BezPath::new();
        chords(&|k| scene.word(k), outline, super::CHORD, &mut path);
        let lines = path.elements().iter().filter(|el| matches!(el, PathEl::LineTo(_))).count();
        assert_eq!(lines, 16);
    }

    /// A review still (#775) is the frame with the edge of the safe area drawn on it: the pixels
    /// on its edge change, and the pixels away from it do not. A still without the guide
    /// (#1308) is the frame itself, pixel for pixel.
    #[test]
    fn a_review_still_draws_the_edge_of_the_safe_area() {
        let mut player = ambient_motion_scene(&[]);
        let png =
            |bytes: Vec<u8>| vello_cpu::Pixmap::from_png(std::io::Cursor::new(bytes)).unwrap();
        let frame = png(player.png(10));
        let still = player.still(10, true, None).unwrap().0;
        let clean = player.still(10, false, None).unwrap().0;
        assert_eq!(clean.data_as_u8_slice(), frame.data_as_u8_slice());
        let (w, h) = (frame.width() as usize, frame.height() as usize);
        let at = |p: &vello_cpu::Pixmap, x: usize, y: usize| {
            p.data_as_u8_slice()[(y * w + x) * 4..(y * w + x) * 4 + 3].to_vec()
        };
        let [hx, hy] = aula_mobject::SAFE_AREA.half();
        let per_unit = w as f64 / aula_mobject::FRAME_WIDTH;
        let left = (w as f64 / 2.0 - hx * per_unit).floor() as usize;
        let top = (h as f64 / 2.0 - hy * per_unit).floor() as usize;
        assert_ne!(at(&still, left + 2, top), at(&frame, left + 2, top));
        assert_ne!(at(&still, left, top + 2), at(&frame, left, top + 2));
        assert_eq!(at(&still, w / 2, h / 2), at(&frame, w / 2, h / 2));
        assert_eq!(at(&still, 1, 1), at(&frame, 1, 1));
        // The bottom edge of the guide is the top of the notice band.
        let bottom =
            (h as f64 / 2.0 + (hy - aula_mobject::NOTICE_BAND) * per_unit).floor() as usize;
        assert_ne!(at(&still, left + 2, bottom), at(&frame, left + 2, bottom));
        // The top of the caption band (y −2, #1356): a second dashed line in amber, from the
        // left edge to the right edge of the safe-area guide; `--no-guides` (the clean still)
        // leaves it out too.
        let caption_y = (h as f64 / 2.0 + aula_mobject::CAPTION_BAND * per_unit).floor() as usize;
        assert_ne!(at(&still, left + 2, caption_y), at(&frame, left + 2, caption_y));
        assert_eq!(at(&clean, left + 2, caption_y), at(&frame, left + 2, caption_y));
        let amber = at(&still, left + 2, caption_y);
        assert!(amber[0] > amber[1] && amber[1] > amber[2], "amber guide: {amber:?}");
        let right = (w as f64 / 2.0 + hx * per_unit).floor() as usize;
        assert!(
            (right - 15..right).any(|x| at(&still, x, caption_y) != at(&frame, x, caption_y)),
            "the amber line reaches the right edge of the guide"
        );
    }

    /// Text and shapes that move and change: the same frames drawn twice, and by two players, are
    /// the same pixels.
    #[test]
    fn a_scene_draws_the_same_pixels_twice() {
        use aula_mobject::anim::{Stage, transform};
        let from = aula_mobject::text::text("same pixels", 30.0, Color::hex("#FFFFFF"))
            .expect("the house font");
        let to = aula_mobject::shapes::circle(1.0).set_stroke(Color::hex("#00FF00"), 4.0, 1.0);
        let mut stage = Stage::of(vec![from.clone()]);
        let mut r = Recording::default();
        r.frame(stage.mobjects());
        let mut anim = transform(&from, &to);
        anim.0.begin(&mut stage);
        for k in 1..=30 {
            anim.0.interpolate(k as f64 / 30.0, &mut stage);
            r.frame(stage.mobjects());
        }
        let frames = |p: &mut Player| (0..31).map(|k| p.frame(k).to_vec()).collect::<Vec<_>>();
        let mut a = load(&r);
        let first = frames(&mut a);
        assert!(first == frames(&mut a), "the same player draws other pixels");
        assert!(first == frames(&mut load(&r)), "another player draws other pixels");
        assert!(first[0] != first[15], "the frames change");
    }

    /// A play whose ends are not whole frames (#403): on 120×40 pixels, a white 10×20 rectangle
    /// moves from x 0 at frame 0.5 to x 55 at frame 3.25, and fades in. It holds after its last key.
    #[test]
    fn keys_between_whole_frames_play_at_their_times() {
        let key = |at: f64, x: f32, opacity: f32| ShapeKey {
            at,
            step: false,
            outline: Placed { outline: 0, at: [x, 0.0] },
            paint: [1.0, 1.0, 1.0, opacity, 0.0, 0.0, 0.0, 0.0, 0.0],
        };
        let rect = vec![aula_scene::scene::Path {
            closed: true,
            points: vec![
                [0.0, 0.0],
                [10.0, 0.0],
                [10.0, 0.0],
                [10.0, 0.0],
                [10.0, 20.0],
                [10.0, 20.0],
                [10.0, 20.0],
                [0.0, 20.0],
                [0.0, 20.0],
                [0.0, 20.0],
                [0.0, 0.0],
                [0.0, 0.0],
                [0.0, 0.0],
            ],
        }];
        let scene = Scene {
            width: 120,
            height: 40,
            seconds: 6.0 / FPS,
            background: [0.0; 3],
            ambient_motion: vec![],
            camera_frame: vec![],
            zoomed_frame: vec![],
            end_fade: 0.0,
            pictures: vec![],
            outlines: vec![rect],
            clocks: vec![RateClock { parent: TIME, a: FPS / 2.75, b: 0.5 / 2.75, rate: 0 }],
            rates: vec![],
            layers: vec![Layer {
                start: 0.0,
                stop: 6.0 / FPS,
                space: Space::World,
                parent: None,
                content: Content::Shape(ShapeLayer {
                    segments: vec![Segment {
                        from: f64::NEG_INFINITY,
                        kind: Kind::Keys {
                            keys: vec![key(0.0, 0.0, 0.0), key(1.0, 55.0, 1.0)],
                            timing: Timing { clock: 0, a: 1.0, b: 0.0, rate: 0 },
                        },
                    }],
                    cap: 1,
                    join: 1,
                }),
            }],
        };
        let mut player = Player::of(&scene).unwrap();
        for frame in 1..6u32 {
            let rgba = player.frame(frame).to_vec();
            let grey = |x: usize, y: usize| f64::from(rgba[(y * 120 + x) * 4]) / 255.0;
            let (mut sum, mut moment) = (0.0, 0.0);
            for y in 0..20 {
                for x in 0..120 {
                    sum += grey(x, y);
                    moment += grey(x, y) * (x as f64 + 0.5);
                }
            }
            let done = ((f64::from(frame) - 0.5) / 2.75).clamp(0.0, 1.0);
            let (x, opacity) = (moment / sum, sum / 200.0);
            let (ex, eo) = (5.0 + 55.0 * done, done);
            assert!((x - ex).abs() < 0.1, "frame {frame}: the rectangle is at {x}, not {ex}");
            assert!((opacity - eo).abs() < 0.02, "frame {frame}: opacity {opacity}, not {eo}");
        }
    }

    #[test]
    fn a_video_frame_is_the_frame_scaled_to_its_height() {
        let mut player = ambient_motion_scene(&[]);
        let rgba = player.rgba(10, 1280, 720, None, Behind::World).to_vec();
        assert_eq!(rgba.len(), 1280 * 720 * 4);
        let at = |x: usize, y: usize| &rgba[(y * 1280 + x) * 4..(y * 1280 + x) * 4 + 3];
        assert_eq!(at(1279, 719), &[0, 0, 0], "the background fills the frame");
        assert_eq!(at(427 * 3 / 2, 240 * 3 / 2), &[255, 0, 0], "the box is drawn");
    }

    #[test]
    fn an_overlay_is_drawn_over_the_frame_at_the_scale_of_the_frame() {
        let mut player = ambient_motion_scene(&[]);
        let bits = |xs: &[f32]| xs.iter().map(|x| x.to_bits()).collect::<Vec<u32>>();
        // A square of the scene from (10, 400) to (30, 420): one path of a start and one line as
        // a cubic per side, closed; white at half opacity.
        let mut geometry = vec![1, 13, 1];
        let corners = [(10.0, 400.0), (30.0, 400.0), (30.0, 420.0), (10.0, 420.0), (10.0, 400.0)];
        geometry.extend(bits(&[10.0, 400.0]));
        for pair in corners.windows(2) {
            let ((x0, y0), (x1, y1)) = (pair[0], pair[1]);
            geometry.extend(bits(&[x0, y0, x1, y1, x1, y1]));
        }
        let mut commands = vec![super::op::FILL, 0, 0];
        commands.extend(bits(&[1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 1.0, 1.0, 0.5]));
        let rgba = player.rgba(10, 1280, 720, Some((&commands, &geometry)), Behind::World).to_vec();
        let at = |x: usize, y: usize| &rgba[(y * 1280 + x) * 4..(y * 1280 + x) * 4 + 3];
        // At 1.5 pixels for each pixel of the scene: grey (white at half over black) inside.
        assert!((127..=128).contains(&at(30, 615)[0]), "{:?}", at(30, 615));
        assert_eq!(at(50, 615), &[0, 0, 0]);
    }
}
