//! Contact sheets: review stills tiled with their names.

use aula_mobject::{PIXEL_HEIGHT, PIXEL_WIDTH, SCALE, UL};
use aula_texture::Level;
use vello_cpu::color::{AlphaColor, Srgb};
use vello_cpu::kurbo::{BezPath, Rect};
use vello_cpu::{Pixmap, RenderContext, Resources};

/// Fills `mob`'s outlines (pixel units, origin at `offset`) in its fill colour.
pub(crate) fn fill(ctx: &mut RenderContext, mob: &aula_mobject::Mob, offset: (f64, f64)) {
    for m in mob.family() {
        let n = m.node();
        if n.path.is_empty() || n.style.fill_opacity <= 0.0 {
            continue;
        }
        let at = |p: [f64; 2]| {
            (
                offset.0 + PIXEL_WIDTH as f64 / 2.0 + p[0] * SCALE,
                offset.1 + PIXEL_HEIGHT as f64 / 2.0 - p[1] * SCALE,
            )
        };
        let mut path = BezPath::new();
        for sp in &n.path.subpaths {
            path.move_to(at(sp.start));
            for c in &sp.curves {
                path.curve_to(at(c[0]), at(c[1]), at(c[2]));
            }
            path.close_path();
        }
        let c = n.style.fill;
        ctx.set_paint(AlphaColor::<Srgb>::new([c.r as f32, c.g as f32, c.b as f32, 1.0]));
        ctx.fill_path(&path);
    }
}

/// One sheet that tiles `tiles` (name, picture) `cols`×`rows` with their names, as a PNG file. Each
/// picture is made `width`×`height` pixels, at most its own size, with a box filter in linear light:
/// a thin line stays visible.
///
/// # Errors
///
/// There is no tile, or the tiles do not fit.
pub fn tile(
    tiles: &[(&str, &Pixmap)],
    (cols, rows): (u32, u32),
    (width, height): (u32, u32),
) -> Result<Vec<u8>, String> {
    if tiles.is_empty() {
        return Err("no stills".into());
    }
    if tiles.len() > (cols * rows) as usize {
        return Err(format!("{} stills do not fit in {cols}×{rows}", tiles.len()));
    }
    let (w, h) = (width as usize, height as usize);
    // The black strip of a name gets smaller as its picture does, so it covers no heading. The
    // letters get smaller by less: on a small picture they are still readable.
    let scale = f64::from(width) / f64::from(PIXEL_WIDTH);
    let (sw, sh) = (w * cols as usize, h * rows as usize);
    // The tiles, copied row by row onto black.
    let mut sheet = Pixmap::new(sw as u16, sh as u16);
    sheet.data_as_u8_slice_mut().chunks_mut(4).for_each(|p| p.copy_from_slice(&[0, 0, 0, 255]));
    let mut labels = RenderContext::new(sw as u16, sh as u16);
    for (i, &(name, image)) in tiles.iter().enumerate() {
        let (x, y) = (i % cols as usize * w, i / cols as usize * h);
        let image = Level::new(
            u32::from(image.width()),
            u32::from(image.height()),
            image.data_as_u8_slice().to_vec(),
        )
        .resample(width, height);
        let dst = sheet.data_as_u8_slice_mut();
        for (row, pixels) in image.pixels.chunks(w * 4).enumerate() {
            let to = ((y + row) * sw + x) * 4;
            dst[to..to + w * 4].copy_from_slice(pixels);
        }
        // The name in yellow on a black strip, top-left.
        let mob = aula_mobject::text::text_styled(
            name,
            14.0 * scale.sqrt(),
            aula_mobject::color::PURE_YELLOW,
            &aula_mobject::text::TextStyle::of(aula_mobject::text::FaceStyle {
                font: Some(aula_mobject::text::HOUSE.to_string()),
                ..Default::default()
            }),
        )
        .expect("a review picture: the house font, named")
        .to_corner(UL, 0.08 * scale);
        let right = PIXEL_WIDTH as f64 / 2.0 + mob.right() * SCALE + 4.0 * scale;
        let bottom = PIXEL_HEIGHT as f64 / 2.0 - mob.bottom() * SCALE + 4.0 * scale;
        labels.set_paint(AlphaColor::<Srgb>::new([0.0, 0.0, 0.0, 1.0]));
        labels.fill_rect(&Rect::new(x as f64, y as f64, x as f64 + right, y as f64 + bottom));
        fill(&mut labels, &mob, (x as f64, y as f64));
    }
    let mut overlay = Pixmap::new(sw as u16, sh as u16);
    labels.flush();
    labels.render(&mut overlay, &mut Resources::new());
    // Premultiplied "over": the labels on top of the tiles.
    for (d, o) in
        sheet.data_as_u8_slice_mut().chunks_mut(4).zip(overlay.data_as_u8_slice().chunks(4))
    {
        let keep = 255 - o[3] as u32;
        for k in 0..4 {
            d[k] = (o[k] as u32 + d[k] as u32 * keep / 255) as u8;
        }
    }
    Ok(crate::encode::png(sheet))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// An opaque picture of `width`×`height`, different for each `seed`.
    fn tile_of(width: u16, height: u16, seed: usize) -> Pixmap {
        let mut pixmap = Pixmap::new(width, height);
        for (i, p) in pixmap.data_as_u8_slice_mut().chunks_mut(4).enumerate() {
            let c = |k: usize| ((i + seed * 101) * (k + 5) * 13 % 256) as u8;
            p.copy_from_slice(&[c(0), c(1), c(2), 255]);
        }
        pixmap
    }

    fn decode(png: &[u8]) -> Pixmap {
        Pixmap::from_png(std::io::Cursor::new(png)).unwrap()
    }

    /// The sheet of the drawn pictures is the sheet of their PNG files decoded again.
    #[test]
    fn a_sheet_of_pictures_is_the_sheet_of_their_decoded_png_files() {
        let names = ["L0001", "L0002", "t001.5s"];
        let pictures: Vec<Pixmap> = (0..names.len()).map(|k| tile_of(160, 90, k)).collect();
        let decoded: Vec<Pixmap> =
            pictures.iter().map(|p| decode(&crate::encode::png(p.clone()))).collect();
        let sheet = |tiles: &[Pixmap]| {
            let tiles: Vec<(&str, &Pixmap)> = names.iter().copied().zip(tiles).collect();
            decode(&tile(&tiles, (2, 2), (160, 90)).unwrap())
        };
        let (ours, theirs) = (sheet(&pictures), sheet(&decoded));
        assert_eq!((ours.width(), ours.height()), (320, 180));
        assert_eq!(ours.data_as_u8_slice(), theirs.data_as_u8_slice());
        // A tile away from its label is copied as it is.
        let at = |p: &Pixmap, x: usize, y: usize| {
            let i = (y * p.width() as usize + x) * 4;
            p.data_as_u8_slice()[i..i + 4].to_vec()
        };
        assert_eq!(at(&ours, 160 + 100, 60), at(&pictures[1], 100, 60));
    }

    #[test]
    fn too_many_tiles_or_none_are_errors() {
        let one = tile_of(16, 9, 0);
        assert!(tile(&[], (1, 1), (16, 9)).is_err());
        assert!(tile(&[("a", &one), ("b", &one)], (1, 1), (16, 9)).is_err());
    }
}
