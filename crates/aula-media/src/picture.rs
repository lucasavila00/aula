//! The pictures of a scene (`m.Image`). A picture is one still, so the file that the engine
//! draws has what every viewer shows the same way: a GIF is cut after its first frame; an
//! animated PNG or WebP, a JPEG with an EXIF rotation, and an SVG whose picture depends on the
//! viewer (scripts, animation, text, other files) are refused, with the fix.

use std::borrow::Cow;

use aula_diagnostic::count;
use roxmltree::{Document, Node, ParsingOptions};

use crate::bytes::{Bytes, be16, be32, byte, bytes, has_at, le16, le32};

/// The most pixels of one picture (its width times its height).
pub const MAX_PICTURE_PIXELS: u64 = 36_000_000;

/// The formats of a picture, for the messages.
const PICTURE_FORMATS: &str = "PNG, JPEG, WebP, GIF (its first frame) or SVG";

/// The format of the file of a picture.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PictureFormat {
    /// PNG.
    Png,
    /// JPEG.
    Jpeg,
    /// WebP.
    WebP,
    /// GIF.
    Gif,
    /// SVG.
    Svg,
}

impl PictureFormat {
    /// The format of `bytes`, by what they start with. An SVG file is text with no fixed start, so bytes that start as no
    /// other format are [`PictureFormat::Svg`], and only the parser says if they are one.
    pub fn of(bytes: &[u8]) -> PictureFormat {
        PictureFormat::of_pixels(bytes).unwrap_or(PictureFormat::Svg)
    }

    /// The format of a file of pixels, or None.
    pub(crate) fn of_pixels(b: &(impl Bytes + ?Sized)) -> Option<PictureFormat> {
        if has_at(b, 0, b"\x89PNG\r\n\x1a\n") {
            return Some(PictureFormat::Png);
        }
        if has_at(b, 0, &[0xff, 0xd8, 0xff]) {
            return Some(PictureFormat::Jpeg);
        }
        if has_at(b, 0, b"RIFF") && has_at(b, 8, b"WEBP") {
            return Some(PictureFormat::WebP);
        }
        (has_at(b, 0, b"GIF87a") || has_at(b, 0, b"GIF89a")).then_some(PictureFormat::Gif)
    }
}

/// A picture that the engine draws: the media type, the size in pixels (for an SVG, the size
/// that it says), and the bytes of the still.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DrawablePicture<'a> {
    /// `image/png`, `image/jpeg`, `image/webp`, `image/gif` or `image/svg+xml`.
    pub mime: &'static str,
    /// The width in pixels.
    pub width: u64,
    /// The height in pixels.
    pub height: u64,
    /// The bytes of the still.
    pub bytes: Cow<'a, [u8]>,
}

type Found<'a> = Result<DrawablePicture<'a>, String>;

/// The picture that the file `bytes` is, or why aula cannot draw it (a problem that fits after
/// the path of the file).
pub fn probe_picture(bytes: &[u8]) -> Found<'_> {
    let found = probe_format(bytes)?;
    if found.width < 1 || found.height < 1 {
        return Err("has no size".into());
    }
    if found.width * found.height > MAX_PICTURE_PIXELS {
        return Err(format!(
            "is {}×{} pixels, and the limit is {}",
            count(found.width),
            count(found.height),
            count(MAX_PICTURE_PIXELS)
        ));
    }
    Ok(found)
}

fn probe_format(b: &[u8]) -> Found<'_> {
    match PictureFormat::of(b) {
        PictureFormat::Png => probe_png(b),
        PictureFormat::Jpeg => probe_jpeg(b),
        PictureFormat::WebP => probe_webp(b),
        PictureFormat::Gif => probe_gif(b),
        PictureFormat::Svg => probe_svg(b)
            .unwrap_or_else(|| Err(format!("has an unknown format: aula draws {PICTURE_FORMATS}"))),
    }
}

// --- PNG ------------------------------------------------------------------------------------

fn probe_png(b: &[u8]) -> Found<'_> {
    if b.len() < 33 || !has_at(b, 12, b"IHDR") {
        return Err("is not a complete PNG file".into());
    }
    let mut at = 8;
    let mut ended = false;
    while let Some(rest) = b.get(at..).filter(|rest| rest.len() >= 12) {
        // The length of its data, its kind, its data and a check sum.
        let size = (be32(rest, 0)? as usize).saturating_add(12);
        let Some(chunk) = rest.get(..size) else { break };
        let kind = &chunk[4..8];
        if matches!(kind, b"acTL" | b"fcTL" | b"fdAT") {
            return Err("is an animated PNG: aula draws one still, so save a still PNG".into());
        }
        at += size;
        if kind == b"IEND" {
            ended = true;
            break;
        }
    }
    if !ended {
        return Err("is cut short: it is not a complete PNG file".into());
    }
    Ok(DrawablePicture {
        mime: "image/png",
        width: be32(b, 16)?.into(),
        height: be32(b, 20)?.into(),
        bytes: Cow::Borrowed(b),
    })
}

// --- JPEG -----------------------------------------------------------------------------------

/// The EXIF orientation that the APP1 segment `data` has.
fn exif_orientation(data: &[u8]) -> Option<u16> {
    let tiff = data.strip_prefix(b"Exif\0\0")?;
    let little = tiff.starts_with(b"II");
    let u16_at = |b: &[u8], at| if little { le16(b, at) } else { be16(b, at) }.ok();
    let ifd = if little { le32(tiff, 4) } else { be32(tiff, 4) }.ok()? as usize;
    let ifd = tiff.get(ifd..)?;
    let mut entries = ifd.get(2..)?.as_chunks::<12>().0.iter().take(u16_at(ifd, 0)?.into());
    u16_at(entries.find(|entry| u16_at(*entry, 0) == Some(0x0112))?, 8)
}

fn probe_jpeg(b: &[u8]) -> Found<'_> {
    let mut at = 2;
    let mut orientation = 1;
    while at + 4 <= b.len() {
        if byte(b, at)? != 0xff {
            return Err("is not a complete JPEG file".into());
        }
        let marker = byte(b, at + 1)?;
        if marker == 0xff {
            at += 1;
            continue;
        }
        if marker == 0xd8 || marker == 0x01 || (0xd0..=0xd7).contains(&marker) {
            at += 2;
            continue;
        }
        let end = at + 2 + usize::from(be16(b, at + 2)?);
        if end > b.len() {
            return Err("is cut short: it is not a complete JPEG file".into());
        }
        if marker == 0xe1 && orientation == 1 {
            orientation = exif_orientation(&b[at + 4..end]).unwrap_or(1);
        }
        if matches!(marker, 0xc3 | 0xc5 | 0xc6 | 0xc7 | 0xc9 | 0xca | 0xcb | 0xcd | 0xce | 0xcf) {
            return Err("is a kind of JPEG that aula does not draw (lossless or arithmetic): save it as a normal JPEG".into());
        }
        if matches!(marker, 0xc0..=0xc2) {
            if byte(b, at + 4)? != 8 {
                return Err("has more than 8 bits for each color: save it as a normal JPEG".into());
            }
            let components = byte(b, at + 9)?;
            if components != 1 && components != 3 {
                return Err("is not RGB or gray (a CMYK file): save it as RGB, so every viewer shows the same colors".into());
            }
            if orientation != 1 {
                return Err(format!(
                    "has an EXIF orientation ({orientation}): turn the picture upright and save it again, so every viewer shows it the same way"
                ));
            }
            return Ok(DrawablePicture {
                mime: "image/jpeg",
                width: be16(b, at + 7)?.into(),
                height: be16(b, at + 5)?.into(),
                bytes: Cow::Borrowed(b),
            });
        }
        if marker == 0xda {
            break;
        }
        at = end;
    }
    Err("is cut short: it is not a complete JPEG file".into())
}

// --- WebP -----------------------------------------------------------------------------------

fn probe_webp(b: &[u8]) -> Found<'_> {
    let kind = bytes(b, 12)?;
    let picture = |width: u32, height: u32| DrawablePicture {
        mime: "image/webp",
        width: u64::from(width),
        height: u64::from(height),
        bytes: Cow::Borrowed(b),
    };
    if &kind == b"VP8X" {
        if byte(b, 20)? & 0x02 != 0 {
            return Err(
                "is an animated WebP: aula draws one still, so save a still WebP (or a PNG)".into(),
            );
        }
        // Two numbers of three bytes.
        return Ok(picture((le32(b, 24)? & 0xff_ffff) + 1, (le32(b, 26)? >> 8) + 1));
    }
    if &kind == b"VP8L" && has_at(b, 20, &[0x2f]) {
        let bits = le32(b, 21)?;
        return Ok(picture((bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1));
    }
    if &kind == b"VP8 " && has_at(b, 23, &[0x9d, 0x01]) {
        return Ok(picture((le16(b, 26)? & 0x3fff).into(), (le16(b, 28)? & 0x3fff).into()));
    }
    Err("is not a complete WebP file".into())
}

// --- GIF ------------------------------------------------------------------------------------

/// The offset after the sub-blocks that start at `start`.
fn after_blocks(b: &[u8], start: usize) -> usize {
    let mut at = start;
    while at < b.len() {
        let size = usize::from(b[at]);
        at += 1 + size;
        if size == 0 {
            return at;
        }
    }
    b.len() + 1
}

/// The size of a color table that `flags` says.
fn table(flags: u8) -> usize {
    if flags & 0x80 != 0 { 3 * (1 << ((flags & 7) + 1)) } else { 0 }
}

fn probe_gif(b: &[u8]) -> Found<'_> {
    let mut at = 13 + table(byte(b, 10)?);
    while at < b.len() {
        match b[at] {
            0x21 => at = after_blocks(b, at + 2),
            0x2c => {
                at += 10 + table(byte(b, at + 9)?) + 1;
                at = after_blocks(b, at);
                if at > b.len() {
                    break;
                }
                let mut bytes = b[..at].to_vec();
                bytes.push(0x3b);
                return Ok(DrawablePicture {
                    mime: "image/gif",
                    width: le16(b, 6)?.into(),
                    height: le16(b, 8)?.into(),
                    bytes: Cow::Owned(bytes),
                });
            }
            _ => break,
        }
    }
    Err("is cut short: it has no complete first frame".into())
}

// --- SVG ------------------------------------------------------------------------------------

/// The XML namespace of SVG.
const SVG: &str = "http://www.w3.org/2000/svg";

/// Why an SVG file whose content is `node` depends on the viewer, or None.
fn refused(node: Node<'_, '_>) -> Option<&'static str> {
    if node.pi().is_some_and(|pi| pi.target == "xml-stylesheet") {
        return Some(
            "refers to another file (xml-stylesheet): the SVG file must hold all of its picture",
        );
    }
    if node.is_text()
        && node.parent_element().is_some_and(|parent| parent.tag_name().name() == "style")
    {
        return node.text().and_then(refused_css);
    }
    // resvg also draws a file that leaves the namespace out.
    if node.tag_name().namespace().is_some_and(|namespace| namespace != SVG) {
        return None;
    }
    match node.tag_name().name() {
        "script" => Some("has a <script>: aula draws a picture, not a program"),
        "foreignObject" => {
            Some("has a <foreignObject>: its content is not drawn the same way everywhere")
        }
        "set" | "animate" | "animateColor" | "animateMotion" | "animateTransform" => {
            Some("has an animation (<animate>, <set>): aula draws one still")
        }
        "image" => Some("has an <image>: put the picture in the scene as its own m.Image"),
        "text" | "tspan" | "textPath" => Some(
            "has text: turn the text into paths in the editor, so every viewer draws the same letters",
        ),
        _ if node.attributes().any(|a| a.name() == "href" && !a.value().starts_with('#')) => {
            Some("refers to another file or URL (href): the SVG file must hold all of its picture")
        }
        _ => node.attributes().find_map(|a| refused_css(a.value())),
    }
}

/// Why an SVG file with this CSS (a style sheet, or the value of an attribute) depends on the
/// viewer, or None.
fn refused_css(css: &str) -> Option<&'static str> {
    let css = css.to_ascii_lowercase();
    if css.contains("@keyframes") {
        return Some("has a CSS animation (@keyframes): aula draws one still");
    }
    let outer = |url: &str| !url.trim_start_matches([' ', '"', '\'']).starts_with('#');
    if css.contains("@import") || css.split("url(").skip(1).any(outer) {
        return Some("refers to another file or URL: the SVG file must hold all of its picture");
    }
    None
}

/// A length above 0 in pixels (`200`, `1.5e2`, `200px`), or None.
fn pixels(length: &str) -> Option<f64> {
    let number = length.trim().trim_end_matches("px").trim_end().parse::<f64>().ok()?;
    (number.is_finite() && number > 0.0).then_some(number)
}

/// The size that the `<svg>` element `root` says, in pixels.
fn svg_size(root: Node<'_, '_>) -> Result<(f64, f64), &'static str> {
    if let (None, None) = (root.attribute("width"), root.attribute("height")) {
        let view_box = root.attribute("viewBox").unwrap_or_default();
        let numbers: Vec<&str> =
            view_box.split([' ', ',', '\t', '\n', '\r']).filter(|word| !word.is_empty()).collect();
        return match numbers[..] {
            [_, _, width, height] => pixels(width).zip(pixels(height)),
            _ => None,
        }
        .ok_or("has no size: give the <svg> a width and a height, or a viewBox");
    }
    let length = |name| root.attribute(name).and_then(pixels);
    length("width").zip(length("height")).ok_or("has a width and a height that are not both a number of pixels (50% and 2cm change with the viewer): write width=\"200\" height=\"100\"")
}

/// The picture of an SVG file, or None when the bytes are not one.
fn probe_svg(b: &[u8]) -> Option<Found<'_>> {
    let text = std::str::from_utf8(b).ok()?;
    let options = ParsingOptions { allow_dtd: true, ..ParsingOptions::default() };
    let file = match Document::parse_with_options(text, options) {
        Ok(file) => file,
        Err(e) => return text.contains("<svg").then(|| Err(format!("does not parse as SVG: {e}"))),
    };
    let root = file.root_element();
    if root.tag_name().name() != "svg" {
        return None;
    }
    if let Some(problem) = file.root().descendants().find_map(refused) {
        return Some(Err(problem.into()));
    }
    Some(svg_size(root).map_err(Into::into).map(|(width, height)| DrawablePicture {
        mime: "image/svg+xml",
        width: width.round().max(1.0) as u64,
        height: height.round().max(1.0) as u64,
        bytes: Cow::Borrowed(b),
    }))
}

#[cfg(test)]
mod tests;
