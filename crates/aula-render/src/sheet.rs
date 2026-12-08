//! Contact sheets: review stills tiled with their names.

use aula_core::{PIXEL_HEIGHT, PIXEL_WIDTH, SCALE, UL};
use vello_cpu::color::{AlphaColor, Srgb};
use vello_cpu::kurbo::{BezPath, Rect};
use vello_cpu::{Pixmap, RenderContext, Resources};

/// Fills `mob`'s outlines (pixel units, origin at `offset`) in its fill colour.
pub(crate) fn fill(ctx: &mut RenderContext, mob: &aula_core::Mob, offset: (f64, f64)) {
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

fn load(name: &str, png: &[u8]) -> Result<Pixmap, String> {
    Pixmap::from_png(std::io::Cursor::new(png)).map_err(|e| format!("{name}: {e}"))
}

/// One sheet that tiles `tiles` (name, PNG bytes) `cols`×`rows` with their names, the
/// size of the first tile each, as a PNG file.
pub(crate) fn tile(tiles: &[(&str, &[u8])], cols: u32, rows: u32) -> Result<Vec<u8>, String> {
    let Some(&(name, png)) = tiles.first() else { return Err("no stills".into()) };
    if tiles.len() > (cols * rows) as usize {
        return Err(format!("{} stills do not fit in {cols}×{rows}", tiles.len()));
    }
    let first = load(name, png)?;
    let (w, h) = (first.width() as usize, first.height() as usize);
    let (sw, sh) = (w * cols as usize, h * rows as usize);
    // The tiles, copied row by row onto black.
    let mut sheet = Pixmap::new(sw as u16, sh as u16);
    sheet.data_as_u8_slice_mut().chunks_mut(4).for_each(|p| p.copy_from_slice(&[0, 0, 0, 255]));
    let mut labels = RenderContext::new(sw as u16, sh as u16);
    for (i, &(name, png)) in tiles.iter().enumerate() {
        let image = load(name, png)?;
        let (x, y) = (i % cols as usize * w, i / cols as usize * h);
        let (src, dst) = (image.data_as_u8_slice(), sheet.data_as_u8_slice_mut());
        let iw = (image.width() as usize).min(w);
        for row in 0..(image.height() as usize).min(h) {
            let from = row * image.width() as usize * 4;
            let to = ((y + row) * sw + x) * 4;
            dst[to..to + iw * 4].copy_from_slice(&src[from..from + iw * 4]);
        }
        // The name in yellow on a black strip, top-left.
        let mob = aula_core::text::text_styled(
            name,
            14.0,
            aula_core::color::YELLOW,
            &aula_core::text::TextStyle::of(aula_core::text::FaceStyle {
                font: Some(aula_core::text::HOUSE.to_string()),
                ..Default::default()
            }),
        )
        .expect("a review picture: the house font, named")
        .to_corner(UL, 0.08);
        let right = PIXEL_WIDTH as f64 / 2.0 + mob.right() * SCALE + 4.0;
        let bottom = PIXEL_HEIGHT as f64 / 2.0 - mob.bottom() * SCALE + 4.0;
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
    Ok(sheet.into_png().expect("a PNG file encodes into memory"))
}
