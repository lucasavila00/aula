use super::*;

#[test]
fn a_video_of_a_server_has_only_the_known_kinds_of_file() {
    for (name, kind) in [
        ("ab", Some("application/octet-stream")),
        ("ab.svg", Some("image/svg+xml")),
        ("ab.png", Some("image/png")),
        ("ab.mp4", Some("video/mp4")),
        ("ab.html", None),
        ("ab.js", None),
        ("ab.json", None),
        ("ab.svg.xml", None),
        ("ab.", None),
    ] {
        assert_eq!(file_type(name), kind, "{name}");
    }
}
