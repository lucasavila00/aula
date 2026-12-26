use super::*;
use aula_site::modules::{ModuleImports, ModulePart};

fn at(file: &str, line: u32) -> Location {
    Location { file: file.into(), line, col: 1 }
}

fn part(module: Option<&str>, loads: &[&str]) -> ModulePart {
    ModulePart { module: module.map(Into::into), loads: loads.iter().map(|&s| s.into()).collect() }
}

fn imports(module: &str, of: &[&str]) -> ModuleImports {
    ModuleImports {
        module: module.into(),
        package_module: false,
        imports: of
            .iter()
            .map(|&target| ModuleImport { module: target.into(), place: at(module, 1) })
            .collect(),
    }
}

#[test]
fn a_chapter_part_that_loads_another_chapter_is_no_finding() {
    let graph = ModuleGraph {
        parts: vec![
            part(None, &["index.ts"]),
            part(Some("one.ts"), &["one.ts", "two.ts"]),
            part(Some("two.ts"), &["two.ts"]),
        ],
        imports: vec![imports("one.ts", &["two.ts"])],
    };
    let video = PlacedVideo {
        id: "demo".into(),
        place: at("index.ts", 1),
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
