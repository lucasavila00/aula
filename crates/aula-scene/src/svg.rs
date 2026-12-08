//! The SVG pictures of a scene (`m.Image("logo.svg")`), with the feature `svg`. An SVG file is
//! one picture. The engine parses it when `m.Image` makes it, so `aula check` reports a file
//! that resvg cannot draw, and the export (crates/aula-render) draws it with resvg at the size
//! it shows, with the same parser.

pub use resvg::tiny_skia::Pixmap;
pub use resvg::usvg::Tree;

/// The largest side of a rasterized SVG, in pixels.
pub const MAX_SIDE: f64 = 8192.0;

/// The tree of the SVG file `bytes`, or why aula cannot draw it (a problem that fits after the
/// name of the file).
pub fn parse(bytes: &[u8]) -> Result<Tree, String> {
    let tree = Tree::from_data(bytes, &resvg::usvg::Options::default())
        .map_err(|e| format!("does not parse as SVG: {e}"))?;
    if !tree.root().has_children() {
        return Err(
            "draws nothing: resvg finds no shape in it that it can draw (paths, basic shapes, \
             fills, strokes, gradients and patterns)"
                .into(),
        );
    }
    Ok(tree)
}

/// The size in pixels at which to rasterize a picture of `size` own pixels that is drawn with
/// a transform whose first two columns have the lengths `across` and `down`: the size it shows,
/// rounded up, from 1 to [`MAX_SIDE`].
pub fn drawn_size((w, h): (f64, f64), across: f64, down: f64) -> (u16, u16) {
    let side = |x: f64| if x.is_finite() { x.ceil().clamp(1.0, MAX_SIDE) as u16 } else { 1 };
    (side(w * across), side(h * down))
}

/// `tree` stretched to `w`×`h` pixels, as premultiplied RGBA.
pub fn rasterize(tree: &Tree, (w, h): (u16, u16)) -> Pixmap {
    let mut target =
        Pixmap::new(u32::from(w.max(1)), u32::from(h.max(1))).expect("a size of 1 or more pixels");
    let size = tree.size();
    let transform = resvg::tiny_skia::Transform::from_scale(
        f32::from(w.max(1)) / size.width(),
        f32::from(h.max(1)) / size.height(),
    );
    resvg::render(tree, transform, &mut target.as_mut());
    target
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_that_does_not_parse_or_draws_nothing_is_an_error() {
        let error = parse(b"<svg xmlns=\"http://www.w3.org/2000/svg\"><rect").unwrap_err();
        assert!(error.starts_with("does not parse as SVG"), "{error}");
        let empty = br#"<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>"#;
        assert!(parse(empty).unwrap_err().starts_with("draws nothing"));
    }

    #[test]
    fn a_tree_is_drawn_stretched_to_the_size() {
        let svg = br##"<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"><rect width="1" height="2" fill="#ff0000"/></svg>"##;
        let pixmap = rasterize(&parse(svg).unwrap(), (8, 4));
        let at = |x: u32, y: u32| pixmap.pixel(x, y).unwrap();
        assert_eq!((at(1, 2).red(), at(1, 2).alpha()), (255, 255));
        assert_eq!(at(6, 2).alpha(), 0);
    }
}
