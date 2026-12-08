//! The pictures of a scene: each one is a PNG, JPEG, WebP or GIF file (its first frame) or an
//! SVG file. The player decodes them when it loads the scene, and draws them through
//! [`Pictures::draw`]. An SVG file is drawn at the size it shows with `aula_scene::svg`, whose
//! parser the engine ran on it when `m.Image` made it. The browser draws the same files with
//! its own decoders, so the host (`aula-project`) has already refused the files whose pixels
//! depend on the viewer.

use std::io::Cursor;
use std::sync::Arc;

use aula_scene::SceneView;
use aula_scene::svg;
use vello_cpu::kurbo::{Affine, Rect};
use vello_cpu::peniko::{Extend, ImageQuality, ImageSampler};
use vello_cpu::{Image, ImageSource, Pixmap, RenderContext};

/// A decoded asset.
enum Source {
    /// Premultiplied RGBA pixels.
    Raster(Arc<Pixmap>),
    /// A vector picture, drawn at the size it shows.
    Svg(Box<svg::Tree>),
}

/// A decoded picture: its source, the size it shows at in its own pixels, the pixels of a raster
/// picture reduced by a whole factor (for the last factor that it was drawn at), and the pixels of
/// an SVG picture (for the last size that it was drawn at).
struct Decoded {
    source: Source,
    size: (f64, f64),
    reduced: Option<(u32, Arc<Pixmap>)>,
    drawn: Option<((u16, u16), Arc<Pixmap>)>,
}

/// The decoded pictures of a scene, by their place in it.
#[derive(Default)]
pub(crate) struct Pictures {
    pictures: Vec<Decoded>,
}

impl Pictures {
    /// Decodes the pictures of a scene; the error names the picture and the problem.
    pub(crate) fn load(scene: &SceneView) -> Result<Pictures, String> {
        let mut pictures = Vec::with_capacity(scene.pictures());
        for i in 0..scene.pictures() {
            let p = scene.picture(i);
            let source = decode(p.bytes).map_err(|e| format!("picture {i}: {e}"))?;
            pictures.push(Decoded {
                source,
                size: (f64::from(p.width), f64::from(p.height)),
                reduced: None,
                drawn: None,
            });
        }
        Ok(Pictures { pictures })
    }

    /// Draws picture `index` with `transform` (its pixels to the output's) and `alpha`.
    pub(crate) fn draw(
        &mut self,
        context: &mut RenderContext,
        index: usize,
        transform: Affine,
        alpha: f64,
    ) {
        let Some(picture) = self.pictures.get_mut(index) else { return };
        let authored = picture.size;
        let [a, b, c, d, ..] = transform.as_coeffs();
        let (across, down) = (a.hypot(b), c.hypot(d));
        let pixmap = match &picture.source {
            Source::Raster(pixmap) => {
                let (w, h) = authored;
                let k = (across * w / f64::from(pixmap.width()))
                    .max(down * h / f64::from(pixmap.height()));
                let factor = if k < 0.5 { (1.0 / k).floor().min(64.0) as u32 } else { 1 };
                if factor < 2 {
                    pixmap.clone()
                } else {
                    match &picture.reduced {
                        Some((f, p)) if *f == factor => p.clone(),
                        _ => {
                            let p = Arc::new(reduce(pixmap, factor));
                            picture.reduced = Some((factor, p.clone()));
                            p
                        }
                    }
                }
            }
            Source::Svg(tree) => {
                let wanted = svg::drawn_size(authored, across, down);
                match &picture.drawn {
                    Some((s, p)) if *s == wanted => p.clone(),
                    _ => {
                        let p = Arc::new(rasterize(tree, wanted));
                        picture.drawn = Some((wanted, p.clone()));
                        p
                    }
                }
            }
        };
        let (w, h) = authored;
        let (pw, ph) = (f64::from(pixmap.width()), f64::from(pixmap.height()));
        let fitted = transform * Affine::scale_non_uniform(w / pw, h / ph);
        let alpha = if alpha.is_finite() { alpha.clamp(0.0, 1.0) as f32 } else { 0.0 };
        context.set_transform(fitted);
        context.set_paint(Image {
            image: ImageSource::Pixmap(pixmap),
            sampler: ImageSampler {
                x_extend: Extend::Pad,
                y_extend: Extend::Pad,
                quality: ImageQuality::Medium,
                alpha,
            },
        });
        context.fill_rect(&Rect::new(0.0, 0.0, pw, ph));
    }
}

/// Decodes a picture file, by what it starts with.
fn decode(bytes: &[u8]) -> Result<Source, String> {
    if bytes.starts_with(&[0x89, b'P', b'N', b'G']) {
        let pixmap = Pixmap::from_png(Cursor::new(bytes)).map_err(|e| format!("PNG: {e}"))?;
        return Ok(Source::Raster(Arc::new(pixmap)));
    }
    if bytes.starts_with(&[0xFF, 0xD8]) {
        return jpeg(bytes).map(|p| Source::Raster(Arc::new(p)));
    }
    if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        return webp(bytes).map(|p| Source::Raster(Arc::new(p)));
    }
    if bytes.starts_with(b"GIF8") {
        return gif(bytes).map(|p| Source::Raster(Arc::new(p)));
    }
    let tree = svg::parse(bytes).map_err(|e| format!("the SVG file {e}"))?;
    Ok(Source::Svg(Box::new(tree)))
}

/// A pixmap of `width`×`height` pixels from straight RGBA bytes, premultiplied.
fn pixmap(width: usize, height: usize, rgba: &[u8]) -> Result<Pixmap, String> {
    let (w, h) = (
        u16::try_from(width).map_err(|_| "the picture is more than 65535 pixels wide")?,
        u16::try_from(height).map_err(|_| "the picture is more than 65535 pixels high")?,
    );
    let mut out = Pixmap::new(w, h);
    for (to, from) in
        out.data_as_u8_slice_mut().as_chunks_mut::<4>().0.iter_mut().zip(rgba.as_chunks::<4>().0)
    {
        let a = u32::from(from[3]);
        for k in 0..3 {
            to[k] = ((u32::from(from[k]) * a + 127) / 255) as u8;
        }
        to[3] = from[3];
    }
    Ok(out)
}

fn jpeg(bytes: &[u8]) -> Result<Pixmap, String> {
    let mut decoder = jpeg_decoder::Decoder::new(bytes);
    let pixels = decoder.decode().map_err(|e| format!("JPEG: {e}"))?;
    let info = decoder.info().ok_or("JPEG: no header")?;
    let rgba: Vec<u8> = match info.pixel_format {
        jpeg_decoder::PixelFormat::RGB24 => {
            pixels.as_chunks::<3>().0.iter().flat_map(|p| [p[0], p[1], p[2], 255]).collect()
        }
        jpeg_decoder::PixelFormat::L8 => pixels.iter().flat_map(|&g| [g, g, g, 255]).collect(),
        _ => return Err("JPEG: only RGB and gray files are drawn".into()),
    };
    pixmap(usize::from(info.width), usize::from(info.height), &rgba)
}

fn webp(bytes: &[u8]) -> Result<Pixmap, String> {
    let mut decoder =
        image_webp::WebPDecoder::new(Cursor::new(bytes)).map_err(|e| format!("WebP: {e}"))?;
    let (w, h) = decoder.dimensions();
    let size = decoder.output_buffer_size().ok_or("WebP: the picture is too large")?;
    let mut data = vec![0; size];
    decoder.read_image(&mut data).map_err(|e| format!("WebP: {e}"))?;
    let rgba: Vec<u8> = if decoder.has_alpha() {
        data
    } else {
        data.as_chunks::<3>().0.iter().flat_map(|p| [p[0], p[1], p[2], 255]).collect()
    };
    pixmap(w as usize, h as usize, &rgba)
}

/// The first frame of a GIF file, on its screen (the rest is transparent).
fn gif(bytes: &[u8]) -> Result<Pixmap, String> {
    let mut options = gif::DecodeOptions::new();
    options.set_color_output(gif::ColorOutput::RGBA);
    let mut decoder = options.read_info(Cursor::new(bytes)).map_err(|e| format!("GIF: {e}"))?;
    let (w, h) = (usize::from(decoder.width()), usize::from(decoder.height()));
    let frame = decoder
        .read_next_frame()
        .map_err(|e| format!("GIF: {e}"))?
        .ok_or("GIF: the file has no frame")?;
    let mut screen = vec![0u8; w * h * 4];
    let (left, top) = (usize::from(frame.left), usize::from(frame.top));
    let (fw, fh) = (usize::from(frame.width), usize::from(frame.height));
    for y in 0..fh.min(h.saturating_sub(top)) {
        let n = fw.min(w.saturating_sub(left)) * 4;
        let from = y * fw * 4;
        let to = ((top + y) * w + left) * 4;
        screen[to..to + n].copy_from_slice(&frame.buffer[from..from + n]);
    }
    pixmap(w, h, &screen)
}

/// The SVG `tree` at `size` pixels.
fn rasterize(tree: &svg::Tree, (w, h): (u16, u16)) -> Pixmap {
    let target = svg::rasterize(tree, (w, h));
    let mut out = Pixmap::new(w, h);
    out.data_as_u8_slice_mut().copy_from_slice(target.data());
    out
}

/// `source` with each block of `factor`×`factor` pixels averaged into one (premultiplied, so
/// the average is exact).
fn reduce(source: &Pixmap, factor: u32) -> Pixmap {
    let f = factor as usize;
    let (sw, sh) = (usize::from(source.width()), usize::from(source.height()));
    let (w, h) = (sw.div_ceil(f).max(1), sh.div_ceil(f).max(1));
    let mut out = Pixmap::new(w as u16, h as u16);
    let from = source.data_as_u8_slice();
    let to = out.data_as_u8_slice_mut();
    for y in 0..h {
        for x in 0..w {
            let mut sum = [0u32; 4];
            let mut n = 0;
            for yy in y * f..((y + 1) * f).min(sh) {
                for xx in x * f..((x + 1) * f).min(sw) {
                    for k in 0..4 {
                        sum[k] += u32::from(from[(yy * sw + xx) * 4 + k]);
                    }
                    n += 1;
                }
            }
            for k in 0..4 {
                to[(y * w + x) * 4 + k] = ((sum[k] + n / 2) / n) as u8;
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use std::rc::Rc;

    use aula_scene::scene::{Content, Key, Layer, Picture, PictureKind, PictureLayer, Scene};
    use vello_cpu::Pixmap;

    use crate::player::Player;

    /// A 2×2 PNG: red, green / blue, half-transparent white.
    fn png() -> Vec<u8> {
        let mut p = Pixmap::new(2, 2);
        let px: [[u8; 4]; 4] =
            [[255, 0, 0, 255], [0, 255, 0, 255], [0, 0, 255, 255], [128, 128, 128, 128]];
        for (to, from) in p.data_as_u8_slice_mut().as_chunks_mut::<4>().0.iter_mut().zip(px) {
            to.copy_from_slice(&from);
        }
        p.into_png().expect("encodes")
    }

    fn one<T>(value: T) -> Vec<Key<T>> {
        vec![Key { time: 0.0, hold: true, value }]
    }

    /// A scene of `size`×`size` pixels, black, with one picture of `bytes` (`w`×`h` pixels) at
    /// `position`, scaled by `scale` with `opacity`.
    fn scene(
        size: u32,
        bytes: &[u8],
        mime: &str,
        position: [f32; 2],
        scale: f32,
        opacity: f32,
    ) -> Vec<u8> {
        sized((size, size), bytes, mime, (2, 2), position, scale, opacity)
    }

    /// As [`scene`], with a frame of `frame` pixels and a picture of `own` pixels.
    fn sized(
        frame: (u32, u32),
        bytes: &[u8],
        mime: &str,
        own: (u32, u32),
        position: [f32; 2],
        scale: f32,
        opacity: f32,
    ) -> Vec<u8> {
        let file = aula_core::ImageFile {
            path: "p".into(),
            mime: mime.into(),
            width: own.0,
            height: own.1,
            bytes: bytes.to_vec(),
        };
        Scene {
            width: frame.0,
            height: frame.1,
            frames: 10,
            background: [0.0; 3],
            camera: vec![],
            outlines: vec![],
            clocks: vec![],
            rates: vec![],
            pictures: vec![Picture {
                kind: PictureKind::of(mime),
                width: own.0,
                height: own.1,
                bytes: Rc::new(file),
            }],
            layers: vec![Layer {
                start: 0,
                stop: 10,
                chrome: false,
                content: Content::Picture(PictureLayer {
                    picture: 0,
                    opacity: one(opacity),
                    position: one(position),
                    rotation: one(0.0),
                    scale: one([scale, scale]),
                }),
            }],
        }
        .to_bytes()
    }

    fn pixel(frame: &[u8], size: usize, x: usize, y: usize) -> [u8; 4] {
        let i = (y * size + x) * 4;
        [frame[i], frame[i + 1], frame[i + 2], frame[i + 3]]
    }

    #[test]
    fn a_png_is_drawn_at_its_place() {
        let mut player =
            Player::load(scene(8, &png(), "image/png", [0.0, 0.0], 4.0, 1.0)).expect("loads");
        let frame = player.frame(0).to_vec();
        assert_eq!(pixel(&frame, 8, 1, 1), [255, 0, 0, 255]);
        assert_eq!(pixel(&frame, 8, 6, 1), [0, 255, 0, 255]);
        assert_eq!(pixel(&frame, 8, 1, 6), [0, 0, 255, 255]);
        let [r, g, b, a] = pixel(&frame, 8, 6, 6);
        assert_eq!(a, 255);
        assert!((120..=136).contains(&r) && r == g && g == b, "{r} {g} {b}");
    }

    #[test]
    fn a_picture_moves_and_fades() {
        let mut player =
            Player::load(scene(16, &png(), "image/png", [4.0, 4.0], 4.0, 0.5)).expect("loads");
        let frame = player.frame(0).to_vec();
        assert_eq!(pixel(&frame, 16, 1, 1), [0, 0, 0, 255]);
        assert_eq!(pixel(&frame, 16, 14, 14), [0, 0, 0, 255]);
        let [r, g, b, _] = pixel(&frame, 16, 5, 5);
        assert!((120..=136).contains(&r) && g == 0 && b == 0, "{r} {g} {b}");
    }

    #[test]
    fn a_picture_that_cannot_be_decoded_is_an_error() {
        let error = Player::load(scene(8, b"not a picture", "image/png", [0.0, 0.0], 4.0, 1.0))
            .err()
            .expect("fails");
        assert!(error.starts_with("picture 0:"), "{error}");
    }

    #[test]
    fn an_svg_is_drawn_at_the_size_it_shows() {
        let svg = br##"<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2" viewBox="0 0 2 2"><rect width="1" height="2" fill="#ff0000"/></svg>"##;
        let mut player =
            Player::load(scene(8, svg, "image/svg+xml", [0.0, 0.0], 4.0, 1.0)).expect("loads");
        let frame = player.frame(0).to_vec();
        assert_eq!(pixel(&frame, 8, 1, 4), [255, 0, 0, 255]);
        assert_eq!(pixel(&frame, 8, 6, 4), [0, 0, 0, 255]);
    }

    /// The pixel colors at the middle of each quarter of the 120×120 picture that shows in the
    /// middle of a frame, as top left, top right, bottom left and bottom right.
    fn quarters(frame: &[u8]) -> [[u8; 4]; 4] {
        let at = |dx: i32, dy: i32| {
            let (x, y) = ((427 + dx) as usize, (240 + dy) as usize);
            pixel(frame, 854, x, y)
        };
        [at(-30, -30), at(30, -30), at(-30, 30), at(30, 30)]
    }

    fn near(pixel: [u8; 4], rgb: [u8; 3]) {
        let close = (0..3).all(|k| pixel[k].abs_diff(rgb[k]) <= 8) && pixel[3] == 255;
        assert!(close, "{pixel:?} is not near {rgb:?}");
    }

    fn recorded(rotate: bool) -> Player {
        let pic = aula_core::shapes::image(aula_core::ImageFile {
            path: "a.png".into(),
            mime: "image/png".into(),
            width: 2,
            height: 2,
            bytes: png(),
        });
        if rotate {
            pic.rotate(std::f64::consts::FRAC_PI_2);
        }
        let mut recording = aula_scene::Recording::default();
        recording.frame(std::slice::from_ref(&pic));
        Player::load(recording.scene([0.0, 0.0, 0.0]).to_bytes()).expect("loads")
    }

    #[test]
    fn a_recorded_picture_keeps_its_orientation() {
        let frame = recorded(false).frame(0).to_vec();
        let [tl, tr, bl, br] = quarters(&frame);
        near(tl, [255, 0, 0]);
        near(tr, [0, 255, 0]);
        near(bl, [0, 0, 255]);
        near(br, [128, 128, 128]);
    }

    #[test]
    fn a_rotated_recorded_picture_turns_counterclockwise() {
        let frame = recorded(true).frame(0).to_vec();
        let [tl, tr, bl, _] = quarters(&frame);
        near(tl, [0, 255, 0]);
        near(tr, [128, 128, 128]);
        near(bl, [255, 0, 0]);
    }

    /// The SVG fixture of `m.Image`: 80×40, a linear gradient from #7b2ff7 to #00d4ff across, and
    /// a white circle with a black stroke in the middle.
    const LOGO: &[u8] = include_bytes!("../../../examples/image-scene/pictures/logo.svg");

    /// The export's pixels of the fixture at 320×160 (resvg), which the web tests compare with
    /// the browser's (packages/web-tests/tests/svg-picture.spec.ts).
    const LOGO_320: &str = "../../packages/web-tests/fixtures/logo-320x160.png";

    /// The luminance steps between neighbours on row `y` of a `w` pixels wide frame: the largest.
    fn sharpest(frame: &[u8], w: usize, y: usize) -> u32 {
        let luma = |x: usize| {
            let [r, g, b, _] = pixel(frame, w, x, y);
            (u32::from(r) * 3 + u32::from(g) * 6 + u32::from(b)) / 10
        };
        (1..w).map(|x| luma(x).abs_diff(luma(x - 1))).max().unwrap_or(0)
    }

    #[test]
    fn an_svg_is_sharp_when_it_shows_large_and_keeps_its_gradient() {
        // At scale 1: the picture at its own size.
        let small_frame =
            Player::load(sized((80, 40), LOGO, "image/svg+xml", (80, 40), [0.0, 0.0], 1.0, 1.0))
                .expect("loads")
                .frame(0)
                .to_vec();
        // At scale 8: drawn again at 640×320.
        let large =
            Player::load(sized((640, 320), LOGO, "image/svg+xml", (80, 40), [0.0, 0.0], 8.0, 1.0))
                .expect("loads")
                .frame(0)
                .to_vec();
        // The small raster scaled up 8 times, as a PNG of it: what a blurry picture is.
        let mut small = Pixmap::new(80, 40);
        small.data_as_u8_slice_mut().copy_from_slice(&small_frame);
        let png = small.into_png().expect("encodes");
        let blurry =
            Player::load(sized((640, 320), &png, "image/png", (80, 40), [0.0, 0.0], 8.0, 1.0))
                .expect("loads")
                .frame(0)
                .to_vec();
        // The middle row crosses the stroke of the circle.
        let (sharp, soft) = (sharpest(&large, 640, 160), sharpest(&blurry, 640, 160));
        assert!(sharp > 2 * soft, "the edge steps {sharp} at scale 8 and {soft} scaled up");
        // The gradient at 1/16 and 15/16 of the width, above the circle.
        let lerp = |t: f64| {
            let (a, b) = ([0x7b, 0x2f, 0xf7], [0x00, 0xd4, 0xff]);
            [0, 1, 2]
                .map(|k| (f64::from(a[k]) + (f64::from(b[k]) - f64::from(a[k])) * t).round() as u8)
        };
        for x in [40usize, 600] {
            let [r, g, b, a] = pixel(&large, 640, x, 20);
            let want = lerp((x as f64 + 0.5) / 640.0);
            let close = [r, g, b].iter().zip(want).all(|(&got, w)| got.abs_diff(w) <= 3);
            assert!(close && a == 255, "at x {x}: {:?}, not {want:?}", [r, g, b]);
        }
    }

    #[test]
    fn the_web_fixture_is_the_export_s_svg_at_320_by_160() {
        let tree = aula_scene::svg::parse(LOGO).expect("parses");
        let drawn = aula_scene::svg::rasterize(&tree, (320, 160));
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join(LOGO_320);
        if std::env::var_os("AULA_BLESS").is_some() {
            let mut out = Pixmap::new(320, 160);
            out.data_as_u8_slice_mut().copy_from_slice(drawn.data());
            std::fs::write(&path, out.into_png().expect("encodes")).expect("writes");
        }
        let bytes = std::fs::read(&path).expect("the fixture (AULA_BLESS=1 writes it)");
        let kept = Pixmap::from_png(std::io::Cursor::new(bytes)).expect("decodes");
        assert_eq!(kept.data_as_u8_slice(), drawn.data(), "AULA_BLESS=1 writes it again");
    }

    #[test]
    fn an_svg_that_does_not_parse_is_an_error_that_says_so() {
        let error = Player::load(scene(
            8,
            b"<svg xmlns=\"http://www.w3.org/2000/svg\"><rect",
            "image/svg+xml",
            [0.0, 0.0],
            4.0,
            1.0,
        ))
        .err()
        .expect("fails");
        assert!(error.starts_with("picture 0: the SVG file does not parse as SVG"), "{error}");
    }
}
