//! The caption of `aula export`: the caption line of the player (`.caption` in
//! packages/aula-player/src/app.css) drawn over a transparent picture of the frame's size, in the
//! house font: one rounded box, its lines centred, its bottom edge `bottom` pixels above the
//! bottom of the frame. The CLI gives the sizes in pixels of the frame.

use aula_mobject::text::{FaceStyle, HOUSE, line_metrics, shape_text};
use vello_cpu::color::{AlphaColor, Srgb};
use vello_cpu::kurbo::{Affine, BezPath, RoundedRect, Shape};
use vello_cpu::{Pixmap, RenderContext, Resources};

/// The look of a caption, in pixels of the frame. Colours are `0xRRGGBBAA`.
pub(crate) struct Style {
    pub(crate) size: f64,
    pub(crate) line_height: f64,
    pub(crate) padding_x: f64,
    pub(crate) padding_y: f64,
    pub(crate) radius: f64,
    pub(crate) bottom: f64,
    pub(crate) color: u32,
    pub(crate) background: u32,
}

fn paint(rgba: u32) -> AlphaColor<Srgb> {
    let [r, g, b, a] = rgba.to_be_bytes().map(|c| f32::from(c) / 255.0);
    AlphaColor::new([r, g, b, a])
}

/// The caption `text` (lines joined with `\n`) on a transparent `width`×`height` picture. An
/// empty text is the transparent picture alone.
pub(crate) fn caption(text: &str, width: u16, height: u16, s: &Style) -> Result<Pixmap, String> {
    if text.is_empty() {
        return Ok(Pixmap::new(width, height));
    }
    let face = FaceStyle { font: Some(HOUSE.to_string()), ..Default::default() };
    let (ascent, descent) = line_metrics(&face).map_err(|e| e.to_string())?;
    let lines = text
        .split('\n')
        .map(|line| shape_text(line, &face).map_err(|e| e.to_string()))
        .collect::<Result<Vec<_>, _>>()?;
    let widest = lines.iter().map(|l| l.width).fold(0.0, f64::max) * s.size;
    let (w, h) = (f64::from(width), f64::from(height));
    let box_w = widest + 2.0 * s.padding_x;
    let box_h = lines.len() as f64 * s.line_height + 2.0 * s.padding_y;
    let (x0, y1) = ((w - box_w) / 2.0, h - s.bottom);
    let y0 = y1 - box_h;
    let mut ctx = RenderContext::new(width, height);
    ctx.set_paint(paint(s.background));
    ctx.fill_path(&RoundedRect::new(x0, y0, x0 + box_w, y1, s.radius).to_path(0.1));
    ctx.set_paint(paint(s.color));
    // CSS centres the content box of the font (ascent + descent) in each line box.
    let lead = (s.line_height - (ascent + descent) * s.size) / 2.0;
    for (i, line) in lines.iter().enumerate() {
        let x = (w - line.width * s.size) / 2.0;
        let baseline = y0 + s.padding_y + i as f64 * s.line_height + lead + ascent * s.size;
        let at = Affine::translate((x, baseline)) * Affine::scale_non_uniform(s.size, -s.size);
        for glyph in &line.glyphs {
            let path = BezPath::from_svg(glyph).map_err(|e| e.to_string())?;
            ctx.fill_path(&(at * path));
        }
    }
    let mut out = Pixmap::new(width, height);
    ctx.flush();
    ctx.render(&mut out, &mut Resources::new());
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    const STYLE: Style = Style {
        size: 27.0,
        line_height: 36.45,
        padding_x: 18.0,
        padding_y: 6.0,
        radius: 9.0,
        bottom: 58.0,
        color: 0xffff_ffff,
        background: 0x0000_00c7,
    };

    /// The rows and the columns that have a pixel that is not transparent.
    fn extent(p: &Pixmap) -> (usize, usize, usize, usize) {
        let w = p.width() as usize;
        let (mut x0, mut y0, mut x1, mut y1) = (usize::MAX, usize::MAX, 0, 0);
        for (i, px) in p.data_as_u8_slice().chunks(4).enumerate() {
            if px[3] > 0 {
                let (x, y) = (i % w, i / w);
                (x0, y0, x1, y1) = (x0.min(x), y0.min(y), x1.max(x), y1.max(y));
            }
        }
        (x0, y0, x1, y1)
    }

    #[test]
    fn one_centred_box_above_the_bottom_edge_with_the_text_in_it() {
        let one = caption("A square", 1280, 720, &STYLE).unwrap();
        let two = caption("A square\nwith sides of one unit.", 1280, 720, &STYLE).unwrap();
        let (x0, y0, x1, y1) = extent(&two);
        // The box ends `bottom` pixels above the bottom edge, and is centred.
        assert_eq!(y1, 720 - 58 - 1);
        assert!((x0 as i64 + x1 as i64 - 1279).abs() <= 1, "{x0} {x1}");
        // Two lines: one line box higher, the same bottom edge.
        let (_, top, _, bottom) = extent(&one);
        assert_eq!(bottom, y1);
        assert!(((top - y0) as f64 - STYLE.line_height).abs() <= 1.0);
        // The box is the background colour, and the text is white in it.
        let at = |p: &Pixmap, x: usize, y: usize| {
            let i = (y * 1280 + x) * 4;
            p.data_as_u8_slice()[i..i + 4].to_vec()
        };
        assert_eq!(at(&two, x0 + 2, (y0 + y1) / 2), vec![0, 0, 0, 0xc7]);
        let row = (y0..=y1).find(|&y| (x0..=x1).any(|x| at(&two, x, y)[0] > 200)).unwrap();
        assert!(row > y0);
        assert_eq!(at(&two, 5, 5), vec![0, 0, 0, 0]);
        assert_eq!(
            extent(&caption("", 1280, 720, &STYLE).unwrap()),
            (usize::MAX, usize::MAX, 0, 0)
        );
    }
}
