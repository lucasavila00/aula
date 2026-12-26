//! The lazy parts of a video (ADR 16): each chapter and the thumbnail is `() => import()`, and
//! a command loads each one only when it needs it. It loads the entry to list the
//! videos and draw the thumbnails, so no chapter module may load with the entry or with the file
//! of another lazy part (a thumbnail). The host gives the graph of the modules that it loaded.

use std::collections::{HashMap, HashSet};

use aula_diagnostic as d;

use crate::bindings::aula::engine::types::{Diagnostic, Location};
use crate::bindings::exports::aula::engine::engine::{
    LoadedVideo, ModuleGraph, ModuleImport, RepositoryFacts, RepositoryFile, RepositoryImport,
    RepositoryInfo, RepositoryModule, RepositoryVideo,
};
use aula_site::paths::{relative, resolve};

/// The error `chapter-static-import` of each of `videos` (see `static-chapters` in the WIT).
pub(crate) fn static_chapters(graph: &ModuleGraph, videos: &[LoadedVideo]) -> Vec<Vec<Diagnostic>> {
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

/// The modules that the entry, the theme and the checked videos of `videos` load: not those that only another video loads.
fn modules_of_checked<'a>(
    graph: &'a ModuleGraph,
    videos: &'a [LoadedVideo],
    info: &'a RepositoryInfo,
) -> HashSet<&'a str> {
    let statements: HashMap<&str, &Vec<ModuleImport>> =
        graph.imports.iter().map(|m| (m.module.as_str(), &m.imports)).collect();
    let other: HashSet<&str> =
        videos.iter().filter(|video| !video.checked).map(|video| video.file.as_str()).collect();
    // A command loads the lazy parts of the checked videos only.
    let lazy = graph.parts.iter().filter_map(|part| part.module.as_deref());
    let mut waiting: Vec<&str> = lazy.chain([info.entry.as_str(), info.theme.as_str()]).collect();
    let mut found = HashSet::new();
    while let Some(module) = waiting.pop() {
        if !other.contains(module) && found.insert(module) {
            let imports = statements.get(module).into_iter().copied().flatten();
            waiting.extend(imports.map(|one| one.module.as_str()));
        }
    }
    found
}

/// The facts of the repository `info` for the rules of the theme (see `repository-facts` in the WIT).
pub(crate) fn repository_facts(
    graph: &ModuleGraph,
    videos: &[LoadedVideo],
    info: &RepositoryInfo,
    files: Option<Vec<String>>,
) -> RepositoryFacts {
    let folder = resolve(&info.tree_root, &info.root);
    // A path from the folder of `aula.json`: what a rule reads.
    let path = |module: &str| relative(&folder, &resolve(&info.tree_root, module));
    // The name of a file of the tree, from the working directory: the place of a finding.
    let name = |module: &str| relative(&info.cwd, &resolve(&info.tree_root, module));
    let named =
        |place: &Location| Location { file: name(&place.file), line: place.line, col: place.col };
    let start = |file: String| Location { file, line: 1, col: 1 };
    let checked = files.is_none().then(|| modules_of_checked(graph, videos, info));
    let is_checked = |module: &str| checked.as_ref().is_none_or(|all| all.contains(module));
    let own = || graph.imports.iter().filter(|m| !m.package_module && is_checked(&m.module));
    let modules: HashSet<&str> = own().map(|m| m.module.as_str()).collect();
    let mut imports = Vec::new();
    let mut first: HashMap<&str, &Location> = HashMap::new();
    for record in own() {
        for imported in &record.imports {
            let target = imported.module.as_str();
            if !modules.contains(target) {
                continue;
            }
            let place = &imported.place;
            let order = |at: &Location| (at.file.clone(), at.line, at.col);
            let kept = first.entry(target).or_insert(place);
            if order(place) < order(kept) {
                *kept = place;
            }
            imports.push(RepositoryImport {
                from: path(&record.module),
                to: path(target),
                place: named(place),
            });
        }
    }
    let mut modules: Vec<RepositoryModule> = own()
        .map(|record| record.module.as_str())
        .map(|module| RepositoryModule {
            path: path(module),
            place: first.get(module).map_or_else(|| start(name(module)), |place| named(place)),
        })
        .collect();
    modules.sort_unstable_by(|a, b| a.path.cmp(&b.path));
    RepositoryFacts {
        single_video: info.single_video,
        entry: path(&info.entry),
        theme: path(&info.theme),
        files: files
            .unwrap_or_else(|| modules.iter().map(|module| module.path.clone()).collect())
            .into_iter()
            .map(|path| RepositoryFile {
                place: start(relative(&info.cwd, &resolve(&folder, &path))),
                path,
            })
            .collect(),
        modules,
        videos: videos
            .iter()
            .filter(|video| !video.file.split('/').any(|part| part == "node_modules"))
            .map(|video| RepositoryVideo {
                id: video.id.clone(),
                module: RepositoryModule { path: path(&video.file), place: named(&video.place) },
                chapters: video
                    .chapters
                    .iter()
                    .map(|place| RepositoryModule { path: path(&place.file), place: named(place) })
                    .collect(),
            })
            .collect(),
        imports,
    }
}

/// The error `chapter-static-import` of the chapter at `place`: a module that loads with the
/// entry imports it with an `import` statement.
fn static_chapter(graph: &ModuleGraph, video: &LoadedVideo, place: &Location) -> Diagnostic {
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

/// The findings of the lazy parts of one video (`part-findings`): `parts` from its modules at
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
            let full = aula_site::paths::resolve(base, &at.file);
            let file = aula_site::paths::relative(folder, &full);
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
