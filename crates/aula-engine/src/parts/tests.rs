use super::*;
use crate::bindings::exports::aula::engine::engine::{
    BundlePart, ModuleImport, ModuleImports, RepositoryInfo,
};

fn at(file: &str, line: u32) -> Location {
    Location { file: file.into(), line, col: 1 }
}

fn part(module: Option<&str>, loads: &[&str]) -> BundlePart {
    BundlePart { module: module.map(Into::into), loads: loads.iter().map(|&s| s.into()).collect() }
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

fn placed(module: &str, imported: &[(&str, &str, u32)]) -> ModuleImports {
    ModuleImports {
        module: module.into(),
        package_module: false,
        imports: imported
            .iter()
            .map(|&(target, file, line)| ModuleImport {
                module: target.into(),
                place: at(file, line),
            })
            .collect(),
    }
}

fn packaged(module: &str, imported: &[(&str, &str, u32)]) -> ModuleImports {
    ModuleImports { package_module: true, ..placed(module, imported) }
}

fn video(id: &str, file: &str, place: (u32, u32), chapters: &[(&str, u32)]) -> BundleVideo {
    BundleVideo {
        id: id.into(),
        file: file.into(),
        place: Location { file: file.into(), line: place.0, col: place.1 },
        chapters: chapters.iter().map(|&(file, line)| at(file, line)).collect(),
    }
}

fn repo(entry: &str, theme: Option<&str>) -> RepositoryInfo {
    RepositoryInfo {
        entry: entry.into(),
        theme: theme.map(Into::into),
        series: true,
        root: String::new(),
    }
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

#[test]
fn a_repository_of_one_video_has_no_repository_warning() {
    let graph = BundleGraph {
        parts: vec![],
        imports: vec![placed("index.ts", &[("other.ts", "index.ts", 1)])],
    };
    let videos = [video("demo", "other.ts", (1, 1), &[("index.ts", 2)])];
    let info =
        RepositoryInfo { series: false, root: String::new(), ..repo("index.ts", Some("theme.ts")) };
    assert!(repository_warnings(&graph, &videos, &info).is_empty());
}

#[test]
fn a_video_module_is_id_index_ts_and_a_chapter_is_directly_in_the_video_folder() {
    let graph = BundleGraph {
        parts: vec![],
        imports: vec![placed("demo/index.ts", &[("demo/one.ts", "demo/index.ts", 2)])],
    };
    let videos = [video("demo", "demo/video.ts", (7, 3), &[("demo/chapters/one.ts", 4)])];
    let found = repository_warnings(&graph, &videos, &repo("index.ts", Some("theme.ts")));
    let described: Vec<(&str, &str, u32, Option<&str>)> = found
        .iter()
        .map(|d| {
            let at = d.location.as_ref().unwrap();
            (d.code.as_deref().unwrap(), at.file.as_str(), at.line, d.hint.as_deref())
        })
        .collect();
    assert_eq!(
        described,
        vec![
            (
                "repository-layout",
                "demo/video.ts",
                7,
                Some("move the video module to demo/index.ts")
            ),
            (
                "repository-layout",
                "demo/chapters/one.ts",
                4,
                Some("move the chapter module into demo/")
            ),
        ]
    );
    assert!(
        found.iter().all(|d| d.severity == crate::bindings::aula::engine::types::Severity::Warning)
    );
}

#[test]
fn the_entry_theme_shared_video_folders_and_packages_are_allowed_and_others_warn() {
    let graph = BundleGraph {
        parts: vec![],
        imports: vec![
            placed("index.ts", &[("demo/index.ts", "index.ts", 1), ("extra.ts", "index.ts", 2)]),
            placed("theme.ts", &[("shared/colors.ts", "theme.ts", 1)]),
            placed(
                "demo/index.ts",
                &[
                    ("demo/one.ts", "demo/index.ts", 1),
                    ("shared/colors.ts", "demo/index.ts", 2),
                    ("logo-kit/card.ts", "demo/index.ts", 3),
                ],
            ),
            placed("demo/one.ts", &[]),
            placed("shared/colors.ts", &[("shared/base.ts", "shared/colors.ts", 1)]),
            placed("shared/base.ts", &[]),
            placed("extra.ts", &[]),
            packaged("logo-kit/card.ts", &[("logo-kit/brand.ts", "logo-kit/card.ts", 1)]),
            packaged("logo-kit/brand.ts", &[]),
        ],
    };
    let videos = [video("demo", "demo/index.ts", (1, 1), &[("demo/one.ts", 2)])];
    let found = repository_warnings(&graph, &videos, &repo("index.ts", Some("theme.ts")));
    assert_eq!(found.len(), 1, "{found:?}");
    assert_eq!(found[0].code.as_deref(), Some("repository-layout"));
    assert_eq!(
        found[0].location.as_ref().map(|l| (l.file.as_str(), l.line, l.col)),
        Some(("index.ts", 2, 1))
    );
    assert!(found[0].message.contains("extra.ts"));
}

#[test]
fn import_rules_are_for_video_files_shared_and_the_theme() {
    let graph = BundleGraph {
        parts: vec![],
        imports: vec![
            placed("index.ts", &[("demo/index.ts", "index.ts", 1)]),
            placed(
                "demo/index.ts",
                &[
                    ("demo/one.ts", "demo/index.ts", 1),
                    ("shared/colors.ts", "demo/index.ts", 2),
                    ("logo-kit/card.ts", "demo/index.ts", 3),
                    ("other/helper.ts", "demo/index.ts", 4),
                    ("theme.ts", "demo/index.ts", 5),
                ],
            ),
            placed("demo/one.ts", &[("other/helper.ts", "demo/one.ts", 2)]),
            placed(
                "shared/colors.ts",
                &[
                    ("shared/base.ts", "shared/colors.ts", 1),
                    ("logo-kit/card.ts", "shared/colors.ts", 2),
                    ("demo/one.ts", "shared/colors.ts", 3),
                    ("theme.ts", "shared/colors.ts", 4),
                ],
            ),
            placed("shared/base.ts", &[]),
            placed(
                "theme.ts",
                &[
                    ("shared/colors.ts", "theme.ts", 1),
                    ("logo-kit/card.ts", "theme.ts", 2),
                    ("demo/one.ts", "theme.ts", 3),
                ],
            ),
            placed("other/helper.ts", &[]),
            packaged("logo-kit/card.ts", &[]),
        ],
    };
    let videos = [video("demo", "demo/index.ts", (1, 1), &[("demo/one.ts", 2)])];
    let found = repository_warnings(&graph, &videos, &repo("index.ts", Some("theme.ts")));
    let import_warnings: Vec<(&str, u32, u32)> = found
        .iter()
        .filter(|d| d.code.as_deref() == Some("repository-import"))
        .map(|d| {
            let at = d.location.as_ref().unwrap();
            (at.file.as_str(), at.line, at.col)
        })
        .collect();
    assert_eq!(
        import_warnings,
        vec![
            ("demo/index.ts", 4, 1),
            ("demo/index.ts", 5, 1),
            ("demo/one.ts", 2, 1),
            ("shared/colors.ts", 3, 1),
            ("shared/colors.ts", 4, 1),
            ("theme.ts", 3, 1),
        ],
        "{found:?}"
    );
    // `other/helper.ts` is not in a video folder or shared/: one layout warning, at its import.
    let layout: Vec<_> =
        found.iter().filter(|d| d.code.as_deref() == Some("repository-layout")).collect();
    assert_eq!(layout.len(), 1);
    assert_eq!(
        layout[0].location.as_ref().map(|l| (l.file.as_str(), l.line, l.col)),
        Some(("demo/index.ts", 4, 1))
    );
}

#[test]
fn a_video_folder_may_be_nested_and_matches_its_id() {
    let graph = BundleGraph {
        parts: vec![],
        imports: vec![
            placed("index.ts", &[("series/start-here/index.ts", "index.ts", 1)]),
            placed(
                "series/start-here/index.ts",
                &[("series/start-here/one.ts", "series/start-here/index.ts", 2)],
            ),
            placed("series/start-here/one.ts", &[]),
        ],
    };
    let videos = [video(
        "start-here",
        "series/start-here/index.ts",
        (3, 1),
        &[("series/start-here/one.ts", 2)],
    )];
    assert!(repository_warnings(&graph, &videos, &repo("index.ts", Some("theme.ts"))).is_empty());
}
