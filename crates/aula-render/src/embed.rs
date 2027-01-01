//! What a review still shows of a clip (`embed`), below screen space: the picture of a sound, or a
//! card with the note, the path and the length of a video. The clip itself is not decoded.

use aula_scene::texture::PictureSource;
use vello_cpu::color::{AlphaColor, Srgb};
use vello_cpu::kurbo::{Affine, Rect};
use vello_cpu::{Image, ImageSource, Pixmap, RenderContext, Resources};

use crate::picture::{SAMPLER, pixmap};
use crate::player::put;

/// Draws `picture` in the top `h` rows of a still of `w` columns: as large as they hold, in their middle.
fn draw_fitted(ctx: &mut RenderContext, picture: &[u8], (w, h): (u32, u32)) -> Result<(), String> {
    let picture = PictureSource::decode(picture)?;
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

/// What a still shows of a clip.
#[derive(Clone, Copy, Debug)]
pub enum ClipPicture<'a> {
    /// A PNG or JPEG file.
    Picture(&'a [u8]),
    /// The lines of a card, the first one big.
    Card(&'a [&'a str]),
}

/// Draws `clip` on `pixmap` in place of the world: the colour `background` on the whole frame, and
/// the picture fitted above the notice band, which is always reserved.
///
/// # Errors
///
/// The picture does not decode.
pub(crate) fn draw(
    clip: &ClipPicture<'_>,
    background: [f32; 3],
    (ctx, pixmap): (&mut RenderContext, &mut Pixmap),
    resources: &mut Resources,
) -> Result<(), String> {
    let (w, h) = (pixmap.width(), pixmap.height());
    let [r, g, b] = background;
    ctx.reset();
    ctx.set_paint(AlphaColor::<Srgb>::new([r, g, b, 1.0]));
    ctx.fill_rect(&Rect::new(0.0, 0.0, w.into(), h.into()));
    match clip {
        ClipPicture::Picture(file) => {
            let band = aula_mobject::NOTICE_BAND / aula_mobject::FRAME_HEIGHT * f64::from(h);
            draw_fitted(ctx, file, (w.into(), u32::from(h) - band.round() as u32))?;
        }
        ClipPicture::Card(lines) => draw_card(ctx, lines),
    }
    put(ctx, pixmap, resources, false);
    Ok(())
}

/// Draws the lines of a card.
fn draw_card(ctx: &mut RenderContext, lines: &[&str]) {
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
        crate::sheet::fill(ctx, &mob, (0.0, 0.0));
        y -= 0.7;
    }
}
