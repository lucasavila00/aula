//! The PNG encoder of every picture of the renderer: frames, review stills, the stills of an
//! `embed` and contact sheets. It keeps the pixels of `Pixmap::into_png` (RGB when every pixel is
//! opaque, else straight RGBA) and compresses with fdeflate (`png::Compression::Fast`): a review
//! writes hundreds of pictures, and the default deflate took most of its time (#1170).

use vello_cpu::peniko::ImageAlphaType;
use vello_cpu::{Pixels, Pixmap};

/// `pixmap` as a PNG file.
pub(crate) fn png(pixmap: Pixmap) -> Vec<u8> {
    let (width, height) = (u32::from(pixmap.width()), u32::from(pixmap.height()));
    let (color, data) = match pixmap.try_take_rgb8(ImageAlphaType::Alpha) {
        Pixels::Rgb8(data) => (png::ColorType::Rgb, data),
        Pixels::Rgba8(data) => (png::ColorType::Rgba, data),
    };
    let mut out = Vec::new();
    let mut encoder = png::Encoder::new(&mut out, width, height);
    encoder.set_color(color);
    encoder.set_depth(png::BitDepth::Eight);
    encoder.set_compression(png::Compression::Fast);
    let mut writer = encoder.write_header().expect("a PNG header encodes into memory");
    writer.write_image_data(&data).expect("the pixels fill the picture");
    writer.finish().expect("a PNG file encodes into memory");
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A picture with opaque, transparent and half transparent pixels in every channel.
    fn pattern(width: u16, height: u16, opaque: bool) -> Pixmap {
        let mut pixmap = Pixmap::new(width, height);
        for (i, p) in pixmap.data_as_u8_slice_mut().chunks_mut(4).enumerate() {
            let a = if opaque { 255 } else { (i * 37 % 256) as u8 };
            let c = |k: usize| ((i * (k + 3) * 11 % 256) as u32 * a as u32 / 255) as u8;
            p.copy_from_slice(&[c(0), c(1), c(2), a]);
        }
        pixmap
    }

    #[test]
    fn the_png_decodes_to_the_pixels_of_into_png() {
        for opaque in [true, false] {
            let pixmap = pattern(97, 41, opaque);
            let decode = |png: Vec<u8>| Pixmap::from_png(std::io::Cursor::new(png)).unwrap();
            let ours = decode(png(pixmap.clone()));
            let theirs = decode(pixmap.clone().into_png().unwrap());
            assert_eq!((ours.width(), ours.height()), (97, 41));
            assert_eq!(ours.data_as_u8_slice(), theirs.data_as_u8_slice(), "opaque: {opaque}");
            if opaque {
                // An opaque picture comes back as it was drawn.
                assert_eq!(ours.data_as_u8_slice(), pixmap.data_as_u8_slice());
            }
        }
    }
}
