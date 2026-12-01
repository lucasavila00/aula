//! Lottie files to frames on the CPU, with velato (parsing and
//! animation) drawing through a [`RenderSink`] into vello_cpu.
//!
//! [`Player::png`] renders any single frame directly, as a PNG file. CPU rendering is the reference:
//! the same file renders the same pixels on every run.

use velato::model::fixed;
use velato::{Composition, RenderSink, Renderer};
use vello_cpu::kurbo::{self, Affine, BezPath, Shape, StrokeOpts};
use vello_cpu::peniko::{BlendMode, Brush, Fill};
use vello_cpu::{Pixmap, RenderContext, Resources};

/// How far the straight lines that replace a curve may leave it, in pixels. vello_cpu
/// flattens at 0.25 px, which moves curved edges by up to a quarter pixel (64 levels of
/// grey at an edge); Cairo, which draws Manim's frames, flattens at 0.1 px or closer.
const TOLERANCE: f64 = 0.025;

/// Draws velato's output into a vello_cpu context.
struct Sink<'a>(&'a mut RenderContext);

/// [`TOLERANCE`] in the units that `transform` maps to pixels.
fn local(transform: Affine) -> f64 {
    TOLERANCE / transform.determinant().abs().sqrt().max(1e-9)
}

/// `shape` as straight lines, within [`TOLERANCE`] pixels once `transform` maps it.
/// vello_cpu then draws the lines as they are.
fn lines(shape: &impl Shape, transform: Affine) -> BezPath {
    let tolerance = local(transform);
    let mut out = BezPath::new();
    kurbo::flatten(shape.path_elements(tolerance), tolerance, |el| out.push(el));
    out
}

/// The outline of `shape` stroked with `stroke`, as straight lines. vello_cpu expands
/// strokes at its 0.25 px tolerance, so the renderer expands them itself.
fn outline(shape: &impl Shape, stroke: &fixed::Stroke, transform: Affine) -> BezPath {
    let tolerance = local(transform);
    let path = shape.path_elements(tolerance);
    lines(&kurbo::stroke(path, stroke, &StrokeOpts::default(), tolerance), transform)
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
        let clip = lines(shape, transform);
        self.0.push_layer(Some(&clip), Some(blend.into()), Some(alpha), None, None);
    }

    fn push_clip_layer(&mut self, transform: Affine, shape: &impl Shape) {
        self.0.set_transform(transform);
        self.0.push_clip_layer(&lines(shape, transform));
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
            None => lines(shape, transform),
        };
        self.0.fill_path(&path);
    }

    fn draw_image(&mut self, _: &velato::model::ImageAsset, _: Affine, _: f64) {}
}

/// A parsed Lottie file, ready to render frames.
pub struct Player {
    composition: Composition,
    renderer: Renderer,
    resources: Resources,
    context: RenderContext,
    pixmap: Pixmap,
}

impl Player {
    /// Parses Lottie JSON.
    pub(crate) fn parse(json: &[u8]) -> Result<Player, String> {
        let composition = Composition::from_slice(json).map_err(|e| e.to_string())?;
        let (w, h) = (composition.width as u16, composition.height as u16);
        Ok(Player {
            composition,
            renderer: Renderer::new(),
            resources: Resources::new(),
            context: RenderContext::new(w, h),
            pixmap: Pixmap::new(w, h),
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
        self.context.reset();
        let mut sink = Sink(&mut self.context);
        self.renderer.append(&self.composition, frame, Affine::IDENTITY, 1.0, &mut sink);
        self.context.flush();
        self.context.render(&mut self.pixmap, &mut self.resources);
        self.pixmap.data_as_u8_slice()
    }

    /// Renders frame `frame` as a PNG file.
    pub(crate) fn png(&mut self, frame: f64) -> Vec<u8> {
        self.frame(frame);
        self.pixmap.clone().into_png().expect("a PNG file encodes into memory")
    }
}
