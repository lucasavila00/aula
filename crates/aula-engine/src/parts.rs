//! The lazy parts of a video (ADR 16): each chapter and the thumbnail is `() => import()`, and
//! the bundler splits the code at each. The page imports the entry of the bundle to list the
//! videos and draw the thumbnails, so no chapter module may load with the entry or with the file
//! of another lazy part (a thumbnail). The host reads the graph from the bundler's metafile.

use std::collections::{HashMap, HashSet};

use aula_diagnostic as d;

use crate::bindings::aula::engine::types::{Diagnostic, Location};
use crate::bindings::exports::aula::engine::engine::{BundleGraph, BundleVideo, RepositoryInfo};

/// The error `chapter-static-import` of each of `videos` (see `static-chapters` in the WIT).
pub(crate) fn static_chapters(graph: &BundleGraph, videos: &[BundleVideo]) -> Vec<Vec<Diagnostic>> {
    let chapters: HashSet<&str> =
        videos.iter().flat_map(|v| v.chapters.iter().map(|c| c.file.as_str())).collect();
    let loaded: HashSet<&str> = graph
        .parts
        .iter()
        .filter(|part| part.module.as_deref().is_none_or(|m| !chapters.contains(m)))
        .flat_map(|part| part.loads.iter().map(String::as_str))
        .collect();
    videos
        .iter()
        .map(|video| {
            video
                .chapters
                .iter()
                .filter(|place| loaded.contains(place.file.as_str()))
                .map(|place| static_chapter(graph, video, place))
                .collect()
        })
        .collect()
}

/// The warnings `repository-layout` and `repository-import` of `videos` in the repository `info`
/// (see `repository-warnings` in the WIT). None when the root is a single video.
pub(crate) fn repository_warnings(
    graph: &BundleGraph,
    videos: &[BundleVideo],
    info: &RepositoryInfo,
) -> Vec<Diagnostic> {
    if !info.series {
        return Vec::new();
    }
    let root = info.root.as_str();
    let entry = repo_path(&info.entry, root);
    let theme = info.theme.as_deref().map(|theme| repo_path(theme, root));
    let package_modules: HashSet<&str> = graph
        .imports
        .iter()
        .filter(|module| module.package_module)
        .map(|module| module.module.as_str())
        .collect();
    let mut file_owner: HashMap<&str, &str> = HashMap::new();
    let mut folders: HashMap<&str, &str> = HashMap::new();
    for video in videos {
        file_owner.entry(repo_path(&video.file, root)).or_insert(video.id.as_str());
        for chapter in &video.chapters {
            file_owner.entry(repo_path(&chapter.file, root)).or_insert(video.id.as_str());
        }
        if let Some(folder) = folder_of(repo_path(&video.file, root)) {
            folders.entry(folder).or_insert(video.id.as_str());
        }
    }
    let mut out = Vec::new();
    for video in videos {
        if !video_module_ok(repo_path(&video.file, root), &video.id) {
            out.push(warning(
                "repository-layout",
                format!(
                    "video {}: the video module {} is not {}/index.ts",
                    video.id, video.file, video.id
                ),
                &video.place,
                &format!("move the video module to {}/index.ts", video.id),
            ));
        }
        let folder = folder_of(repo_path(&video.file, root));
        for chapter in &video.chapters {
            if folder_of(repo_path(&chapter.file, root)) != folder {
                let into =
                    folder.map_or("the video folder".to_string(), |folder| format!("{folder}/"));
                out.push(warning(
                    "repository-layout",
                    format!(
                        "video {}: the chapter module {} is not directly in {}",
                        video.id, chapter.file, into
                    ),
                    chapter,
                    &format!("move the chapter module into {into}"),
                ));
            }
        }
    }
    let mut others: Vec<&str> = graph
        .imports
        .iter()
        .filter(|module| !module.package_module)
        .map(|module| module.module.as_str())
        .filter(|module| {
            let path = repo_path(module, root);
            path != entry
                && theme != Some(path)
                && !file_owner.contains_key(path)
                && !in_video_folder(path, &folders)
                && !is_shared(path)
        })
        .collect();
    others.sort_unstable();
    others.dedup();
    for module in others {
        let place = import_place(graph, module).unwrap_or_else(|| Location {
            file: module.to_string(),
            line: 1,
            col: 1,
        });
        out.push(warning(
            "repository-layout",
            format!("the module {module} is not in a video folder or shared/"),
            &place,
            "move it into shared/ or the folder of a video, or make it the entry or the theme",
        ));
    }
    for record in &graph.imports {
        if record.package_module {
            continue;
        }
        let module = record.module.as_str();
        let path = repo_path(module, root);
        let owner = if path == entry {
            Owner::Other
        } else if theme == Some(path) {
            Owner::Theme
        } else if let Some(id) = file_owner.get(path).copied() {
            Owner::Video(id)
        } else if let Some(id) = folder_owner(path, &folders) {
            Owner::Video(id)
        } else if is_shared(path) {
            Owner::Shared
        } else {
            Owner::Other
        };
        for imported in &record.imports {
            let target = imported.module.as_str();
            if package_modules.contains(target) {
                continue;
            }
            let target_path = repo_path(target, root);
            match owner {
                Owner::Video(id) => {
                    let folder = videos
                        .iter()
                        .find(|video| video.id == id)
                        .and_then(|video| folder_of(repo_path(&video.file, root)));
                    if is_shared(target_path) || same_folder(target_path, folder) {
                        continue;
                    }
                    let where_ = folder
                        .map_or("its video folder".to_string(), |folder| format!("{folder}/"));
                    out.push(warning(
                        "repository-import",
                        format!("video {id}: the module {module} imports {target}, outside {where_} and shared/"),
                        &imported.place,
                        &format!("import only files of {where_}, shared/ and packages"),
                    ));
                }
                Owner::Shared => {
                    if is_shared(target_path) {
                        continue;
                    }
                    out.push(warning(
                        "repository-import",
                        format!(
                            "the shared module {module} imports {target}, which is not in shared/ or a package"
                        ),
                        &imported.place,
                        "import only files of shared/ and packages from shared/",
                    ));
                }
                Owner::Theme => {
                    if is_shared(target_path) {
                        continue;
                    }
                    out.push(warning(
                        "repository-import",
                        format!(
                            "the theme module {module} imports {target}, which is not in shared/ or a package"
                        ),
                        &imported.place,
                        "import only files of shared/ and packages from the theme",
                    ));
                }
                Owner::Other => {}
            }
        }
    }
    out
}

/// The owner of a module of the repository for `repository-import`.
enum Owner<'a> {
    Video(&'a str),
    Shared,
    Theme,
    Other,
}

/// A warning `code` at `place`, with `message` and `hint`.
fn warning(code: &str, message: String, place: &Location, hint: &str) -> Diagnostic {
    crate::convert::diagnostic(
        &d::Diagnostic::warning(message).code(code).at(crate::convert::place(place)).hint(hint),
    )
}

/// The path of `file` from the folder of the repository `root` (from the root of the tree).
fn repo_path<'a>(file: &'a str, root: &str) -> &'a str {
    if root.is_empty() {
        return file;
    }
    file.strip_prefix(root).and_then(|rest| rest.strip_prefix('/')).unwrap_or(file)
}

/// The folder of `file` (from the root of the tree), or None when it is at the root.
fn folder_of(file: &str) -> Option<&str> {
    file.rsplit_once('/').map(|(folder, _)| folder)
}

/// True when `file` is in the folder named by `id`: `<...>/<id>/index.ts`.
fn video_module_ok(file: &str, id: &str) -> bool {
    let mut parts = file.rsplit('/');
    parts.next() == Some("index.ts") && parts.next() == Some(id)
}

/// True when `module` is in `shared/`.
fn is_shared(module: &str) -> bool {
    module.starts_with("shared/")
}

/// The video id of the longest folder of `folders` that holds `module`.
fn folder_owner<'a>(module: &str, folders: &HashMap<&'a str, &'a str>) -> Option<&'a str> {
    folders
        .iter()
        .filter(|(folder, _)| {
            module.strip_prefix(**folder).is_some_and(|rest| rest.starts_with('/'))
        })
        .max_by_key(|(folder, _)| folder.len())
        .map(|(_, id)| *id)
}

/// True when `module` is inside a folder of a video.
fn in_video_folder(module: &str, folders: &HashMap<&str, &str>) -> bool {
    folder_owner(module, folders).is_some()
}

/// True when `module` is in `folder` (or at the root when `folder` is None).
fn same_folder(module: &str, folder: Option<&str>) -> bool {
    match folder {
        Some(folder) => module.strip_prefix(folder).is_some_and(|rest| rest.starts_with('/')),
        None => !module.contains('/'),
    }
}

/// The place of the first `import` statement that imports `module`.
fn import_place(graph: &BundleGraph, module: &str) -> Option<Location> {
    graph
        .imports
        .iter()
        .flat_map(|record| record.imports.iter())
        .filter(|imported| imported.module == module)
        .map(|imported| imported.place.clone())
        .min_by(|a, b| (a.file.as_str(), a.line, a.col).cmp(&(b.file.as_str(), b.line, b.col)))
}

/// The error `chapter-static-import` of the chapter at `place`: a module that loads with the
/// entry imports it with an `import` statement.
fn static_chapter(graph: &BundleGraph, video: &BundleVideo, place: &Location) -> Diagnostic {
    let importers: Vec<&str> = graph
        .imports
        .iter()
        .filter(|m| m.imports.iter().any(|imported| imported.module == place.file))
        .map(|m| m.module.as_str())
        .collect();
    let by = if importers.is_empty() {
        "an import statement".to_string()
    } else {
        format!("an import statement in {}", importers.join(", "))
    };
    crate::convert::diagnostic(
        &d::Diagnostic::error(format!(
            "video {}: the chapter module {} loads with the entry of the site: {by} imports it",
            video.id, place.file
        ))
        .code("chapter-static-import")
        .at(crate::convert::place(place))
        .hint(format!(
            "write chapters: [() => import(\"{}\")], and import the chapter nowhere else",
            relative_to(&video.file, &place.file)
        )),
    )
}

/// The path of `file` from the folder of `from` (two paths from the repository), as an import writes it.
fn relative_to(from: &str, file: &str) -> String {
    let mut folder: Vec<&str> = from.split('/').collect();
    folder.pop();
    let parts: Vec<&str> = file.split('/').collect();
    let mut same = 0;
    while same < folder.len() && same + 1 < parts.len() && folder[same] == parts[same] {
        same += 1;
    }
    let up = folder.len() - same;
    let start = if up == 0 { "./".to_string() } else { "../".repeat(up) };
    format!("{start}{}", parts[same..].join("/"))
}

/// The findings of the lazy parts of one video (`part-findings`): `parts` from its bundle at
/// `tree_root`, `module` and `scene` of its thumbnail at `host_repository`, all named from
/// `folder`.
/// The thumbnail findings come first: the module's when it has any, else the scene's; then
/// `parts`.
pub(crate) fn part_findings(
    parts: Vec<Diagnostic>,
    module: Vec<Diagnostic>,
    scene: Vec<Diagnostic>,
    tree_root: &str,
    host_repository: &str,
    folder: &str,
) -> Vec<Diagnostic> {
    let named = |d: Diagnostic, base: &str| -> Diagnostic {
        let mut x = crate::convert::from_wit(d);
        if let Some(at) = &x.location {
            let full = crate::paths::resolve(base, &at.file);
            let file = crate::paths::relative(folder, &full);
            x.location = Some(d::Location::new(file, at.line, at.col));
        }
        crate::convert::diagnostic(&x)
    };
    let parts: Vec<Diagnostic> = parts.into_iter().map(|d| named(d, tree_root)).collect();
    let module: Vec<Diagnostic> = module.into_iter().map(|d| named(d, host_repository)).collect();
    let scene: Vec<Diagnostic> = scene.into_iter().map(|d| named(d, host_repository)).collect();
    let mut out = if !module.is_empty() {
        module
    } else if !scene.is_empty() {
        scene
    } else {
        Vec::new()
    };
    out.extend(parts);
    out
}

#[cfg(test)]
mod tests;
