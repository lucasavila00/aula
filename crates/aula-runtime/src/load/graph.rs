//! The files of a project and of its packages, with what each one imports: code, JSON, pictures, clips and fonts.

use std::collections::{BTreeMap, BTreeSet, HashSet};
use std::io;
use std::sync::{Arc, Mutex};

use aula_diagnostic::{Diagnostic, Location};
use aula_media::is_asset_file;
use aula_site::modules::{ModuleImport, ModuleImports, in_package};
use aula_site::project::ENTRY;
use sha2::{Digest as _, Sha256};

use super::tree::{Named, Tree};
use super::{Converted, asset, convert, lock, module_error};
use crate::imports::{How, Written};

/// A file that was read.
pub struct Node {
    /// What V8 gets, or the error of the file. An error with no place is one of the import.
    pub module: Result<Converted, Diagnostic>,
    /// The text that `module` comes from. A picture, a clip and a font have none, and so has a file that cannot be read.
    pub text: Option<String>,
    /// The imports in its text, in their order, also those of types.
    pub imports: Vec<Import>,
}

/// An import in the text of a file.
#[derive(Clone)]
pub struct Import {
    pub written: Written,
    /// What it names, or the error of its name. The file can be one that nothing read.
    pub to: Result<Named, Diagnostic>,
}

impl Import {
    /// The path of the file that it names.
    pub fn file(&self) -> Option<&String> {
        match &self.to {
            Ok(Named::File(path)) => Some(path),
            _ => None,
        }
    }

    /// The file that loads together with the module of this import: that of a statement which is not only of types.
    pub fn loads(&self) -> Option<String> {
        let loads = self.written.how == How::Import && self.written.runs;
        self.file().filter(|_| loads).cloned()
    }

    /// Whether the code that runs can load what it names: at once, or later with an `import()`.
    fn can_load(&self) -> bool {
        self.written.runs || self.written.how == How::Lazy
    }
}

/// The files that something asked for. It reads each file one time, when the first one asks.
pub struct LazyGraph {
    pub(super) tree: Tree,
    nodes: Mutex<BTreeMap<String, Arc<Node>>>,
}

impl LazyGraph {
    pub(super) fn new(tree: Tree) -> Self {
        Self { tree, nodes: Mutex::default() }
    }

    /// The file `path`.
    pub fn node(&self, path: &str) -> Arc<Node> {
        let mut nodes = lock(&self.nodes);
        if let Some(node) = nodes.get(path) {
            return Arc::clone(node);
        }
        let mut written = Vec::new();
        let mut text = None;
        let module = if is_asset_file(path) {
            Ok(asset(path))
        } else {
            let read = self.tree.read(path);
            let read = read
                .map_err(|error| module_error(format!("cannot read {path}: {error}"), path, None));
            read.and_then(|read| convert(path, text.insert(read), &mut written))
        };
        let import = |written: Written| {
            // The code of a computed path is no name.
            let to = match written.how {
                How::Computed => Err(super::not_literal()),
                _ => self.tree.resolve(path, &written.specifier),
            };
            Import { written, to }
        };
        let node =
            Arc::new(Node { module, text, imports: written.into_iter().map(import).collect() });
        nodes.insert(path.to_owned(), Arc::clone(&node));
        node
    }

    /// `roots` and all the files that they reach. `follow` gets a file and one of its imports, and gives the next file.
    pub fn walk(
        &self,
        roots: impl IntoIterator<Item = String>,
        follow: impl Fn(&str, &Import) -> Option<String>,
    ) -> BTreeSet<String> {
        let mut found = BTreeSet::new();
        let mut waiting: Vec<String> = roots.into_iter().collect();
        while let Some(path) = waiting.pop() {
            if !found.contains(&path) {
                let node = self.node(&path);
                waiting.extend(node.imports.iter().filter_map(|one| follow(&path, one)));
                found.insert(path);
            }
        }
        found
    }

    /// The files of a command: those that `used` reach, and those that the entry reaches with no module of `unused`, the
    /// videos that the command does not use.
    pub fn of_command(
        &self,
        used: impl IntoIterator<Item = String>,
        unused: &HashSet<String>,
        follow: impl Fn(&str, &Import) -> Option<String>,
    ) -> BTreeSet<String> {
        let mut found = self.walk(used, &follow);
        let of_entry = self.walk([ENTRY.to_owned()], |path, one| {
            follow(path, one).filter(|to| !unused.contains(to) || found.contains(to))
        });
        found.extend(of_entry);
        found
    }

    /// The `import` statements of each of `files` that has no error. The entry of the run is no file of the project: it is not here.
    pub fn statements(&self, files: &BTreeSet<String>) -> Vec<ModuleImports> {
        let of_file = |path: &String| {
            let node = self.node(path);
            node.module.as_ref().ok()?;
            let statements = node.imports.iter().filter(|one| one.written.how == How::Import);
            let imports = statements.filter_map(|one| {
                let (line, col) = one.written.at;
                Some(ModuleImport {
                    module: one.file()?.clone(),
                    place: Location::new(path, line, col),
                })
            });
            Some(ModuleImports {
                module: path.clone(),
                package_module: in_package(path),
                imports: imports.collect(),
            })
        };
        files.iter().filter(|path| *path != ENTRY).filter_map(of_file).collect()
    }
}

/// The SHA-256 of a file.
type Hash = [u8; 32];

/// All the files that the entry and the theme of a project can reach, each with its hash. Only this graph says which files
/// a step can reach: a `LazyGraph` does not know all of them.
pub struct FullGraph {
    graph: Arc<LazyGraph>,
    /// The hash of each file. `None`: the file cannot be read.
    hashes: BTreeMap<String, Option<Hash>>,
}

/// The modules that the files of a step of a chapter come from.
pub struct Modules<'a> {
    /// That of the chapter: that of the video when the video itself makes the chapter.
    pub chapter: &'a str,
    /// That of the video.
    pub video: &'a str,
    /// The theme of the project.
    pub theme: &'a str,
    /// Those of the chapters and of the thumbnail of the video. The step reaches one only when something else imports it.
    pub parts: &'a HashSet<String>,
    /// When the entry gives the video a theme: the modules of all the videos. The step then reaches the entry too, up to
    /// these modules.
    pub videos: Option<&'a HashSet<String>>,
}

/// A file that a step can reach.
#[derive(Debug, PartialEq, Eq)]
pub struct StepFile {
    /// Its hash. `None`: it cannot be read.
    pub hash: Option<Hash>,
    /// What each of its imports found, by its text. `None`: no file.
    pub imports: BTreeMap<String, Option<Named>>,
}

impl FullGraph {
    /// Reads all the files. A large file is not in memory.
    pub fn new(graph: Arc<LazyGraph>) -> Self {
        let all =
            graph.walk([ENTRY.to_owned()], |_, one| one.file().filter(|_| one.can_load()).cloned());
        let hash = |path: String| {
            // The text that runs, also when the file changed after its read.
            let hash = match &graph.node(&path).text {
                Some(text) => Some(Sha256::digest(text).into()),
                None if is_asset_file(&path) => graph.tree.open(&path).ok().and_then(|mut file| {
                    let mut hash = Sha256::new();
                    io::copy(&mut file, &mut hash).ok()?;
                    Some(hash.finalize().into())
                }),
                None => None,
            };
            (path, hash)
        };
        let hashes = all.into_iter().map(hash).collect();
        Self { graph, hashes }
    }

    /// The files that a step of a chapter can reach.
    pub fn of_step(&self, step: &Modules<'_>) -> BTreeMap<String, StepFile> {
        let can_load = |one: &Import| one.file().filter(|_| one.can_load()).cloned();
        let no_part = |one: &Import| {
            let part = |to: &String| one.written.how == How::Lazy && step.parts.contains(to);
            can_load(one).filter(|to| !part(to))
        };
        let mut found = self.graph.walk([step.chapter.to_owned()], |_, one| can_load(one));
        found.extend(
            self.graph.walk([step.theme, step.video].map(str::to_owned), |_, one| no_part(one)),
        );
        if let Some(videos) = step.videos {
            found.extend(
                self.graph.walk([ENTRY.to_owned()], |_, one| {
                    no_part(one).filter(|to| !videos.contains(to))
                }),
            );
        }
        let file = |path: String| {
            let node = self.graph.node(&path);
            let imports = node.imports.iter().filter(|one| one.can_load());
            let imports = imports.map(|one| (one.written.specifier.clone(), one.to.clone().ok()));
            let imports = imports.collect();
            let hash = self.hashes.get(&path).copied().flatten();
            (path, StepFile { hash, imports })
        };
        found.into_iter().map(file).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::super::{Input, Loader};
    use super::*;
    use crate::Disk;

    /// All the files of the project whose files are `files`, with the entry of a playlist of the videos `a` and `b`.
    fn graph(root: &std::path::Path, files: &[(&str, &str)]) -> FullGraph {
        for (path, text) in files {
            let path = root.join(path);
            std::fs::create_dir_all(path.parent().expect("a folder")).expect("the folder");
            std::fs::write(path, text).expect("the file");
        }
        let input = Input {
            root: root.display().to_string(),
            folder: String::new(),
            entry: "import \"./index.ts\";\nimport \"./theme.ts\";\n".to_owned(),
            code: None,
            provided: vec!["@beff/aula".to_owned()],
        };
        FullGraph::new(Loader::new(Arc::new(Disk { umask: 0 }), input).graph)
    }

    const VIDEO: &str = "import \"@beff/aula\";
import \"../kit.ts\";
export default [() => import(\"./1.ts\"), () => import(\"./2.ts\"), () => import(\"./thumbnail.ts\")];
";
    const FILES: &[(&str, &str)] = &[
        ("index.ts", "import \"./look.ts\";\nimport \"./a/index.ts\";\nimport \"./b/index.ts\";\n"),
        ("look.ts", "import \"./look.png\";\n"),
        ("look.png", "a look"),
        ("theme.ts", "import \"./theme.ttf\";\n"),
        ("theme.ttf", "a font"),
        (
            "kit.ts",
            "import type { Gone } from \"./types.ts\";\nexport const late = () => import(\"./late.ts\");\n",
        ),
        ("types.ts", "export type Gone = number;\n"),
        ("late.ts", "export default 1;\n"),
        ("a/index.ts", VIDEO),
        ("a/1.ts", "import \"./clip.mp4\";\nimport \"./none.ts\";\n"),
        ("a/2.ts", "import \"./2.json\";\n"),
        ("a/2.json", "{}"),
        ("a/clip.mp4", "a clip"),
        ("a/thumbnail.ts", "export default 1;\n"),
        ("b/index.ts", VIDEO),
        ("b/1.ts", "import \"../a/2.ts\";\n"),
        ("b/2.ts", "export default 2;\n"),
        ("b/thumbnail.ts", "export default 1;\n"),
        ("no-one.ts", "export default 1;\n"),
    ];

    fn set(names: &[&str]) -> HashSet<String> {
        names.iter().map(|name| (*name).to_owned()).collect()
    }

    #[test]
    fn a_step_reaches_what_its_chapter_its_video_and_the_theme_import() {
        let root = tempfile::tempdir().expect("a folder");
        let graph = graph(root.path(), FILES);
        let videos = set(&["a/index.ts", "b/index.ts"]);
        let of = |video: &str, chapter: &str, with_entry: bool| {
            let file = |name: &str| format!("{video}/{name}.ts");
            graph.of_step(&Modules {
                chapter: &file(chapter),
                video: &file("index"),
                theme: "theme.ts",
                parts: &["1", "2", "thumbnail"].map(file).into(),
                videos: with_entry.then_some(&videos),
            })
        };
        let names =
            |files: &BTreeMap<String, StepFile>| -> HashSet<_> { files.keys().cloned().collect() };
        let shared = ["kit.ts", "late.ts", "theme.ts", "theme.ttf"];
        let of_a = of("a", "1", false);
        let own = ["a/1.ts", "a/clip.mp4", "a/index.ts"];
        assert_eq!(names(&of_a), set(&[&own[..], &shared].concat()));
        // The entry gives the theme: the step reaches the entry, and no other video.
        let entry = [ENTRY, "index.ts", "look.ts", "look.png"];
        let all = [&own[..], &shared, &entry].concat();
        assert_eq!(names(&of("a", "1", true)), set(&all));
        // An import of a chapter of another video is one like all others.
        let own = ["b/1.ts", "b/index.ts", "a/2.ts", "a/2.json"];
        assert_eq!(names(&of("b", "1", false)), set(&[&own[..], &shared].concat()));

        let clip = &of_a["a/clip.mp4"];
        assert_eq!(clip.hash, Some(Sha256::digest("a clip").into()));
        let imports = &of_a["a/1.ts"].imports;
        assert_eq!(imports["./clip.mp4"], Some(Named::File("a/clip.mp4".to_owned())));
        assert_eq!(imports["./none.ts"], None);
        assert!(!of_a["kit.ts"].imports.contains_key("./types.ts"));
    }

    #[test]
    fn the_graph_has_each_file_that_the_entry_can_reach() {
        let root = tempfile::tempdir().expect("a folder");
        let graph = graph(root.path(), FILES);
        let mut all: HashSet<_> = FILES.iter().map(|(name, _)| (*name).to_owned()).collect();
        all.retain(|name| !["no-one.ts", "types.ts"].contains(&&**name));
        all.insert(ENTRY.to_owned());
        assert_eq!(graph.hashes.keys().cloned().collect::<HashSet<_>>(), all);
        // Code has the hash of the text that runs.
        std::fs::write(root.path().join("a/2.ts"), "").expect("the file");
        let text = "import \"./2.json\";\n";
        assert_eq!(graph.hashes["a/2.ts"], Some(Sha256::digest(text).into()));
    }
}
