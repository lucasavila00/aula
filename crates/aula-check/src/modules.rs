//! The facts of a project for the rules of its themes. The graph of the loader (`aula-runtime`) gives the modules.

use std::collections::{HashMap, HashSet};

use aula_diagnostic::Location;
use aula_site::modules::ModuleImports;
use aula_site::paths::{relative, resolve};
use aula_site::project::RunVideo;
use serde::Serialize;
use ts_rs::TS;

/// The project of a run, for its facts. A path is from the root of the tree.
#[derive(Debug)]
pub struct ProjectInfo<'a> {
    /// The theme modules: that of the project, then those of its playlists.
    pub themes: Vec<&'a str>,
    /// The folder of `aula.json`, absolute.
    pub folder: &'a str,
    /// The root of the tree, absolute.
    pub tree_root: &'a str,
    /// The working directory: the messages name each file from it.
    pub cwd: &'a str,
    /// The paths of the files of the project, from its folder. None for a check of some of its videos: the files and the
    /// modules are then those that the themes and the checked videos load.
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

/// A video of the project: its id, and the modules that `aula.json` gives it.
#[derive(Clone, Debug, Serialize, TS)]
pub struct ProjectVideo {
    /// The id.
    pub id: String,
    /// The module of its own theme.
    pub theme: Option<ProjectModule>,
    /// The module of its thumbnail.
    pub thumbnail: ProjectModule,
    /// The module of each chapter.
    pub chapters: Vec<ProjectModule>,
}

/// The project, as a rule of the theme reads it. Each path is from the folder of `aula.json`.
#[derive(Clone, Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct ProjectFacts {
    /// The theme modules: that of the project, then those of its playlists.
    pub themes: Vec<String>,
    /// Each file, in the order of their paths. Not `node_modules`, a name that starts with a dot, or a folder that has its
    /// own `aula.json`: that is another project. With `--video <id>`, only the files of `modules`.
    pub files: Vec<ProjectFile>,
    /// Each module that a theme or a video loads, also a picture or a font that a module imports, in the order
    /// of their paths. The place is the first `import` statement that imports it, or its first line. Not a module of a
    /// package. With `--video <id>`, not a module that only another video loads.
    pub modules: Vec<ProjectModule>,
    /// Each video.
    pub videos: Vec<ProjectVideo>,
    /// Each `import` statement between two of `modules`. An `import()` is not here.
    pub imports: Vec<ProjectImport>,
}

/// The facts of the project `info` for the rules of the theme. `loaded` are its modules, with those of its packages, and
/// `videos` are its videos.
#[must_use]
pub fn project_facts(
    loaded: &[ModuleImports],
    videos: &[RunVideo],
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
    let listed = |module: &str| ProjectModule { path: path(module), place: start(name(module)) };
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
        themes: info.themes.iter().map(|theme| path(theme)).collect(),
        files: files
            .clone()
            .unwrap_or_else(|| modules.iter().map(|module| module.path.clone()).collect())
            .into_iter()
            .map(|path| ProjectFile { place: start(relative(cwd, &resolve(folder, &path))), path })
            .collect(),
        modules,
        videos: videos
            .iter()
            .map(|video| ProjectVideo {
                id: video.id.clone(),
                theme: video.theme.as_deref().map(listed),
                thumbnail: listed(&video.thumbnail),
                chapters: video.chapters.iter().map(|chapter| listed(chapter)).collect(),
            })
            .collect(),
        imports,
    }
}
