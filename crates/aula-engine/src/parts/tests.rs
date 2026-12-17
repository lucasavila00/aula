use super::*;
use crate::bindings::exports::aula::engine::engine::{BundlePart, ModuleImports};

fn at(file: &str, line: u32) -> Location {
    Location { file: file.into(), line, col: 1 }
}

fn part(module: Option<&str>, loads: &[&str]) -> BundlePart {
    BundlePart { module: module.map(Into::into), loads: loads.iter().map(|&s| s.into()).collect() }
}

fn imports(module: &str, of: &[&str]) -> ModuleImports {
    ModuleImports { module: module.into(), imports: of.iter().map(|&s| s.into()).collect() }
}

fn demo(chapters: &[&str]) -> BundleVideo {
    BundleVideo {
        id: "demo".into(),
        file: "videos/demo/index.ts".into(),
        chapters: chapters.iter().map(|&f| at(f, 3)).collect(),
    }
}

#[test]
fn a_chapter_that_loads_only_as_its_own_part_gives_no_finding() {
    let graph = BundleGraph {
        parts: vec![
            part(None, &["videos/demo/index.ts"]),
            part(Some("videos/demo/one.ts"), &["videos/demo/one.ts", "videos/demo/shared.ts"]),
            part(Some("videos/demo/thumbnail.ts"), &["videos/demo/thumbnail.ts"]),
        ],
        imports: vec![imports("videos/demo/one.ts", &["videos/demo/shared.ts"])],
    };
    let found = static_chapters(&graph, &[demo(&["videos/demo/one.ts"])]);
    assert!(found.len() == 1 && found[0].is_empty(), "{found:?}");
}

#[test]
fn a_chapter_that_loads_with_the_entry_or_a_thumbnail_names_its_importers() {
    let graph = BundleGraph {
        parts: vec![
            part(None, &["videos/demo/index.ts", "videos/demo/one.ts"]),
            part(Some("videos/demo/two.ts"), &["videos/demo/two.ts"]),
            part(
                Some("videos/demo/thumbnail.ts"),
                &["videos/demo/thumbnail.ts", "videos/demo/two.ts"],
            ),
        ],
        imports: vec![
            imports("videos/demo/index.ts", &["videos/demo/one.ts"]),
            imports("videos/demo/thumbnail.ts", &["videos/demo/two.ts"]),
        ],
    };
    let found = static_chapters(&graph, &[demo(&["videos/demo/one.ts", "videos/demo/two.ts"])]);
    let [one, two] = &found[0][..] else { panic!("{found:?}") };
    assert_eq!(one.code.as_deref(), Some("chapter-static-import"));
    assert_eq!(
        one.message,
        "video demo: the chapter module videos/demo/one.ts loads with the entry of the site: an import statement in videos/demo/index.ts imports it"
    );
    assert_eq!(
        one.location.as_ref().map(|l| (l.file.as_str(), l.line)),
        Some(("videos/demo/one.ts", 3))
    );
    assert_eq!(
        one.hint.as_deref(),
        Some("write chapters: [() => import(\"./one.ts\")], and import the chapter nowhere else")
    );
    assert!(two.message.contains("in videos/demo/thumbnail.ts imports it"), "{}", two.message);
}

#[test]
fn a_chapter_part_that_loads_another_chapter_is_no_finding() {
    let graph = BundleGraph {
        parts: vec![
            part(None, &["index.ts"]),
            part(Some("one.ts"), &["one.ts", "two.ts"]),
            part(Some("two.ts"), &["two.ts"]),
        ],
        imports: vec![imports("one.ts", &["two.ts"])],
    };
    let video = BundleVideo {
        id: "demo".into(),
        file: "index.ts".into(),
        chapters: vec![at("one.ts", 1), at("two.ts", 1)],
    };
    let found = static_chapters(&graph, &[video]);
    assert!(found.len() == 1 && found[0].is_empty(), "{found:?}");
}

#[test]
fn the_path_of_a_chapter_from_its_video() {
    assert_eq!(relative_to("index.ts", "one.ts"), "./one.ts");
    assert_eq!(
        relative_to("videos/demo/index.ts", "videos/demo/chapters/one.ts"),
        "./chapters/one.ts"
    );
    assert_eq!(relative_to("videos/demo/index.ts", "shared/one.ts"), "../../shared/one.ts");
}
