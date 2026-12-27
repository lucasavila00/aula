//! The files of a project and of its packages, with what each one imports: code, JSON, pictures, clips and fonts.

use std::collections::{BTreeMap, BTreeSet, HashSet};
use std::sync::{Arc, Mutex};

use aula_diagnostic::{Diagnostic, Location};
use aula_site::modules::{ModuleImport, ModuleImports, in_package};
use aula_site::project::ENTRY;

use super::tree::{Named, Tree};
use super::{Converted, convert, lock};
use crate::imports::{How, Written};

/// A file that was read.
pub struct Node {
    /// What V8 gets, or the error of the file. An error with no place is one of the import.
    pub module: Result<Converted, Diagnostic>,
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
        let module = convert(&self.tree, path, &mut written);
        let import = |written: Written| {
            // The code of a computed path is no name.
            let to = match written.how {
                How::Computed => Err(super::not_literal()),
                _ => self.tree.resolve(path, &written.specifier),
            };
            Import { written, to }
        };
        let node = Arc::new(Node { module, imports: written.into_iter().map(import).collect() });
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
