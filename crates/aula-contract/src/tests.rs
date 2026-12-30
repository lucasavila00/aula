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

#[test]
fn after_a_video_comes_the_next_one_of_the_project() {
    let after = |playlists: &[(&'static str, &[&'static str])], video: &str| {
        let playlists = playlists.iter().map(|(title, videos)| (*title, videos.to_vec()));
        AfterVideo::of(playlists, |one| *one == video)
    };
    let two: &[(_, &[_])] =
        &[("Empty", &[]), ("Banks", &["a", "b"]), ("Later", &[]), ("Money", &["c"])];
    let playlist = |playlist: &str, next| AfterVideo::Playlist { playlist: playlist.into(), next };
    assert_eq!(after(two, "a"), Some(AfterVideo::Video { number: 2, next: "b" }));
    assert_eq!(after(two, "b"), Some(playlist("Money", "c")));
    assert_eq!(after(two, "c"), Some(playlist("Banks", "a")));
    assert_eq!(after(two, "d"), None);
    // The other playlist has no video.
    let one: &[(_, &[_])] = &[("Banks", &["a"]), ("Later", &[])];
    assert_eq!(after(one, "a"), Some(AfterVideo::End { playlist: "Banks".into() }));
}
