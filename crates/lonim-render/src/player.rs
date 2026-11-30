//! Lottie files to frames on the CPU, with velato (parsing and
//! animation) drawing through a [`RenderSink`] into vello_cpu.
//!
//! [`Player::frame`] renders any single frame directly, so stills at a move or a time
//! need no video; [`Player::video`] pipes every frame to ffmpeg. CPU rendering is the
//! reference: the same file renders the same pixels on every run.

use std::path::Path;
use std::time::{Duration, Instant};

use velato::model::fixed;
use velato::{Composition, RenderSink, Renderer};
use vello_cpu::kurbo::{Affine, BezPath, Shape};
use vello_cpu::peniko::{BlendMode, Brush, Fill};
use vello_cpu::{Pixmap, RenderContext, Resources};

/// Curve flattening tolerance, in pixels.
const TOLERANCE: f64 = 0.1;

/// Draws velato's output into a vello_cpu context.
struct Sink<'a>(&'a mut RenderContext);

fn path(shape: &impl Shape) -> BezPath {
    shape.to_path(TOLERANCE)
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
        self.0.push_layer(Some(&path(shape)), Some(blend.into()), Some(alpha), None, None);
    }

    fn push_clip_layer(&mut self, transform: Affine, shape: &impl Shape) {
        self.0.set_transform(transform);
        self.0.push_clip_layer(&path(shape));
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
        match stroke {
            Some(stroke) => {
                self.0.set_stroke(stroke.clone());
                self.0.stroke_path(&path(shape));
            }
            None => {
                self.0.set_fill_rule(Fill::NonZero);
                self.0.fill_path(&path(shape));
            }
        }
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
    pub fn parse(json: &[u8]) -> Result<Player, String> {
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

    /// Frame size in pixels.
    pub fn size(&self) -> (u32, u32) {
        (self.composition.width as u32, self.composition.height as u32)
    }

    /// Frames per second.
    pub fn fps(&self) -> f64 {
        self.composition.frame_rate
    }

    /// Number of frames.
    pub fn frames(&self) -> usize {
        (self.composition.frames.end - self.composition.frames.start).round() as usize
    }

    /// Renders frame `frame` and returns its RGBA pixels (opaque: the files have a
    /// background layer).
    pub fn frame(&mut self, frame: f64) -> &[u8] {
        self.context.reset();
        let mut sink = Sink(&mut self.context);
        self.renderer.append(&self.composition, frame, Affine::IDENTITY, 1.0, &mut sink);
        self.context.flush();
        self.context.render(&mut self.pixmap, &mut self.resources);
        self.pixmap.data_as_u8_slice()
    }

    /// Renders frame `frame` as PNG.
    pub fn png(&mut self, frame: f64) -> Result<Vec<u8>, String> {
        self.frame(frame);
        self.pixmap.clone().into_png().map_err(|e| e.to_string())
    }

    /// Renders Lottie frames `[from, to)` into an H.264 MP4 at `output`, at `fps`
    /// (sampling the file's frames when `fps` differs from its frame rate). Returns
    /// the frames written and the time spent drawing and encoding.
    pub fn video(
        &mut self,
        output: &Path,
        fps: f64,
        from: usize,
        to: usize,
    ) -> Result<(usize, Duration, Duration), String> {
        let (w, h) = self.size();
        let mut encoder =
            crate::encode::Encoder::start(output, w, h, fps).map_err(|e| e.to_string())?;
        let step = self.fps() / fps;
        let to = to.min(self.frames());
        let count = ((to.saturating_sub(from)) as f64 / step).round() as usize;
        let (mut raster, mut encode) = (Duration::ZERO, Duration::ZERO);
        for k in 0..count {
            let started = Instant::now();
            let frame = (from as f64 + k as f64 * step).floor();
            let rgba = self.frame(frame);
            let drawn = Instant::now();
            encoder.write(rgba).map_err(|e| format!("ffmpeg stopped reading frames: {e}"))?;
            raster += drawn - started;
            encode += drawn.elapsed();
        }
        let finishing = Instant::now();
        encoder.finish().map_err(|e| e.to_string())?;
        Ok((count, raster, encode + finishing.elapsed()))
    }
}
