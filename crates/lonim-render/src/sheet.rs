//! Contact sheets: review stills tiled with their names.

use std::path::{Path, PathBuf};

use lonim_core::{FRAME_HEIGHT, FRAME_WIDTH, SCALE, UL};
use vello_cpu::color::{AlphaColor, Srgb};
use vello_cpu::kurbo::{BezPath, Rect};
use vello_cpu::{Pixmap, RenderContext, Resources};

use crate::encode::ffmpeg;

fn clear(folder: &Path, keep: impl Fn(&str) -> bool) -> Result<(), String> {
    std::fs::create_dir_all(folder).map_err(|e| format!("{}: {e}", folder.display()))?;
    for entry in std::fs::read_dir(folder).map_err(|e| e.to_string())?.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if entry.path().is_file() && !keep(&name) {
            std::fs::remove_file(entry.path()).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

/// Fills `mob`'s outlines (pixel units, origin at `offset`) in its fill colour.
fn fill(ctx: &mut RenderContext, mob: &lonim_core::Mob, offset: (f64, f64)) {
    for m in mob.family() {
        let n = m.node();
        if n.path.is_empty() || n.style.fill_opacity <= 0.0 {
            continue;
        }
        let at = |p: [f64; 2]| {
            (
                offset.0 + (p[0] + FRAME_WIDTH / 2.0) * SCALE,
                offset.1 + (FRAME_HEIGHT / 2.0 - p[1]) * SCALE,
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

fn load(p: &Path) -> Result<Pixmap, String> {
    let file = std::fs::File::open(p).map_err(|e| format!("{}: {e}", p.display()))?;
    Pixmap::from_png(std::io::BufReader::new(file)).map_err(|e| format!("{}: {e}", p.display()))
}

/// Writes `sheet-NN.jpg` files that tile `frames` `cols`×`rows` with their names into
/// `folder` (old sheets removed); returns their paths.
pub fn tile(
    frames: &[PathBuf],
    folder: &Path,
    cols: u32,
    rows: u32,
) -> Result<Vec<PathBuf>, String> {
    clear(folder, |name| !(name.starts_with("sheet-") && name.ends_with(".jpg")))?;
    let mut outputs = Vec::new();
    for (page, batch) in frames.chunks((cols * rows) as usize).enumerate() {
        let first = load(&batch[0])?;
        let (w, h) = (first.width() as usize, first.height() as usize);
        let (sw, sh) = (w * cols as usize, h * rows as usize);
        // The tiles, copied row by row onto black.
        let mut sheet = Pixmap::new(sw as u16, sh as u16);
        sheet.data_as_u8_slice_mut().chunks_mut(4).for_each(|p| p.copy_from_slice(&[0, 0, 0, 255]));
        let mut labels = RenderContext::new(sw as u16, sh as u16);
        for (i, path) in batch.iter().enumerate() {
            let image = load(path)?;
            let (x, y) = (i % cols as usize * w, i / cols as usize * h);
            let (src, dst) = (image.data_as_u8_slice(), sheet.data_as_u8_slice_mut());
            let iw = (image.width() as usize).min(w);
            for row in 0..(image.height() as usize).min(h) {
                let from = row * image.width() as usize * 4;
                let to = ((y + row) * sw + x) * 4;
                dst[to..to + iw * 4].copy_from_slice(&src[from..from + iw * 4]);
            }
            // The name in yellow on a black strip, top-left.
            let name = path.file_stem().unwrap().to_string_lossy().to_string();
            let mob = lonim_core::text::text(&name, 14.0, lonim_core::color::YELLOW, false)
                .to_corner(UL, 0.08);
            let right = (mob.right() + FRAME_WIDTH / 2.0) * SCALE + 4.0;
            let bottom = (FRAME_HEIGHT / 2.0 - mob.bottom()) * SCALE + 4.0;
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
        let png = folder.join(format!(".sheet-{page:02}.png"));
        let bytes = sheet.into_png().map_err(|e| format!("{}: {e}", png.display()))?;
        std::fs::write(&png, bytes).map_err(|e| format!("{}: {e}", png.display()))?;
        let out = folder.join(format!("sheet-{page:02}.jpg"));
        let converted = ffmpeg([
            "-i".into(),
            png.display().to_string(),
            "-q:v".into(),
            "3".into(),
            out.display().to_string(),
        ]);
        std::fs::remove_file(&png).ok();
        converted?;
        outputs.push(out);
    }
    Ok(outputs)
}
