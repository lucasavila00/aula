//! The sources of the pictures: each one gives the pixels of its picture for a requested size.
//! The engine (`aula-media`) has already refused the files whose pixels depend on the viewer.

use std::io::Cursor;

use resvg::usvg::Tree;

use crate::texture::level::Level;
use crate::texture::svg;

/// A decoded picture file.
pub enum PictureSource {
    /// A raster file (PNG, JPEG, WebP, the first frame of a GIF): its own pixels, premultiplied.
    Raster(Level),
    /// A vector picture, drawn at each requested size.
    Svg(Box<Tree>),
}

impl PictureSource {
    /// Decodes a picture file, by what it starts with; the error names the problem.
    pub fn decode(bytes: &[u8]) -> Result<PictureSource, String> {
        if bytes.starts_with(&[0x89, b'P', b'N', b'G']) {
            return png(bytes).map(PictureSource::Raster);
        }
        if bytes.starts_with(&[0xFF, 0xD8]) {
            return jpeg(bytes).map(PictureSource::Raster);
        }
        if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
            return webp(bytes).map(PictureSource::Raster);
        }
        if bytes.starts_with(b"GIF8") {
            return gif(bytes).map(PictureSource::Raster);
        }
        let tree = svg::parse(bytes).map_err(|e| format!("the SVG file {e}"))?;
        Ok(PictureSource::Svg(Box::new(tree)))
    }

    /// The largest size that the source gives: the size of a raster file. An SVG file has none.
    pub fn largest(&self) -> Option<(u32, u32)> {
        match self {
            PictureSource::Raster(level) => Some((level.width, level.height)),
            PictureSource::Svg(_) => None,
        }
    }

    /// The pixels of the picture at `width`×`height` (at most [`PictureSource::largest`]).
    pub fn pixels(&self, width: u32, height: u32) -> Level {
        match self {
            PictureSource::Raster(level) => level.resample(width, height),
            PictureSource::Svg(tree) => {
                let side = |n: u32| u16::try_from(n.max(1)).unwrap_or(u16::MAX);
                let drawn = svg::rasterize(tree, (side(width), side(height)));
                Level::new(drawn.width(), drawn.height(), drawn.take())
            }
        }
    }
}

/// A level of `width`×`height` pixels from straight RGBA bytes, premultiplied.
fn premultiplied(width: usize, height: usize, mut rgba: Vec<u8>) -> Result<Level, String> {
    let side = |n: usize| u32::try_from(n).map_err(|_| "the picture is too large".to_string());
    if rgba.len() != width * height * 4 {
        return Err("the file has fewer pixels than its size".into());
    }
    for p in rgba.as_chunks_mut::<4>().0 {
        let a = u32::from(p[3]);
        for c in &mut p[..3] {
            *c = ((u32::from(*c) * a + 127) / 255) as u8;
        }
    }
    Ok(Level::new(side(width)?, side(height)?, rgba))
}

fn png(bytes: &[u8]) -> Result<Level, String> {
    let fail = |e: png::DecodingError| format!("PNG: {e}");
    let mut decoder = png::Decoder::new(Cursor::new(bytes));
    decoder.set_transformations(png::Transformations::normalize_to_color8());
    let mut reader = decoder.read_info().map_err(fail)?;
    let mut data = vec![0; reader.output_buffer_size().ok_or("PNG: the picture is too large")?];
    let info = reader.next_frame(&mut data).map_err(fail)?;
    data.truncate(info.buffer_size());
    let rgba: Vec<u8> = match info.color_type {
        png::ColorType::Rgba => data,
        png::ColorType::Rgb => {
            data.as_chunks::<3>().0.iter().flat_map(|p| [p[0], p[1], p[2], 255]).collect()
        }
        png::ColorType::GrayscaleAlpha => {
            data.as_chunks::<2>().0.iter().flat_map(|p| [p[0], p[0], p[0], p[1]]).collect()
        }
        png::ColorType::Grayscale => data.iter().flat_map(|&g| [g, g, g, 255]).collect(),
        png::ColorType::Indexed => return Err("PNG: the palette was not expanded".into()),
    };
    premultiplied(info.width as usize, info.height as usize, rgba)
}

fn jpeg(bytes: &[u8]) -> Result<Level, String> {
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
    premultiplied(usize::from(info.width), usize::from(info.height), rgba)
}

fn webp(bytes: &[u8]) -> Result<Level, String> {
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
    premultiplied(w as usize, h as usize, rgba)
}

/// The first frame of a GIF file, on its screen (the rest is transparent).
fn gif(bytes: &[u8]) -> Result<Level, String> {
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
    premultiplied(w, h, screen)
}
