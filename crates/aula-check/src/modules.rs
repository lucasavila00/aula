//! The lazy parts of a video (ADR 16): each chapter and the thumbnail is `() => import()`, and
//! a command loads each one only when it needs it. It loads the entry to list the
//! videos and draw the thumbnails, so no chapter module may load with the entry or with the file
//! of another lazy part (a thumbnail). The loader of the modules gives the graph of those that loaded.

use std::collections::{HashMap, HashSet};

use aula_diagnostic::{Diagnostic, Location};
use aula_site::modules::{ModuleGraph, ModuleImport};
use aula_site::paths::{relative, resolve};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// A video of a project, with places from the root of the tree of the modules.
#[derive(Clone, Debug, Deserialize, TS)]
pub struct PlacedVideo {
    /// Its id.
    pub id: String,
    /// The place of its `AulaVideo` call.
    #[ts(type = "Location")]
    pub place: Location,
    /// The place of the `AulaChapter` call of each chapter that loaded.
    #[ts(type = "Array<Location>")]
    pub chapters: Vec<Location>,
}

/// The project of a run, for its facts. A path is from the root of the tree.
#[derive(Debug)]
pub struct ProjectInfo<'a> {
    /// The entry module.
    pub entry: &'a str,
    /// The theme module.
    pub theme: &'a str,
    /// Whether the entry is one video.
    pub single_video: bool,
    /// The folder of `aula.json`, absolute.
    pub folder: &'a str,
    /// The root of the tree, absolute.
    pub tree_root: &'a str,
    /// The working directory: the messages name each file from it.
    pub cwd: &'a str,
    /// The paths of the files of the project, from its folder. None for a check of some of its videos: the files and the
    /// modules are then those that the entry, the theme and the checked videos load.
    pub files: Option<Vec<String>>,
    /// The videos that the command does not check.
    pub unchecked: HashSet<&'a str>,
}

/// A file of the repository, by its path from the folder of `aula.json`, and its place.
#[derive(Clone, Debug, Serialize, TS)]
pub struct RepositoryFile {
    /// The path.
    pub path: String,
    /// The place.
    #[ts(type = "Location")]
    pub place: Location,
}

/// A module of the repository, by its path from the folder of `aula.json`.
#[derive(Clone, Debug, Serialize, TS)]
pub struct RepositoryModule {
    /// The path.
    pub path: String,
    /// The place.
    #[ts(type = "Location")]
    pub place: Location,
}

/// An `import` statement of a module of the repository that imports another module of the repository, by their paths from
/// the folder of `aula.json`.
#[derive(Clone, Debug, Serialize, TS)]
pub struct RepositoryImport {
    /// The module with the statement.
    pub from: String,
    /// The module that it imports.
    pub to: String,
    /// The place of the statement.
    #[ts(type = "Location")]
    pub place: Location,
}

/// A video of the repository: its id, its module at its `AulaVideo` call, and each chapter module at its `AulaChapter`
/// call. With `--video <id>`, each other video has no chapters here.
#[derive(Clone, Debug, Serialize, TS)]
pub struct RepositoryVideo {
    /// The id.
    pub id: String,
    /// The module of the video.
    pub module: RepositoryModule,
    /// The module of each chapter.
    pub chapters: Vec<RepositoryModule>,
}

/// The repository, as a rule of the theme reads it. Each path is from the folder of `aula.json`.
#[derive(Clone, Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct RepositoryFacts {
    /// True when the entry is one video, and not a playlist or a library.
    pub single_video: bool,
    /// The entry module.
    pub entry: String,
    /// The theme module.
    pub theme: String,
    /// Each file, in the order of their paths. Not `node_modules`, a name that starts with a dot, or a folder that has its
    /// own `aula.json`: that is another repository. With `--video <id>`, only the files of `modules`.
    pub files: Vec<RepositoryFile>,
    /// Each module that the entry, the theme or a video loads, also a picture or a font that a module imports, in the order
    /// of their paths. The place is the first `import` statement that imports it, or its first line. Not a module of a
    /// package. With `--video <id>`, not a module that only another video loads.
    pub modules: Vec<RepositoryModule>,
    /// Each video. Not a video of a package.
    pub videos: Vec<RepositoryVideo>,
    /// Each `import` statement between two of `modules`. An `import()` is not here.
    pub imports: Vec<RepositoryImport>,
}

/// The error `chapter-static-import` of each of `videos`, in their order: at each chapter whose module loads with the entry,
/// or with a part that is not a chapter (a thumbnail). The page imports the entry to list the videos, so a chapter must load
/// only when it plays.
#[must_use]
pub fn static_chapters(graph: &ModuleGraph, videos: &[PlacedVideo]) -> Vec<Vec<Diagnostic>> {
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
    videos: &'a [PlacedVideo],
    info: &'a ProjectInfo<'a>,
) -> HashSet<&'a str> {
    let statements: HashMap<&str, &Vec<ModuleImport>> =
        graph.imports.iter().map(|m| (m.module.as_str(), &m.imports)).collect();
    let other = videos.iter().filter(|video| info.unchecked.contains(video.id.as_str()));
    let other: HashSet<&str> = other.map(|video| video.place.file.as_str()).collect();
    // A command loads the lazy parts of the checked videos only.
    let lazy = graph.parts.iter().filter_map(|part| part.module.as_deref());
    let mut waiting: Vec<&str> = lazy.chain([info.entry, info.theme]).collect();
    let mut found = HashSet::new();
    while let Some(module) = waiting.pop() {
        if !other.contains(module) && found.insert(module) {
            let imports = statements.get(module).into_iter().copied().flatten();
            waiting.extend(imports.map(|one| one.module.as_str()));
        }
    }
    found
}

/// The facts of the project `info` for the rules of the theme. `graph` has its loaded modules, and `videos` are its videos.
#[must_use]
pub fn repository_facts(
    graph: &ModuleGraph,
    videos: &[PlacedVideo],
    info: &ProjectInfo<'_>,
) -> RepositoryFacts {
    let ProjectInfo { folder, tree_root, cwd, files, .. } = info;
    // A path from the folder of `aula.json`: what a rule reads.
    let path = |module: &str| relative(folder, &resolve(tree_root, module));
    // The name of a file of the tree, from the working directory: the place of a finding.
    let name = |module: &str| relative(cwd, &resolve(tree_root, module));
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
        entry: path(info.entry),
        theme: path(info.theme),
        files: files
            .clone()
            .unwrap_or_else(|| modules.iter().map(|module| module.path.clone()).collect())
            .into_iter()
            .map(|path| RepositoryFile {
                place: start(relative(cwd, &resolve(folder, &path))),
                path,
            })
            .collect(),
        modules,
        videos: videos
            .iter()
            .filter(|video| !video.place.file.split('/').any(|part| part == "node_modules"))
            .map(|video| RepositoryVideo {
                id: video.id.clone(),
                module: RepositoryModule {
                    path: path(&video.place.file),
                    place: named(&video.place),
                },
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
fn static_chapter(graph: &ModuleGraph, video: &PlacedVideo, place: &Location) -> Diagnostic {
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
    Diagnostic::error(format!(
        "video {}: the chapter module {} loads with the entry of the site: {by} imports it",
        video.id, place.file
    ))
    .code("chapter-static-import")
    .at(place.clone())
    .hint(format!(
        "write chapters: [() => import(\"{}\")], and import the chapter nowhere else",
        relative_to(&video.place.file, &place.file)
    ))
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

/// The findings of the lazy parts of one video, with files from the folder `folder` of `aula.json`: `thumbnail`, those of
/// its thumbnail, whose files are from the working directory `cwd`, then `parts`, those of its modules, whose files are from
/// `tree_root`.
#[must_use]
pub fn part_findings(
    parts: Vec<Diagnostic>,
    thumbnail: Vec<Diagnostic>,
    tree_root: &str,
    cwd: &str,
    folder: &str,
) -> Vec<Diagnostic> {
    let named = |mut one: Diagnostic, base: &str| {
        if let Some(at) = &mut one.location {
            at.file = relative(folder, &resolve(base, &at.file));
        }
        one
    };
    let thumbnail = thumbnail.into_iter().map(|one| named(one, cwd));
    thumbnail.chain(parts.into_iter().map(|one| named(one, tree_root))).collect()
}

#[cfg(test)]
mod tests;
