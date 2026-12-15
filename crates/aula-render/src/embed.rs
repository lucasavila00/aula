//! The review still of an `embed`: the picture of a sound fitted 16:9 on the background, or a
//! card with the note, the path and the length of a video. The clip itself is not decoded.

use vello_cpu::{Pixmap, RenderContext, Resources};

/// Decoded pixels: `data` is straight RGBA, 4 bytes for each.
struct Picture {
    width: usize,
    height: usize,
    data: Vec<u8>,
}

fn decode(bytes: &[u8]) -> Result<Picture, String> {
    if bytes.starts_with(&[0x89, b'P', b'N', b'G']) {
        let pixmap = Pixmap::from_png(std::io::Cursor::new(bytes)).map_err(|e| e.to_string())?;
        let mut data = pixmap.data_as_u8_slice().to_vec();
        // Straight alpha from the premultiplied pixels.
        for p in data.chunks_mut(4) {
            let a = p[3] as u32;
            if a > 0 && a < 255 {
                for c in &mut p[..3] {
                    *c = ((*c as u32 * 255 + a / 2) / a).min(255) as u8;
                }
            }
        }
        return Ok(Picture {
            width: pixmap.width() as usize,
            height: pixmap.height() as usize,
            data,
        });
    }
    let mut decoder = jpeg_decoder::Decoder::new(bytes);
    let pixels = decoder.decode().map_err(|e| e.to_string())?;
    let info = decoder.info().ok_or("the JPEG file has no header")?;
    let rgba = match info.pixel_format {
        jpeg_decoder::PixelFormat::RGB24 => {
            pixels.chunks(3).flat_map(|p| [p[0], p[1], p[2], 255]).collect()
        }
        jpeg_decoder::PixelFormat::L8 => pixels.iter().flat_map(|&g| [g, g, g, 255]).collect(),
        _ => return Err("the JPEG file has a colour format that the preview does not draw".into()),
    };
    Ok(Picture { width: info.width as usize, height: info.height as usize, data: rgba })
}

/// `picture` scaled to fit the top `h` rows of `out` (opaque RGBA), centred in them, over what
/// is there.
fn draw_fitted(out: &mut Pixmap, picture: &Picture, h: usize) {
    let w = out.width() as usize;
    let scale = (w as f64 / picture.width as f64).min(h as f64 / picture.height as f64);
    let (dw, dh) = (
        ((picture.width as f64 * scale).round() as usize).clamp(1, w),
        ((picture.height as f64 * scale).round() as usize).clamp(1, h),
    );
    let (x0, y0) = ((w - dw) / 2, (h - dh) / 2);
    let at = |x: usize, y: usize, k: usize| picture.data[(y * picture.width + x) * 4 + k] as f64;
    let dst = out.data_as_u8_slice_mut();
    for y in 0..dh {
        for x in 0..dw {
            // Bilinear sample at the centre of the destination pixel.
            let sx = ((x as f64 + 0.5) / scale - 0.5).clamp(0.0, picture.width as f64 - 1.0);
            let sy = ((y as f64 + 0.5) / scale - 0.5).clamp(0.0, picture.height as f64 - 1.0);
            let (ix, iy) = (sx.floor() as usize, sy.floor() as usize);
            let (fx, fy) = (sx - ix as f64, sy - iy as f64);
            let (jx, jy) = ((ix + 1).min(picture.width - 1), (iy + 1).min(picture.height - 1));
            let sample = |k: usize| {
                at(ix, iy, k) * (1.0 - fx) * (1.0 - fy)
                    + at(jx, iy, k) * fx * (1.0 - fy)
                    + at(ix, jy, k) * (1.0 - fx) * fy
                    + at(jx, jy, k) * fx * fy
            };
            let alpha = sample(3) / 255.0;
            let to = ((y0 + y) * w + x0 + x) * 4;
            for k in 0..3 {
                dst[to + k] =
                    (sample(k) * alpha + dst[to + k] as f64 * (1.0 - alpha)).round() as u8;
            }
        }
    }
}

/// The still: `held` (the picture that stays), with `picture` (a PNG or JPEG file) fitted over
/// it on its background, or with `lines` as a card (the first line big), or `held` as it is when
/// there is neither. The notice band of the video (`notice_band` scene units at the bottom edge,
/// 0 for none) stays as `held` has it, and the picture fits above it: the notice shows under a
/// clip too.
pub(crate) fn still(
    held: &Pixmap,
    picture: Option<&[u8]>,
    lines: &[&str],
    notice_band: f64,
) -> Result<Pixmap, String> {
    if picture.is_none() && lines.is_empty() {
        return Ok(held.clone());
    }
    let (w, h) = (held.width(), held.height());
    let background =
        [held.data_as_u8_slice()[0], held.data_as_u8_slice()[1], held.data_as_u8_slice()[2]];
    let band = (notice_band / aula_mobject::FRAME_HEIGHT * f64::from(h)).round() as usize;
    let above = h as usize - band;
    let mut out = Pixmap::new(w, h);
    out.data_as_u8_slice_mut()
        .chunks_mut(4)
        .for_each(|p| p.copy_from_slice(&[background[0], background[1], background[2], 255]));
    if let Some(bytes) = picture {
        draw_fitted(&mut out, &decode(bytes)?, above);
    }
    if !lines.is_empty() {
        let mut ctx = RenderContext::new(w, h);
        let sizes = [30.0, 18.0];
        let mut y = 0.35;
        for (i, line) in lines.iter().enumerate() {
            let size = sizes[i.min(1)];
            let color =
                if i == 0 { aula_mobject::color::WHITE } else { aula_mobject::color::YELLOW };
            let mob = aula_mobject::text::text_styled(
                line,
                size,
                color,
                &aula_mobject::text::TextStyle::of(aula_mobject::text::FaceStyle {
                    font: Some(aula_mobject::text::HOUSE.to_string()),
                    ..Default::default()
                }),
            )
            .expect("a review picture: the house font, named")
            .shift([0.0, y]);
            crate::sheet::fill(&mut ctx, &mob, (0.0, 0.0));
            y -= 0.7;
        }
        let mut overlay = Pixmap::new(w, h);
        ctx.flush();
        ctx.render(&mut overlay, &mut Resources::new());
        for (d, o) in
            out.data_as_u8_slice_mut().chunks_mut(4).zip(overlay.data_as_u8_slice().chunks(4))
        {
            let keep = 255 - o[3] as u32;
            for k in 0..4 {
                d[k] = (o[k] as u32 + d[k] as u32 * keep / 255) as u8;
            }
        }
    }
    let from = above * w as usize * 4;
    out.data_as_u8_slice_mut()[from..].copy_from_slice(&held.data_as_u8_slice()[from..]);
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn solid(w: u16, h: u16, rgb: [u8; 3]) -> Pixmap {
        let mut pixmap = Pixmap::new(w, h);
        pixmap
            .data_as_u8_slice_mut()
            .chunks_mut(4)
            .for_each(|p| p.copy_from_slice(&[rgb[0], rgb[1], rgb[2], 255]));
        pixmap
    }

    fn pixel(pixmap: &Pixmap, x: usize, y: usize) -> [u8; 3] {
        let at = (y * pixmap.width() as usize + x) * 4;
        let d = pixmap.data_as_u8_slice();
        [d[at], d[at + 1], d[at + 2]]
    }

    #[test]
    fn a_picture_is_fitted_16_9_on_the_background_of_the_held_picture() {
        let held = solid(160, 90, [10, 20, 30]);
        // A square picture: it fills the height, and the sides stay background.
        let picture = crate::encode::png(solid(10, 10, [200, 0, 0]));
        let out = still(&held, Some(&picture), &[], 0.0).unwrap();
        assert_eq!(pixel(&out, 80, 45), [200, 0, 0]);
        assert_eq!(pixel(&out, 5, 45), [10, 20, 30]);
        assert_eq!(pixel(&out, 155, 45), [10, 20, 30]);
    }

    #[test]
    fn the_notice_band_of_the_held_picture_stays_under_a_picture() {
        // The bottom 5 rows of 100 are the band (0.4 of 8 units), with the notice in them.
        let mut held = solid(160, 100, [10, 20, 30]);
        let band = 95 * 160 * 4;
        held.data_as_u8_slice_mut()[band..]
            .chunks_mut(4)
            .for_each(|p| p.copy_from_slice(&[9, 9, 9, 255]));
        let picture = crate::encode::png(solid(16, 9, [200, 0, 0]));
        let out = still(&held, Some(&picture), &[], 0.4).unwrap();
        assert_eq!(pixel(&out, 80, 47), [200, 0, 0]);
        // The picture keeps its shape above the band: 160 by 90 in the 95 rows.
        assert_eq!(pixel(&out, 80, 91), [200, 0, 0]);
        assert_eq!(pixel(&out, 80, 94), [10, 20, 30]);
        assert_eq!(pixel(&out, 80, 95), [9, 9, 9]);
        assert_eq!(pixel(&out, 80, 99), [9, 9, 9]);
    }

    #[test]
    fn with_no_picture_and_no_lines_the_held_picture_stays() {
        let held = solid(32, 18, [1, 2, 3]);
        let out = still(&held, None, &[], 0.0).unwrap();
        assert_eq!(pixel(&out, 16, 9), [1, 2, 3]);
    }

    #[test]
    fn a_card_draws_its_lines_on_the_background() {
        let held = solid(854, 480, [10, 20, 30]);
        let out = still(&held, None, &["a test pattern", "clips/demo.mp4 · 1.6 s"], 0.0).unwrap();
        assert_eq!(pixel(&out, 2, 2), [10, 20, 30]);
        let lit = out.data_as_u8_slice().chunks(4).filter(|p| p[..3] != [10, 20, 30]).count();
        assert!(lit > 500, "the text has pixels: {lit}");
    }

    #[test]
    fn a_file_that_is_no_picture_is_an_error() {
        let held = solid(16, 9, [0, 0, 0]);
        assert!(still(&held, Some(b"not a picture"), &[], 0.0).is_err());
    }
}
