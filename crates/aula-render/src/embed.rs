//! The review still of an `embed`: the picture of a sound fitted 16:9 on the background, or a
//! card with the note, the path and the length of a video. The clip itself is not decoded.

use aula_texture::Source;
use vello_cpu::kurbo::{Affine, Rect};
use vello_cpu::{Image, ImageSource, Pixmap, RenderContext, Resources};

use crate::picture::{SAMPLER, pixmap};
use crate::player::put;

/// Draws `picture` in the top `h` rows of a still of `w` columns: as large as they hold, in their middle.
fn draw_fitted(ctx: &mut RenderContext, picture: &[u8], (w, h): (u32, u32)) -> Result<(), String> {
    let picture = Source::decode(picture)?;
    let (pw, ph) = picture.largest().ok_or("the picture is not a PNG or JPEG file")?;
    let (pw, ph) = (f64::from(pw), f64::from(ph));
    let scale = (f64::from(w) / pw).min(f64::from(h) / ph);
    let fitted = |side: f64, most: u32| ((side * scale).round() as u32).clamp(1, most);
    let (dw, dh) = (fitted(pw, w), fitted(ph, h));
    let level = pixmap(picture.pixels(dw, dh));
    let (lw, lh) = (f64::from(level.width()), f64::from(level.height()));
    let at = Affine::translate((f64::from((w - dw) / 2), f64::from((h - dh) / 2)));
    ctx.set_transform(at * Affine::scale_non_uniform(f64::from(dw) / lw, f64::from(dh) / lh));
    ctx.set_paint(Image { image: ImageSource::Pixmap(level.into()), sampler: SAMPLER });
    ctx.fill_rect(&Rect::new(0.0, 0.0, lw, lh));
    ctx.reset_transform();
    Ok(())
}

/// The still: `held` (the picture that stays), with `picture` (a PNG or JPEG file) fitted over
/// it on its background, or with `lines` as a card (the first line big), or `held` as it is when
/// there is neither. The notice band, always reserved at the bottom edge, stays as `held` has
/// it, and the picture fits above it: the notice shows under a clip too.
///
/// # Errors
///
/// `picture` does not decode.
pub fn still(held: &Pixmap, picture: Option<&[u8]>, lines: &[&str]) -> Result<Pixmap, String> {
    if picture.is_none() && lines.is_empty() {
        return Ok(held.clone());
    }
    let (w, h) = (held.width(), held.height());
    let background =
        [held.data_as_u8_slice()[0], held.data_as_u8_slice()[1], held.data_as_u8_slice()[2]];
    let band =
        (aula_mobject::NOTICE_BAND / aula_mobject::FRAME_HEIGHT * f64::from(h)).round() as usize;
    let above = h as usize - band;
    let mut out = Pixmap::new(w, h);
    out.data_as_u8_slice_mut()
        .chunks_mut(4)
        .for_each(|p| p.copy_from_slice(&[background[0], background[1], background[2], 255]));
    let mut ctx = RenderContext::new(w, h);
    if let Some(bytes) = picture {
        draw_fitted(&mut ctx, bytes, (w.into(), above as u32))?;
    }
    let sizes = [30.0, 18.0];
    let mut y = 0.35;
    for (i, line) in lines.iter().enumerate() {
        let size = sizes[i.min(1)];
        let color =
            if i == 0 { aula_mobject::color::WHITE } else { aula_mobject::color::PURE_YELLOW };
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
    put(&mut ctx, &mut out, &mut Resources::new(), true);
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
        let out = still(&held, Some(&picture), &[]).unwrap();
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
        let out = still(&held, Some(&picture), &[]).unwrap();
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
        let out = still(&held, None, &[]).unwrap();
        assert_eq!(pixel(&out, 16, 9), [1, 2, 3]);
    }

    #[test]
    fn a_card_draws_its_lines_on_the_background() {
        let held = solid(854, 480, [10, 20, 30]);
        let out = still(&held, None, &["a test pattern", "clips/demo.mp4 · 1.6 s"]).unwrap();
        assert_eq!(pixel(&out, 2, 2), [10, 20, 30]);
        let lit = out.data_as_u8_slice().chunks(4).filter(|p| p[..3] != [10, 20, 30]).count();
        assert!(lit > 500, "the text has pixels: {lit}");
    }

    #[test]
    fn a_file_that_is_no_picture_is_an_error() {
        let held = solid(16, 9, [0, 0, 0]);
        assert!(still(&held, Some(b"not a picture"), &[]).is_err());
    }
}
