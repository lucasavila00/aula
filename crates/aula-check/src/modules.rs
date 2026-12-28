//! The lazy parts of a video (ADR 16): each chapter and the thumbnail is `() => import()`, and
//! a command loads each one only when it needs it. It loads the entry to list the
//! videos and draw the thumbnails, so no chapter module may load with the entry or with the file
//! of another lazy part (a thumbnail). The graph of the loader (`aula-runtime`) gives the modules.

use std::collections::{HashMap, HashSet};

use aula_diagnostic::{Diagnostic, Location};
use aula_site::modules::ModuleImports;
use aula_site::paths::{relative, resolve};
use serde::Serialize;
use ts_rs::TS;

/// A video of a project, with places from the root of the tree of the modules.
#[derive(Clone, Debug)]
pub struct PlacedVideo {
    /// Its id.
    pub id: String,
    /// The place of its `AulaVideo` call.
    pub place: Location,
    /// Each chapter that loaded.
    pub chapters: Vec<PlacedChapter>,
}

/// A loaded chapter of a video, with paths from the root of the tree of the modules.
#[derive(Clone, Debug)]
pub struct PlacedChapter {
    /// Its module.
    pub module: String,
    /// The place of its `AulaChapter` call.
    pub place: Location,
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
}

/// A file of the project, by its path from the folder of `aula.json`, and its place.
#[derive(Clone, Debug, Serialize, TS)]
pub struct ProjectFile {
    /// The path.
    pub path: String,
    /// The place.
    #[ts(type = "Location")]
    pub place: Location,
}

/// A module of the project, by its path from the folder of `aula.json`.
#[derive(Clone, Debug, Serialize, TS)]
pub struct ProjectModule {
    /// The path.
    pub path: String,
    /// The place.
    #[ts(type = "Location")]
    pub place: Location,
}

/// An `import` statement of a module of the project that imports another module of the project, by their paths from
/// the folder of `aula.json`.
#[derive(Clone, Debug, Serialize, TS)]
pub struct ProjectImport {
    /// The module with the statement.
    pub from: String,
    /// The module that it imports.
    pub to: String,
    /// The place of the statement.
    #[ts(type = "Location")]
    pub place: Location,
}

/// A video of the project: its id, its module at its `AulaVideo` call, and each chapter module, with the place of its
/// `AulaChapter` call. With `--video <id>`, each other video has no chapters here.
#[derive(Clone, Debug, Serialize, TS)]
pub struct ProjectVideo {
    /// The id.
    pub id: String,
    /// The module of the video.
    pub module: ProjectModule,
    /// The module of each chapter.
    pub chapters: Vec<ProjectModule>,
}

/// The project, as a rule of the theme reads it. Each path is from the folder of `aula.json`.
#[derive(Clone, Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ProjectFacts {
    /// True when the entry is one video, and not a playlist or a library.
    pub single_video: bool,
    /// The entry module.
    pub entry: String,
    /// The theme module.
    pub theme: String,
    /// Each file, in the order of their paths. Not `node_modules`, a name that starts with a dot, or a folder that has its
    /// own `aula.json`: that is another project. With `--video <id>`, only the files of `modules`.
    pub files: Vec<ProjectFile>,
    /// Each module that the entry, the theme or a video loads, also a picture or a font that a module imports, in the order
    /// of their paths. The place is the first `import` statement that imports it, or its first line. Not a module of a
    /// package. With `--video <id>`, not a module that only another video loads.
    pub modules: Vec<ProjectModule>,
    /// Each video. Not a video of a package.
    pub videos: Vec<ProjectVideo>,
    /// Each `import` statement between two of `modules`. An `import()` is not here.
    pub imports: Vec<ProjectImport>,
}

/// The error `chapter-static-import` of each of `videos`, in their order: at each chapter that is one of `modules`, those that
/// load with the entry, or with a part that is not a chapter (a thumbnail). Each command loads the entry,
/// and a chapter must load only for a command that needs it.
#[must_use]
pub fn static_chapters(modules: &[ModuleImports], videos: &[PlacedVideo]) -> Vec<Vec<Diagnostic>> {
    let loaded: HashSet<&str> = modules.iter().map(|one| one.module.as_str()).collect();
    videos
        .iter()
        .map(|video| {
            video
                .chapters
                .iter()
                .filter(|chapter| loaded.contains(chapter.module.as_str()))
                .map(|chapter| static_chapter(modules, video, chapter))
                .collect()
        })
        .collect()
}

/// The facts of the project `info` for the rules of the theme. `loaded` are its modules, with those of its packages, and
/// `videos` are its videos.
#[must_use]
pub fn project_facts(
    loaded: &[ModuleImports],
    videos: &[PlacedVideo],
    info: &ProjectInfo<'_>,
) -> ProjectFacts {
    let ProjectInfo { folder, tree_root, cwd, files, .. } = info;
    // A path from the folder of `aula.json`: what a rule reads.
    let path = |module: &str| relative(folder, &resolve(tree_root, module));
    // The name of a file of the tree, from the working directory: the place of a finding.
    let name = |module: &str| relative(cwd, &resolve(tree_root, module));
    let named =
        |place: &Location| Location { file: name(&place.file), line: place.line, col: place.col };
    let start = |file: String| Location { file, line: 1, col: 1 };
    let own = || loaded.iter().filter(|m| !m.package_module);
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
            imports.push(ProjectImport {
                from: path(&record.module),
                to: path(target),
                place: named(place),
            });
        }
    }
    let mut modules: Vec<ProjectModule> = own()
        .map(|record| record.module.as_str())
        .map(|module| ProjectModule {
            path: path(module),
            place: first.get(module).map_or_else(|| start(name(module)), |place| named(place)),
        })
        .collect();
    modules.sort_unstable_by(|a, b| a.path.cmp(&b.path));
    ProjectFacts {
        single_video: info.single_video,
        entry: path(info.entry),
        theme: path(info.theme),
        files: files
            .clone()
            .unwrap_or_else(|| modules.iter().map(|module| module.path.clone()).collect())
            .into_iter()
            .map(|path| ProjectFile { place: start(relative(cwd, &resolve(folder, &path))), path })
            .collect(),
        modules,
        videos: videos
            .iter()
            .filter(|video| !video.place.file.split('/').any(|part| part == "node_modules"))
            .map(|video| ProjectVideo {
                id: video.id.clone(),
                module: ProjectModule { path: path(&video.place.file), place: named(&video.place) },
                chapters: video
                    .chapters
                    .iter()
                    .map(|one| ProjectModule { path: path(&one.module), place: named(&one.place) })
                    .collect(),
            })
            .collect(),
        imports,
    }
}

/// The error `chapter-static-import` of `chapter`: a module that loads with the
/// entry imports it with an `import` statement.
fn static_chapter(
    modules: &[ModuleImports],
    video: &PlacedVideo,
    PlacedChapter { module, place }: &PlacedChapter,
) -> Diagnostic {
    let importers: Vec<&str> = modules
        .iter()
        .filter(|m| m.imports.iter().any(|imported| imported.module == *module))
        .map(|m| m.module.as_str())
        .collect();
    let by = if importers.is_empty() {
        "an import statement".to_string()
    } else {
        format!("an import statement in {}", importers.join(", "))
    };
    Diagnostic::error(format!(
        "video {}: the chapter module {} loads with the entry of the site: {by} imports it",
        video.id, module
    ))
    .code("chapter-static-import")
    .at(place.clone())
    .hint(format!(
        "write chapters: [() => import(\"{}\")], and import the chapter nowhere else",
        relative_to(&video.place.file, module)
    ))
}

/// The path of `file` from the folder of `from` (two paths from the project), as an import writes it.
fn relative_to(from: &str, file: &str) -> String {
    let path = relative(from.rsplit_once('/').map_or("", |(folder, _)| folder), file);
    if path.starts_with("../") { path } else { format!("./{path}") }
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
