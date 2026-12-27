use super::*;

/// A picture of the `image-scene` fixture.
fn example(name: &str) -> Vec<u8> {
    let path = format!("{}/../../fixtures/image-scene/pictures/{name}", env!("CARGO_MANIFEST_DIR"));
    std::fs::read(&path).unwrap_or_else(|e| panic!("{path}: {e}"))
}

fn picture(bytes: &[u8]) -> Picture<'_> {
    probe_picture(bytes).unwrap_or_else(|e| panic!("{e}"))
}

fn problem(bytes: &[u8]) -> String {
    probe_picture(bytes).expect_err("a problem")
}

fn be32(n: u32) -> [u8; 4] {
    n.to_be_bytes()
}

/// An APP1 segment of a JPEG file with the EXIF orientation `orientation`.
fn exif(orientation: u8) -> Vec<u8> {
    let tiff = [
        0x4d,
        0x4d,
        0,
        0x2a,
        0,
        0,
        0,
        8,
        0,
        1,
        0x01,
        0x12,
        0,
        3,
        0,
        0,
        0,
        1,
        0,
        orientation,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
        0,
    ];
    let mut data = b"Exif\0\0".to_vec();
    data.extend_from_slice(&tiff);
    let mut out = vec![0xff, 0xe1, 0, data.len() as u8 + 2];
    out.extend(data);
    out
}

/// An SVG file with `inside` in its root, which has the attributes `root`.
fn svg(inside: &str, root: &str) -> Vec<u8> {
    format!("<svg xmlns=\"http://www.w3.org/2000/svg\" {root}>{inside}</svg>").into_bytes()
}

const SIZED: &str = "width=\"10\" height=\"10\"";

#[test]
fn a_png_a_jpeg_and_a_webp_file_are_read_as_they_are() {
    for (file, mime) in
        [("photo.png", "image/png"), ("photo.jpg", "image/jpeg"), ("photo.webp", "image/webp")]
    {
        let bytes = example(file);
        let found = picture(&bytes);
        assert_eq!((found.mime, found.width, found.height), (mime, 480, 300));
        assert!(matches!(found.bytes, Cow::Borrowed(_)));
    }
}

#[test]
fn a_gif_is_cut_after_its_first_frame() {
    let bytes = example("badge.gif");
    let found = picture(&bytes);
    assert_eq!((found.mime, found.width, found.height), ("image/gif", 240, 240));
    assert!(found.bytes.len() < bytes.len());
    assert_eq!(found.bytes.last(), Some(&0x3b));
}

#[test]
fn an_svg_file_has_the_size_that_it_says_or_that_its_view_box_says() {
    let found = picture_of(&example("diagram.svg"));
    assert_eq!((found.0, found.1, found.2), ("image/svg+xml", 360, 240));
    let boxed = b"<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 120 80\"><rect width=\"5\" height=\"5\"/></svg>";
    let found = picture(boxed);
    assert_eq!((found.width, found.height), (120, 80));
}

fn picture_of(bytes: &[u8]) -> (&'static str, u64, u64) {
    let found = picture(bytes);
    (found.mime, found.width, found.height)
}

#[test]
fn a_png_with_animation_chunks_loses_them() {
    let png = example("photo.png");
    let ihdr_end = 8 + 8 + 13 + 4;
    let chunk = |kind: &str, data: &[u8]| {
        let mut out = be32(data.len() as u32).to_vec();
        out.extend_from_slice(kind.as_bytes());
        out.extend_from_slice(data);
        out.extend_from_slice(&be32(0));
        out
    };
    let mut animated = png[..ihdr_end].to_vec();
    animated.extend(chunk("acTL", &[0; 8]));
    animated.extend(chunk("fcTL", &[0; 26]));
    animated.extend_from_slice(&png[ihdr_end..png.len() - 12]);
    animated.extend(chunk("fdAT", &[0; 8]));
    animated.extend_from_slice(&png[png.len() - 12..]);
    assert_eq!(picture(&animated).bytes.as_ref(), png.as_slice());
}

#[test]
fn a_file_of_no_known_format() {
    assert!(
        problem(b"hello").starts_with("has an unknown format: aula draws PNG, JPEG, WebP, GIF")
    );
    let clip = std::fs::read(format!(
        "{}/../../fixtures/embed-clip/clips/demo.mp4",
        env!("CARGO_MANIFEST_DIR")
    ))
    .expect("demo.mp4");
    assert!(problem(&clip).contains("unknown format"));
}

#[test]
fn a_file_that_is_cut_short() {
    assert!(problem(&example("photo.png")[..100]).contains("cut short"));
    assert!(problem(&example("photo.jpg")[..100]).contains("cut short"));
    assert!(problem(&example("badge.gif")[..40]).contains("cut short"));
}

#[test]
fn a_file_that_has_too_many_pixels() {
    let mut png = example("photo.png");
    png[16..20].copy_from_slice(&be32(8000));
    png[20..24].copy_from_slice(&be32(8000));
    assert_eq!(problem(&png), "is 8000×8000 pixels, and the limit is 36 million");
}

#[test]
fn an_animated_webp() {
    let mut bytes = b"RIFF\0\0\0\0WEBPVP8X".to_vec();
    bytes.extend_from_slice(&[10, 0, 0, 0, 0x02, 0, 0, 0, 7, 0, 0, 7, 0, 0]);
    assert!(problem(&bytes).contains("animated WebP"));
}

#[test]
fn a_jpeg_with_an_exif_orientation_and_a_jpeg_that_says_upright() {
    let jpeg = example("photo.jpg");
    let with_exif = |orientation| {
        let mut out = jpeg[..2].to_vec();
        out.extend(exif(orientation));
        out.extend_from_slice(&jpeg[2..]);
        out
    };
    assert!(problem(&with_exif(6)).contains("has an EXIF orientation (6)"));
    assert_eq!(picture(&with_exif(1)).width, 480);
}

#[test]
fn an_svg_file_whose_picture_depends_on_the_viewer() {
    let refused = |inside: &str| problem(&svg(inside, SIZED));
    assert!(refused("<script>alert(1)</script>").contains("<script>"));
    assert!(refused("<foreignObject width=\"1\" height=\"1\"/>").contains("<foreignObject>"));
    assert!(
        refused("<rect width=\"1\" height=\"1\"><animate attributeName=\"x\" to=\"2\"/></rect>")
            .contains("animation")
    );
    assert!(refused("<style>@keyframes a{}</style>").contains("@keyframes"));
    assert!(refused("<image href=\"data:image/png;base64,AAAA\"/>").contains("<image>"));
    assert!(refused("<text x=\"1\" y=\"1\">hi</text>").contains("text"));
    assert!(refused("<use href=\"other.svg#a\"/>").contains("refers to another file"));
    assert!(
        refused("<rect fill=\"url(http://a/b)\" width=\"1\" height=\"1\"/>")
            .contains("refers to another file")
    );
    let local = svg(
        "<defs><linearGradient id=\"g\"/></defs><rect fill=\"url(#g)\" width=\"1\" height=\"1\"/>",
        SIZED,
    );
    assert_eq!(picture(&local).width, 10);
    assert!(
        problem(&svg("", "width=\"50%\" height=\"10\"")).contains("not both a number of pixels")
    );
    assert!(problem(&svg("", "")).contains("has no size"));
}

#[test]
fn an_svg_length_is_a_number_of_pixels() {
    assert_eq!(pixels(" 1.5e2 px "), Some(150.0));
    assert_eq!(pixels(".5"), Some(0.5));
    for wrong in ["50%", "2cm", "0", "-3", "inf", ""] {
        assert_eq!(pixels(wrong), None, "{wrong}");
    }
}

#[test]
fn an_svg_file_is_read_as_xml() {
    // A doctype, an entity, a comment and the data of an editor are not a problem.
    let editor = br##"<?xml version="1.0"?>
        <!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd" [<!ENTITY red "#f00">]>
        <!-- <script> url(http://a/b) -->
        <svg xmlns="http://www.w3.org/2000/svg" xmlns:e="http://a/editor" viewBox="0,0 12,8">
        <e:image href="http://a/b"/><rect fill="&red;" style="mask: url(&quot;#m&quot;)" width="1" height="1"/></svg>"##;
    let editor = [b"\xef\xbb\xbf".as_slice(), editor].concat();
    assert_eq!(picture_of(&editor), ("image/svg+xml", 12, 8));
    let style = b"<?xml-stylesheet href=\"a.css\"?><svg xmlns=\"http://www.w3.org/2000/svg\" width=\"1\" height=\"1\"/>";
    assert!(problem(style).contains("refers to another file"));
    let cut = b"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"1\" height=\"1\"><rect";
    assert!(problem(cut).starts_with("does not parse as SVG: "));
    let no_namespace = b"<svg width=\"1\" height=\"1\"><text>hi</text></svg>";
    assert!(problem(no_namespace).contains("has text"));
    assert!(problem(b"<html><svg/></html>").contains("unknown format"));
}
