use super::*;

#[test]
fn the_path_of_a_chapter_from_its_video() {
    assert_eq!(relative_to("index.ts", "one.ts"), "./one.ts");
    assert_eq!(
        relative_to("videos/demo/index.ts", "videos/demo/chapters/one.ts"),
        "./chapters/one.ts"
    );
    assert_eq!(relative_to("videos/demo/index.ts", "shared/one.ts"), "../../shared/one.ts");
}

#[test]
fn the_part_findings_put_the_thumbnail_before_the_parts_and_name_each_from_its_base() {
    let diag = |message: &str, file: &str, line| {
        Diagnostic::error(message).at(Location::new(file, line, 1))
    };
    let parts = vec![diag("part", "videos/en/chapter.ts", 3)];
    let thumbnail = vec![diag("thumbnail", "node_modules/kit/logo.svg", 1)];
    let found = part_findings(parts, thumbnail, "/work", "/work", "/work/videos/en");
    let found: Vec<_> = found
        .iter()
        .map(|one| (one.message.as_str(), one.location.as_ref().map(|at| at.file.as_str())))
        .collect();
    assert_eq!(
        found,
        [("thumbnail", Some("../../node_modules/kit/logo.svg")), ("part", Some("chapter.ts"))]
    );
}
