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
