//! The pictures of a scene (`m.Image`). A picture is one still, so the file that the engine
//! draws has what every viewer shows the same way: a GIF is cut after its first frame and a PNG
//! loses its animation chunks; an animated WebP, a JPEG with an EXIF rotation, and an SVG whose
//! picture depends on the viewer (scripts, animation, text, other files) are refused, with the
//! fix.

use std::borrow::Cow;

use crate::bytes::{ascii, be16, be32, byte, le16, le24, starts};

/// The most bytes of one picture file.
pub const MAX_PICTURE_BYTES: usize = 10 * 1024 * 1024;

/// The most pixels of one picture (its width times its height).
pub const MAX_PICTURE_PIXELS: u64 = 36_000_000;

/// The formats of a picture, for the messages.
const PICTURE_FORMATS: &str = "PNG, JPEG, WebP, GIF (its first frame) or SVG";

/// A picture that the engine draws: the media type, the size in pixels (for an SVG, the size
/// that it says), and the bytes of the still.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Picture<'a> {
    /// `image/png`, `image/jpeg`, `image/webp`, `image/gif` or `image/svg+xml`.
    pub mime: &'static str,
    /// The width in pixels.
    pub width: u64,
    /// The height in pixels.
    pub height: u64,
    /// The bytes of the still.
    pub bytes: Cow<'a, [u8]>,
}

type Found<'a> = Result<Picture<'a>, String>;

/// The picture that the file `bytes` is, or why aula cannot draw it (a problem that fits after
/// the path of the file).
pub fn probe_picture(bytes: &[u8]) -> Found<'_> {
    if bytes.len() > MAX_PICTURE_BYTES {
        return Err(crate::too_big(bytes.len(), MAX_PICTURE_BYTES));
    }
    let found = probe_format(bytes)?;
    if found.width < 1 || found.height < 1 {
        return Err("has no size".into());
    }
    if found.width * found.height > MAX_PICTURE_PIXELS {
        return Err(format!(
            "is {}×{} pixels, and the limit is {} million",
            found.width,
            found.height,
            MAX_PICTURE_PIXELS / 1_000_000
        ));
    }
    Ok(found)
}

fn probe_format(b: &[u8]) -> Found<'_> {
    if starts(b, &[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) {
        return probe_png(b);
    }
    if starts(b, &[0xff, 0xd8, 0xff]) {
        return probe_jpeg(b);
    }
    if b.len() >= 12 && ascii(b, 0, 4) == "RIFF" && ascii(b, 8, 4) == "WEBP" {
        return probe_webp(b);
    }
    if b.len() >= 10 && matches!(ascii(b, 0, 6).as_str(), "GIF87a" | "GIF89a") {
        return probe_gif(b);
    }
    if let Some(svg) = probe_svg(b) {
        return svg;
    }
    Err(format!("has an unknown format: aula draws {PICTURE_FORMATS}"))
}

// --- PNG ------------------------------------------------------------------------------------

fn probe_png(b: &[u8]) -> Found<'_> {
    if b.len() < 33 || ascii(b, 12, 4) != "IHDR" {
        return Err("is not a complete PNG file".into());
    }
    let mut kept: Vec<&[u8]> = vec![];
    let mut at: u64 = 8;
    let len = b.len() as u64;
    let mut ended = false;
    let mut animated = false;
    while at + 12 <= len {
        let end = at + 12 + be32(b, at as usize);
        if end > len {
            break;
        }
        let kind = ascii(b, at as usize + 4, 4);
        if matches!(kind.as_str(), "acTL" | "fcTL" | "fdAT") {
            animated = true;
        } else {
            kept.push(&b[at as usize..end as usize]);
        }
        at = end;
        if kind == "IEND" {
            ended = true;
            break;
        }
    }
    if !ended {
        return Err("is cut short: it is not a complete PNG file".into());
    }
    let bytes = if animated {
        let mut out = b[..8].to_vec();
        for part in kept {
            out.extend_from_slice(part);
        }
        Cow::Owned(out)
    } else {
        Cow::Borrowed(b)
    };
    Ok(Picture { mime: "image/png", width: be32(b, 16), height: be32(b, 20), bytes })
}

// --- JPEG -----------------------------------------------------------------------------------

/// The EXIF orientation of the APP1 segment at `data` (1 when it says none).
fn exif_orientation(b: &[u8], data: usize, end: usize) -> u32 {
    if ascii(b, data, 6) != "Exif\0\0" {
        return 1;
    }
    let tiff = data + 6;
    let little = ascii(b, tiff, 2) == "II";
    let u16_at = |at: usize| if little { le16(b, at) } else { be16(b, at) };
    let u32_at = |at: usize| -> u64 {
        if little {
            u64::from(u16_at(at)) + u64::from(u16_at(at + 2)) * 65536
        } else {
            u64::from(u16_at(at)) * 65536 + u64::from(u16_at(at + 2))
        }
    };
    let ifd = tiff as u64 + u32_at(tiff + 4);
    if ifd + 2 > end as u64 {
        return 1;
    }
    let ifd = ifd as usize;
    let count = u16_at(ifd) as usize;
    for i in 0..count {
        let entry = ifd + 2 + i * 12;
        if entry + 12 > end {
            return 1;
        }
        if u16_at(entry) == 0x0112 {
            return u16_at(entry + 8);
        }
    }
    1
}

fn probe_jpeg(b: &[u8]) -> Found<'_> {
    let mut at = 2;
    let mut orientation = 1;
    while at + 4 <= b.len() {
        if byte(b, at) != 0xff {
            return Err("is not a complete JPEG file".into());
        }
        let marker = byte(b, at + 1);
        if marker == 0xff {
            at += 1;
            continue;
        }
        if marker == 0xd8 || marker == 0x01 || (0xd0..=0xd7).contains(&marker) {
            at += 2;
            continue;
        }
        let end = at + 2 + be16(b, at + 2) as usize;
        if end > b.len() {
            return Err("is cut short: it is not a complete JPEG file".into());
        }
        if marker == 0xe1 && orientation == 1 {
            orientation = exif_orientation(b, at + 4, end);
        }
        if matches!(marker, 0xc3 | 0xc5 | 0xc6 | 0xc7 | 0xc9 | 0xca | 0xcb | 0xcd | 0xce | 0xcf) {
            return Err("is a kind of JPEG that aula does not draw (lossless or arithmetic): save it as a normal JPEG".into());
        }
        if matches!(marker, 0xc0..=0xc2) {
            if byte(b, at + 4) != 8 {
                return Err("has more than 8 bits for each color: save it as a normal JPEG".into());
            }
            let components = byte(b, at + 9);
            if components != 1 && components != 3 {
                return Err("is not RGB or gray (a CMYK file): save it as RGB, so every viewer shows the same colors".into());
            }
            if orientation != 1 {
                return Err(format!(
                    "has an EXIF orientation ({orientation}): turn the picture upright and save it again, so every viewer shows it the same way"
                ));
            }
            return Ok(Picture {
                mime: "image/jpeg",
                width: u64::from(be16(b, at + 7)),
                height: u64::from(be16(b, at + 5)),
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
    let kind = ascii(b, 12, 4);
    let picture = |width: u32, height: u32| Picture {
        mime: "image/webp",
        width: u64::from(width),
        height: u64::from(height),
        bytes: Cow::Borrowed(b),
    };
    if kind == "VP8X" && b.len() >= 30 {
        if byte(b, 20) & 0x02 != 0 {
            return Err(
                "is an animated WebP: aula draws one still, so save a still WebP (or a PNG)".into(),
            );
        }
        return Ok(picture(le24(b, 24) + 1, le24(b, 27) + 1));
    }
    if kind == "VP8L" && b.len() >= 25 && byte(b, 20) == 0x2f {
        let bits = le16(b, 21) | (le16(b, 23) << 16);
        return Ok(picture((bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1));
    }
    if kind == "VP8 " && b.len() >= 30 && byte(b, 23) == 0x9d && byte(b, 24) == 0x01 {
        return Ok(picture(le16(b, 26) & 0x3fff, le16(b, 28) & 0x3fff));
    }
    Err("is not a complete WebP file".into())
}

// --- GIF ------------------------------------------------------------------------------------

/// The offset after the sub-blocks that start at `start`.
fn after_blocks(b: &[u8], start: usize) -> usize {
    let mut at = start;
    while at < b.len() {
        let size = byte(b, at) as usize;
        at += 1 + size;
        if size == 0 {
            return at;
        }
    }
    b.len() + 1
}

/// The size of a color table that `flags` says.
fn table(flags: u32) -> usize {
    if flags & 0x80 != 0 { 3 * (1 << ((flags & 7) + 1)) } else { 0 }
}

fn probe_gif(b: &[u8]) -> Found<'_> {
    let mut at = 13 + table(byte(b, 10));
    while at < b.len() {
        match byte(b, at) {
            0x21 => at = after_blocks(b, at + 2),
            0x2c => {
                at += 10 + table(byte(b, at + 9)) + 1;
                at = after_blocks(b, at);
                if at > b.len() {
                    break;
                }
                let mut bytes = b[..at].to_vec();
                bytes.push(0x3b);
                return Ok(Picture {
                    mime: "image/gif",
                    width: u64::from(le16(b, 6)),
                    height: u64::from(le16(b, 8)),
                    bytes: Cow::Owned(bytes),
                });
            }
            _ => break,
        }
    }
    Err("is cut short: it has no complete first frame".into())
}

// --- SVG ------------------------------------------------------------------------------------

/// True for a character of `\w` (ASCII letters, digits and `_`).
fn word_char(c: u8) -> bool {
    c.is_ascii_alphanumeric() || c == b'_'
}

/// True when `text` (in lower case) has `needle` followed by a word boundary (`needle\b`).
fn has_word(text: &[u8], needle: &str) -> bool {
    let n = needle.as_bytes();
    (0..text.len())
        .any(|i| text[i..].starts_with(n) && text.get(i + n.len()).is_none_or(|&c| !word_char(c)))
}

/// True when `text` (in lower case) has `needle`.
fn has(text: &[u8], needle: &str) -> bool {
    text.windows(needle.len()).any(|w| w == needle.as_bytes())
}

/// The whitespace at `at`, skipped.
fn skip_space(text: &[u8], mut at: usize) -> usize {
    while text.get(at).is_some_and(|c| c.is_ascii_whitespace()) {
        at += 1;
    }
    at
}

/// True when an `href` in `text` (in lower case) names another file or URL: `href = "x"`, with
/// a value that does not start with `#`.
fn has_outer_href(text: &[u8]) -> bool {
    (0..text.len()).any(|i| {
        if !text[i..].starts_with(b"href") {
            return false;
        }
        let at = skip_space(text, i + 4);
        if text.get(at) != Some(&b'=') {
            return false;
        }
        let at = skip_space(text, at + 1);
        matches!(text.get(at), Some(b'"' | b'\'')) && text.get(at + 1) != Some(&b'#')
    })
}

/// True when a `url(` in `text` (in lower case) names another file or URL: its value does not
/// start with `#` (with an optional quote before it).
fn has_outer_url(text: &[u8]) -> bool {
    (0..text.len()).any(|i| {
        if !text[i..].starts_with(b"url(") {
            return false;
        }
        let at = skip_space(text, i + 4);
        if at > i + 4 {
            return true;
        }
        let rest = &text[at..];
        !(rest.starts_with(b"#") || rest.starts_with(b"\"#") || rest.starts_with(b"'#"))
    })
}

/// The first of the problems of an SVG file whose picture depends on the viewer.
fn refused(text: &[u8]) -> Option<&'static str> {
    let rules: [(bool, &str); 8] = [
        (has_word(text, "<script"), "has a <script>: aula draws a picture, not a program"),
        (
            has_word(text, "<foreignobject"),
            "has a <foreignObject>: its content is not drawn the same way everywhere",
        ),
        (
            has(text, "<animate") || has_word(text, "<set"),
            "has an animation (<animate>, <set>): aula draws one still",
        ),
        (has_word(text, "@keyframes"), "has a CSS animation (@keyframes): aula draws one still"),
        (
            has_word(text, "<image"),
            "has an <image>: put the picture in the scene as its own m.Image",
        ),
        (
            has_word(text, "<text") || has_word(text, "<tspan") || has_word(text, "<textpath"),
            "has text: turn the text into paths in the editor, so every viewer draws the same letters",
        ),
        (
            has_outer_href(text),
            "refers to another file or URL (href): the SVG file must hold all of its picture",
        ),
        (
            has_word(text, "@import") || has_outer_url(text),
            "refers to another file or URL: the SVG file must hold all of its picture",
        ),
    ];
    rules.into_iter().find(|(found, _)| *found).map(|(_, problem)| problem)
}

/// The value of the attribute `name` of the tag `tag`, if it has it: the first
/// `name = "value"` (or with single quotes) at the start or after a whitespace.
fn attribute<'a>(tag: &'a str, name: &str) -> Option<&'a str> {
    let b = tag.as_bytes();
    tag.match_indices(name).find_map(|(i, _)| {
        if i > 0 && !b[i - 1].is_ascii_whitespace() {
            return None;
        }
        let at = skip_space(b, i + name.len());
        if b.get(at) != Some(&b'=') {
            return None;
        }
        let at = skip_space(b, at + 1);
        let quote = *b.get(at)?;
        if quote != b'"' && quote != b'\'' {
            return None;
        }
        let rest = &tag[at + 1..];
        rest.find(char::from(quote)).map(|end| &rest[..end])
    })
}

/// A length of an SVG: a number of pixels (`200`, `1.5e2`, `200px`), else NaN.
fn pixels(value: &str) -> f64 {
    let text = value.trim();
    let number = match text.len().checked_sub(2) {
        Some(cut) if text.is_char_boundary(cut) && text[cut..].eq_ignore_ascii_case("px") => {
            text[..cut].trim_end()
        }
        _ => text,
    };
    // `[0-9]*\.?[0-9]+(?:e[+-]?[0-9]+)?`
    let b = number.as_bytes();
    let digits = |from: usize| from + b[from..].iter().take_while(|c| c.is_ascii_digit()).count();
    let mut at = digits(0);
    if b.get(at) == Some(&b'.') {
        let after = digits(at + 1);
        if after == at + 1 {
            return f64::NAN;
        }
        at = after;
    } else if at == 0 {
        return f64::NAN;
    }
    if matches!(b.get(at), Some(b'e' | b'E')) {
        let mut exp = at + 1;
        if matches!(b.get(exp), Some(b'+' | b'-')) {
            exp += 1;
        }
        let end = digits(exp);
        if end == exp {
            return f64::NAN;
        }
        at = end;
    }
    if at != b.len() {
        return f64::NAN;
    }
    number.parse().unwrap_or(f64::NAN)
}

/// A number as JavaScript's `Number` reads a word of a `viewBox`.
fn js_number(word: &str) -> f64 {
    if word.is_empty() { 0.0 } else { word.parse().unwrap_or(f64::NAN) }
}

/// The words of a `viewBox` (`split(/[\s,]+/)` of its trimmed text).
fn box_words(text: &str) -> Vec<&str> {
    let mut out = vec![];
    let mut start = 0;
    let mut in_gap = false;
    for (i, c) in text.char_indices() {
        let gap = c.is_whitespace() || c == ',';
        if gap && !in_gap {
            out.push(&text[start..i]);
        }
        if !gap && in_gap {
            start = i;
        }
        in_gap = gap;
    }
    out.push(if in_gap { "" } else { &text[start..] });
    out
}

fn svg_size(root: &str) -> Result<(f64, f64), String> {
    let given = (attribute(root, "width"), attribute(root, "height"));
    if given == (None, None) {
        let numbers: Vec<f64> = attribute(root, "viewBox")
            .map_or_else(|| vec![""], |b| box_words(b.trim()))
            .into_iter()
            .map(js_number)
            .collect();
        return match numbers[..] {
            [_, _, width, height] if width > 0.0 && height > 0.0 => Ok((width, height)),
            _ => Err("has no size: give the <svg> a width and a height, or a viewBox".into()),
        };
    }
    let width = given.0.map_or(f64::NAN, pixels);
    let height = given.1.map_or(f64::NAN, pixels);
    if !(width > 0.0 && height > 0.0) {
        return Err("has a width and a height that are not both a number of pixels (50% and 2cm change with the viewer): write width=\"200\" height=\"100\"".into());
    }
    Ok((width, height))
}

/// The text with its comments (`<!-- … -->`) left out.
fn without_comments(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(open) = rest.find("<!--") {
        let Some(close) = rest[open + 4..].find("-->") else { break };
        out.push_str(&rest[..open]);
        rest = &rest[open + 4 + close + 3..];
    }
    out.push_str(rest);
    out
}

/// The attributes of the first `<svg>` tag of `text` (` width="2"`), or None when it has none.
fn svg_root(text: &str) -> Option<&str> {
    let lower = text.to_ascii_lowercase();
    let mut from = 0;
    while let Some(found) = lower[from..].find("<svg") {
        let at = from + found + 4;
        let next = text[at..].chars().next();
        if next == Some('>') {
            return Some("");
        }
        if next.is_some_and(char::is_whitespace)
            && let Some(close) = text[at..].find('>')
        {
            return Some(&text[at..at + close]);
        }
        from = at;
    }
    None
}

/// The picture of an SVG file, or None when the bytes are not one.
fn probe_svg(b: &[u8]) -> Option<Found<'_>> {
    let text = String::from_utf8_lossy(b);
    if text.contains('\u{FFFD}') {
        return None;
    }
    let plain = without_comments(text.strip_prefix('\u{FEFF}').unwrap_or(&text));
    let root = svg_root(&plain)?;
    if let Some(problem) = refused(plain.to_ascii_lowercase().as_bytes()) {
        return Some(Err(problem.into()));
    }
    Some(svg_size(root).map(|(width, height)| Picture {
        mime: "image/svg+xml",
        width: (width + 0.5).floor().max(1.0) as u64,
        height: (height + 0.5).floor().max(1.0) as u64,
        bytes: Cow::Borrowed(b),
    }))
}

#[cfg(test)]
mod tests;
