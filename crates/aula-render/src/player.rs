//! Lottie files to frames on the CPU, with velato (parsing and
//! animation) drawing through a [`RenderSink`] into vello_cpu.
//!
//! [`Player::png`] renders any single frame directly, as a PNG file, [`Player::still`] as a review
//! still with the guide of the safe area, and [`Player::rgba`] as raw pixels at another size, for a
//! video. CPU rendering is the reference: the same file renders the
//! same pixels on every run.

use i_overlay::core::fill_rule::FillRule;
use i_overlay::float::simplify::SimplifyShape;
use velato::model::fixed;
use velato::{Composition, RenderSink, Renderer};
use vello_cpu::kurbo::{self, Affine, BezPath, PathEl, Point, QuadBez, Shape, StrokeOpts};
use vello_cpu::peniko::{BlendMode, Brush, Fill};
use vello_cpu::{Pixmap, RenderContext, Resources};

use crate::picture::Pictures;

/// How far a chord may leave its curve, in pixels: Cairo's default tolerance, which Manim's
/// camera keeps.
const CHORD: f64 = 0.1;

/// How far the lines of round joins and caps may leave their arcs, in pixels.
const ARC: f64 = 0.025;

/// Draws velato's output into a vello_cpu context.
struct Sink<'a>(&'a mut RenderContext, &'a mut Pictures);

/// Pixels per unit of `transform`.
fn scale(transform: Affine) -> f64 {
    transform.determinant().abs().sqrt().max(1e-9)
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

/// Cairo's decomposition of a cubic (`_cairo_spline_decompose`): halve it until both
/// handles are within the tolerance of the chord, and add the chords to `out`.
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

/// `shape` with its curves as the chords that Cairo draws in their place, within [`CHORD`]
/// pixels once `transform` maps it. vello_cpu would flatten them at 0.25 px.
fn chords(shape: &impl Shape, transform: Affine) -> BezPath {
    let tolerance = CHORD / scale(transform);
    let tolerance2 = tolerance * tolerance;
    let mut out = BezPath::new();
    let (mut start, mut last) = (Point::ZERO, Point::ZERO);
    for el in shape.path_elements(tolerance) {
        match el {
            PathEl::MoveTo(p) => {
                out.move_to(p);
                (start, last) = (p, p);
            }
            PathEl::LineTo(p) => {
                out.line_to(p);
                last = p;
            }
            PathEl::QuadTo(q, p) => {
                let c = QuadBez::new(last, q, p).raise();
                split(c.p0, c.p1, c.p2, c.p3, tolerance2, 24, &mut out);
                last = p;
            }
            PathEl::CurveTo(b, c, p) => {
                split(last, b, c, p, tolerance2, 24, &mut out);
                last = p;
            }
            PathEl::ClosePath => {
                out.close_path();
                last = start;
            }
        }
    }
    out
}

/// The outline of `shape` stroked with `stroke`, as straight lines that do not overlap.
///
/// The stroke follows Cairo's chords. Where the outline crosses itself (the inner side of
/// a join), vello_cpu would add the coverage of both layers and draw the pixels too bright,
/// so the outline is first merged into one shape with the non-zero rule, as Cairo fills it.
fn outline(shape: &impl Shape, stroke: &fixed::Stroke, transform: Affine) -> BezPath {
    let tolerance = ARC / scale(transform);
    let path = chords(shape, transform);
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

impl RenderSink for Sink<'_> {
    fn push_layer(
        &mut self,
        blend: impl Into<BlendMode>,
        alpha: f32,
        transform: Affine,
        shape: &impl Shape,
    ) {
        self.0.set_transform(transform);
        let clip = chords(shape, transform);
        self.0.push_layer(Some(&clip), Some(blend.into()), Some(alpha), None, None);
    }

    fn push_clip_layer(&mut self, transform: Affine, shape: &impl Shape) {
        self.0.set_transform(transform);
        self.0.push_clip_layer(&chords(shape, transform));
    }

    fn pop_layer(&mut self) {
        self.0.pop_layer();
    }

    fn draw(
        &mut self,
        stroke: Option<&fixed::Stroke>,
        transform: Affine,
        brush: &fixed::Brush,
        shape: &impl Shape,
    ) {
        // The builder writes solid colours only.
        let Brush::Solid(color) = brush else { return };
        self.0.set_transform(transform);
        self.0.set_paint(*color);
        self.0.set_fill_rule(Fill::NonZero);
        let path = match stroke {
            Some(stroke) => outline(shape, stroke, transform),
            None => chords(shape, transform),
        };
        self.0.fill_path(&path);
    }

    fn draw_image(&mut self, asset: &velato::model::ImageAsset, transform: Affine, alpha: f64) {
        self.1.draw(self.0, asset, transform, alpha);
    }
}

/// A parsed Lottie file, ready to render frames.
pub struct Player {
    composition: Composition,
    renderer: Renderer,
    resources: Resources,
    pictures: Pictures,
    context: RenderContext,
    pixmap: Pixmap,
    /// The context and the pixels of [`Player::rgba`], made for its first size.
    sized: Option<(RenderContext, Pixmap)>,
}

impl Player {
    /// Parses Lottie JSON.
    pub(crate) fn parse(json: &[u8]) -> Result<Player, String> {
        let composition = Composition::from_slice(json).map_err(|e| e.to_string())?;
        let pictures = Pictures::load(&composition.images)?;
        let (w, h) = (composition.width as u16, composition.height as u16);
        Ok(Player {
            composition,
            renderer: Renderer::new(),
            resources: Resources::new(),
            pictures,
            context: RenderContext::new(w, h),
            pixmap: Pixmap::new(w, h),
            sized: None,
        })
    }

    /// Frames per second.
    pub(crate) fn fps(&self) -> f64 {
        self.composition.frame_rate
    }

    /// Number of frames.
    pub(crate) fn frames(&self) -> usize {
        (self.composition.frames.end - self.composition.frames.start).round() as usize
    }

    /// Renders frame `frame` and returns its RGBA pixels (opaque: the files have a
    /// background layer).
    pub(crate) fn frame(&mut self, frame: f64) -> &[u8] {
        let target = (&mut self.context, &mut self.pixmap);
        draw(
            &self.composition,
            &mut self.renderer,
            &mut self.resources,
            &mut self.pictures,
            frame,
            Affine::IDENTITY,
            target,
            |_| {},
        )
    }

    /// Renders frame `frame` at `width`×`height` pixels and returns its RGBA pixels: the
    /// picture is scaled to `height`, from the top left corner. A wider picture is cut at the
    /// right edge (854×480 at 720 pixels is 1281 pixels wide).
    pub(crate) fn rgba(&mut self, frame: f64, width: u16, height: u16) -> &[u8] {
        if self.sized.as_ref().is_none_or(|(_, p)| p.width() != width || p.height() != height) {
            self.sized = Some((RenderContext::new(width, height), Pixmap::new(width, height)));
        }
        let Some((context, pixmap)) = &mut self.sized else { unreachable!("made above") };
        let scale = f64::from(height) / self.composition.height as f64;
        let target = (context, pixmap);
        draw(
            &self.composition,
            &mut self.renderer,
            &mut self.resources,
            &mut self.pictures,
            frame,
            Affine::scale(scale),
            target,
            |_| {},
        )
    }

    /// Renders frame `frame` as a PNG file.
    pub(crate) fn png(&mut self, frame: f64) -> Vec<u8> {
        self.frame(frame);
        self.pixmap.clone().into_png().expect("a PNG file encodes into memory")
    }

    /// Renders frame `frame` as a review still: the PNG file of [`Player::png`], with the safe
    /// area ([`aula_engine::camera::safe_area`]) drawn over it as a thin dashed line.
    pub(crate) fn still(&mut self, frame: f64) -> Vec<u8> {
        let (w, h) = (f64::from(self.pixmap.width()), f64::from(self.pixmap.height()));
        let target = (&mut self.context, &mut self.pixmap);
        draw(
            &self.composition,
            &mut self.renderer,
            &mut self.resources,
            &mut self.pictures,
            frame,
            Affine::IDENTITY,
            target,
            |context| guide(context, w, h),
        );
        self.pixmap.clone().into_png().expect("a PNG file encodes into memory")
    }
}

/// The colour of the guide of the safe area: a light blue, half transparent.
const GUIDE: [f32; 4] = [0.45, 0.7, 1.0, 0.55];

/// Draws the edge of the safe area as a dashed line, 1 pixel wide, on a picture of `w`×`h`
/// pixels of the whole frame.
fn guide(context: &mut RenderContext, w: f64, h: f64) {
    let [hx, hy] = aula_engine::camera::safe_area().half();
    let per_unit = w / aula_core::FRAME_WIDTH;
    let (left, right) = (w / 2.0 - hx * per_unit, w / 2.0 + hx * per_unit);
    let (top, bottom) = (h / 2.0 - hy * per_unit, h / 2.0 + hy * per_unit);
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
}

/// Draws frame `frame` of `composition` with `transform` into `target`, then `over` on top; its
/// RGBA pixels.
fn draw<'a>(
    composition: &Composition,
    renderer: &mut Renderer,
    resources: &mut Resources,
    pictures: &mut Pictures,
    frame: f64,
    transform: Affine,
    (context, pixmap): (&mut RenderContext, &'a mut Pixmap),
    over: impl FnOnce(&mut RenderContext),
) -> &'a [u8] {
    context.reset();
    let mut sink = Sink(context, pictures);
    renderer.append(composition, frame, transform, 1.0, &mut sink);
    over(context);
    context.flush();
    context.render(&mut *pixmap, resources);
    pixmap.data_as_u8_slice()
}

#[cfg(test)]
mod tests {
    use std::cell::RefCell;
    use std::f64::consts::FRAC_PI_2;
    use std::rc::Rc;

    use aula_core::shapes::arc;
    use aula_lottie::Recording;
    use serde_json::Value as Json;
    use vello_cpu::kurbo::{Affine, BezPath, PathEl, Point};

    use super::chords;

    /// The first path (`sh`) of a Lottie document, as a kurbo path.
    fn first_path(lottie: &Json) -> Option<BezPath> {
        match lottie {
            Json::Object(o) if o.get("ty").and_then(Json::as_str) == Some("sh") => {
                let k = &o["ks"]["k"];
                let p = |v: &Json| Point::new(v[0].as_f64().unwrap(), v[1].as_f64().unwrap());
                let (v, i, out) = (k["v"].as_array()?, k["i"].as_array()?, k["o"].as_array()?);
                let mut path = BezPath::new();
                path.move_to(p(&v[0]));
                for j in 1..v.len() {
                    let (a, b) = (p(&v[j - 1]), p(&v[j]));
                    path.curve_to(a + p(&out[j - 1]).to_vec2(), b + p(&i[j]).to_vec2(), b);
                }
                Some(path)
            }
            Json::Object(o) => o.values().find_map(first_path),
            Json::Array(a) => a.iter().find_map(first_path),
            _ => None,
        }
    }

    /// The file of 120 frames of a white bar (the chrome) and a red box (the content), with the
    /// camera `keys` (none: no camera).
    fn camera_file(keys: &[aula_engine::camera::Key]) -> Vec<u8> {
        use aula_core::Color;
        use aula_core::shapes::rectangle;
        use aula_engine::FrameSink;
        let recording = Rc::new(RefCell::new(Recording::default()));
        let mut sink = aula_lottie::Recorder(recording.clone());
        let bar = rectangle(3.0, 0.4).set_fill(Color::hex("#FFFFFF"), 1.0).shift([-5.0, 3.4]);
        let box_ = rectangle(2.0, 1.0).set_fill(Color::hex("#FF0000"), 1.0);
        let ids: Vec<usize> = bar.family().iter().map(|m| m.id()).collect();
        sink.chrome(&ids);
        for at in 0..120 {
            sink.frame(&[bar.clone(), box_.clone()], Some(at), &Default::default());
        }
        if !keys.is_empty() {
            sink.camera(keys);
        }
        let file = recording.borrow().lottie("camera", [0.0, 0.0, 0.0]);
        file.into_bytes()
    }

    /// The camera modes (#762): velato draws the camera layer of the file. At rest, the frame is
    /// the frame with no camera. Away from rest, the content is larger and the chrome stays.
    #[test]
    fn the_camera_moves_the_content_and_not_the_chrome() {
        use aula_engine::camera::{EASE, Key, View};
        let rest = View::default();
        let away = View { zoom: 0.5, shift: [1.0, 0.0] };
        let keys = [
            Key { frame: 30, view: rest, ease: EASE },
            Key { frame: 60, view: away, ease: EASE },
            Key { frame: 90, view: away, ease: EASE },
        ];
        let file = camera_file(&keys);
        // The same file is the fixture of the test of lottie-web
        // (`packages/web-tests/tests/players.spec.ts`).
        let fixture = concat!(env!("CARGO_MANIFEST_DIR"), "/fixtures/camera.json");
        if std::env::var_os("UPDATE_SNAPSHOTS").is_some() {
            std::fs::write(fixture, &file).unwrap();
        }
        assert_eq!(
            String::from_utf8(file.clone()).unwrap(),
            include_str!("../fixtures/camera.json")
        );
        let mut still = super::Player::parse(&camera_file(&[])).unwrap();
        let mut moved = super::Player::parse(&file).unwrap();
        assert_eq!(still.frame(10.0).to_vec(), moved.frame(10.0).to_vec());
        let (a, b) = (still.frame(75.0).to_vec(), moved.frame(75.0).to_vec());
        let pixel =
            |p: &[u8], x: usize, y: usize| p[(y * 854 + x) * 4..(y * 854 + x) * 4 + 3].to_vec();
        // The bar of the chrome is at the top left: its pixels do not change.
        for y in 0..60 {
            for x in 0..300 {
                assert_eq!(pixel(&a, x, y), pixel(&b, x, y), "chrome pixel {x}, {y}");
            }
        }
        // The box is 120 px wide at the centre (427, 240). With the camera it is 1.5 times as
        // wide, and 60 px to the right: its right edge goes from 487 px to 577 px.
        assert_eq!(pixel(&a, 540, 240), [0, 0, 0]);
        assert_eq!(pixel(&b, 540, 240), [255, 0, 0]);
    }

    /// Manim's `Arc(radius=1, angle=PI / 2)` has 8 cubics. Cairo draws each one as 2 chords: the
    /// handles of each half are 0.0965 px from its chord, within its tolerance of 0.1 px. With
    /// the points of the Lottie file rounded to 0.01 px, 2 halves went past 0.1 and the player
    /// drew 18 chords (#470).
    #[test]
    fn the_chords_of_an_arc_are_cairos() {
        let recording = Rc::new(RefCell::new(Recording::default()));
        recording.borrow_mut().frame(&[arc(1.0, 0.0, FRAC_PI_2, 9)]);
        let lottie = recording.borrow().lottie("arc", [0.0, 0.0, 0.0]);
        let lottie: Json = serde_json::from_str(&lottie).unwrap();
        let path = first_path(&lottie).unwrap();
        let lines = chords(&path, Affine::IDENTITY)
            .elements()
            .iter()
            .filter(|el| matches!(el, PathEl::LineTo(_)))
            .count();
        assert_eq!(lines, 16);
    }

    /// A review still (#775) is the frame with the edge of the safe area drawn on it: the pixels
    /// on its edge change, and the pixels away from it do not.
    #[test]
    fn a_review_still_draws_the_edge_of_the_safe_area() {
        let file = camera_file(&[]);
        let mut player = super::Player::parse(&file).unwrap();
        let png =
            |bytes: Vec<u8>| vello_cpu::Pixmap::from_png(std::io::Cursor::new(bytes)).unwrap();
        let frame = png(player.png(10.0));
        let still = png(player.still(10.0));
        let (w, h) = (frame.width() as usize, frame.height() as usize);
        let at = |p: &vello_cpu::Pixmap, x: usize, y: usize| {
            p.data_as_u8_slice()[(y * w + x) * 4..(y * w + x) * 4 + 3].to_vec()
        };
        // The left edge of the safe area, in pixels, at the first dash of the top edge.
        let [hx, hy] = aula_engine::camera::safe_area().half();
        let per_unit = w as f64 / aula_core::FRAME_WIDTH;
        let left = (w as f64 / 2.0 - hx * per_unit).floor() as usize;
        let top = (h as f64 / 2.0 - hy * per_unit).floor() as usize;
        assert_ne!(at(&still, left + 2, top), at(&frame, left + 2, top));
        assert_ne!(at(&still, left, top + 2), at(&frame, left, top + 2));
        // Away from the edge: the same pixels (the centre, and a corner of the frame).
        assert_eq!(at(&still, w / 2, h / 2), at(&frame, w / 2, h / 2));
        assert_eq!(at(&still, 1, 1), at(&frame, 1, 1));
    }
}
