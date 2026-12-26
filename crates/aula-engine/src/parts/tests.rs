use super::*;
use crate::bindings::exports::aula::engine::engine::{ModuleImports, ModulePart};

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
    let video = LoadedVideo {
        id: "demo".into(),
        file: "index.ts".into(),
        place: at("index.ts", 1),
        chapters: vec![at("one.ts", 1), at("two.ts", 1)],
        checked: true,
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
    let diag = |message: &str, file: &str, line: u32| {
        crate::convert::diagnostic(
            &aula_diagnostic::Diagnostic::error(message)
                .at(aula_diagnostic::Location::new(file, line, 1)),
        )
    };
    let folder = "/work/videos/en";
    let parts = vec![diag("part", "/work/videos/en/chapter.ts", 3)];
    let module = vec![diag("module", "/work/node_modules/kit/logo.svg", 1)];
    let scene = vec![diag("scene", "/work/videos/en/thumbnail.ts", 2)];
    let found =
        part_findings(parts.clone(), module.clone(), scene.clone(), "/work", "/work", folder);
    let located = |list: &[Diagnostic]| -> Vec<(String, String, u32)> {
        list.iter()
            .map(|d| {
                let at = d.location.as_ref().unwrap();
                (d.message.clone(), at.file.clone(), at.line)
            })
            .collect()
    };
    assert_eq!(
        located(&found),
        vec![
            ("module".into(), "../../node_modules/kit/logo.svg".into(), 1),
            ("part".into(), "chapter.ts".into(), 3),
        ]
    );
    let scene_only = part_findings(parts.clone(), vec![], scene, "/work", "/work", folder);
    assert_eq!(
        located(&scene_only),
        vec![("scene".into(), "thumbnail.ts".into(), 2), ("part".into(), "chapter.ts".into(), 3),]
    );
    let parts_only = part_findings(parts, vec![], vec![], "/work", "/work", folder);
    assert_eq!(located(&parts_only), vec![("part".into(), "chapter.ts".into(), 3)]);
}
