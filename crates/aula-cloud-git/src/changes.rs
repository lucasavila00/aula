//! The changes of the files between two commits.

use std::collections::{BTreeMap, BTreeSet, HashMap, VecDeque};
use std::io;
use std::time::Duration;

use aula_cloud_rules::git::{
    ChangedFile, CodeEntryKind, CommitId, FileDiff, FileLines, FileStatus, text_of,
};
use similar::{ChangeTag, TextDiff};

use crate::read::Repository;

/// The longest search for the smallest diff of a file. After it, the diff is right but longer.
const SEARCH: Duration = Duration::from_millis(50);

/// The files of a commit that another commit has not, by path.
type Files = BTreeMap<String, File>;

struct File {
    id: String,
    kind: CodeEntryKind,
}

/// One change: the path and the file before it, and after it.
struct Change {
    old: Option<(String, File)>,
    new: Option<(String, File)>,
}

impl Change {
    fn path(&self) -> &str {
        self.new.as_ref().or(self.old.as_ref()).map_or("", |(path, _)| path)
    }

    fn status(&self) -> FileStatus {
        match (&self.old, &self.new) {
            (None, _) => FileStatus::Added,
            (_, None) => FileStatus::Deleted,
            (Some((old, _)), Some((new, _))) if old != new => FileStatus::Renamed,
            _ => FileStatus::Modified,
        }
    }
}

impl Repository {
    /// The path of each file that is not the same in the two commits or trees `one` and `other`. A renamed file gives its
    /// two paths.
    pub(crate) fn different_paths(&self, one: &str, other: &str) -> io::Result<BTreeSet<String>> {
        let (mut old, mut new) = (Files::new(), Files::new());
        self.compare(Some(one), Some(other), "", [&mut old, &mut new])?;
        Ok(old.into_keys().chain(new.into_keys()).collect())
    }

    /// The changed files from the commit `base` to the commit `head`. With no `base`, each file is new.
    pub fn changes(
        &self,
        base: Option<&CommitId>,
        head: &CommitId,
    ) -> io::Result<Vec<ChangedFile>> {
        let (mut old, mut new) = (Files::new(), Files::new());
        self.compare(base.map(CommitId::as_str), Some(head.as_str()), "", [&mut old, &mut new])?;
        let files = pairs(old, new).into_iter().map(|change| {
            Ok(ChangedFile {
                path: change.path().to_owned(),
                status: change.status(),
                old_mode: change.old.as_ref().map(|(_, file)| mode(file.kind).to_owned()),
                new_mode: change.new.as_ref().map(|(_, file)| mode(file.kind).to_owned()),
                diff: self.diff(&change)?,
                old_path: change
                    .old
                    .filter(|(path, _)| change.new.as_ref().is_some_and(|(new, _)| new != path))
                    .map(|(path, _)| path),
            })
        });
        files.collect()
    }

    /// The changed lines from the file with the object `old` to the file with the object `new`. `None` when one of them is no
    /// text file.
    pub fn lines(&self, old: Option<&str>, new: Option<&str>) -> io::Result<Option<FileLines>> {
        let (Some(old), Some(new)) = (self.text(old)?, self.text(new)?) else { return Ok(None) };
        let patch = compared(&old, &new, |diff| diff.unified_diff().context_radius(3).to_string());
        Ok(Some(FileLines { patch, old, new }))
    }

    /// The text of the file with the object `id`: empty with no `id`. `None` when it is no text file.
    fn text(&self, id: Option<&str>) -> io::Result<Option<String>> {
        let Some(id) = id else { return Ok(Some(String::new())) };
        Ok(self.blob(id)?.and_then(|bytes| text_of(&bytes)))
    }

    /// Adds the files of the folders `old` and `new` that are not the same in the two. A folder with the same id is the
    /// same: this does not read it.
    fn compare(
        &self,
        old: Option<&str>,
        new: Option<&str>,
        folder: &str,
        [old_files, new_files]: [&mut Files; 2],
    ) -> io::Result<()> {
        let entries = |id: Option<&str>| -> io::Result<BTreeMap<String, File>> {
            let entries = id.map_or(Ok(None), |id| self.tree(id))?.unwrap_or_default();
            let entries = entries.into_iter();
            Ok(entries.map(|entry| (entry.name, File { id: entry.id, kind: entry.kind })).collect())
        };
        let (mut before, after) = (entries(old)?, entries(new)?);
        let mut both: Vec<_> = after
            .into_iter()
            .map(|(name, file)| (before.remove(&name), Some(file), name))
            .collect();
        both.extend(before.into_iter().map(|(name, file)| (Some(file), None, name)));
        for (old, new, name) in both {
            if let (Some(old), Some(new)) = (&old, &new)
                && (&old.id, old.kind) == (&new.id, new.kind)
            {
                continue;
            }
            let path = format!("{folder}{name}");
            let is_tree = |file: &Option<File>| {
                file.as_ref()
                    .filter(|file| file.kind == CodeEntryKind::Tree)
                    .map(|file| file.id.clone())
            };
            let (old_tree, new_tree) = (is_tree(&old), is_tree(&new));
            if old_tree.is_some() || new_tree.is_some() {
                let files = [&mut *old_files, &mut *new_files];
                self.compare(old_tree.as_deref(), new_tree.as_deref(), &format!("{path}/"), files)?;
            }
            let file = |file: Option<File>| file.filter(|file| file.kind != CodeEntryKind::Tree);
            old_files.extend(file(old).map(|file| (path.clone(), file)));
            new_files.extend(file(new).map(|file| (path, file)));
        }
        Ok(())
    }

    /// How many lines changed. A commit of another repository has no bytes here, so it is binary.
    fn diff(&self, change: &Change) -> io::Result<FileDiff> {
        let [old, new] =
            [&change.old, &change.new].map(|side| side.as_ref().map(|(_, file)| &*file.id));
        let (Some(before), Some(after)) = (self.text(old)?, self.text(new)?) else {
            return Ok(FileDiff::Binary);
        };
        let [additions, deletions] = compared(&before, &after, |diff| {
            [ChangeTag::Insert, ChangeTag::Delete]
                .map(|tag| diff.iter_all_changes().filter(|change| change.tag() == tag).count())
        });
        let [old, new] = [old, new].map(|id| id.map(str::to_owned));
        Ok(FileDiff::Text { additions, deletions, old, new })
    }
}

/// The changes, in the order of the paths. A deleted file and a new file with the same bytes are one renamed file.
fn pairs(old: Files, mut new: Files) -> Vec<Change> {
    let mut changes = Vec::new();
    let mut deleted: HashMap<String, VecDeque<(String, File)>> = HashMap::new();
    for (path, file) in old {
        match new.remove(&path) {
            Some(after) => {
                changes.push(Change { old: Some((path.clone(), file)), new: Some((path, after)) });
            }
            None => deleted.entry(file.id.clone()).or_default().push_back((path, file)),
        }
    }
    for (path, file) in new {
        let old = deleted.get_mut(&file.id).and_then(VecDeque::pop_front);
        changes.push(Change { old, new: Some((path, file)) });
    }
    let deleted = deleted.into_values().flatten();
    changes.extend(deleted.map(|old| Change { old: Some(old), new: None }));
    changes.sort_by_cached_key(|change| (change.path().to_lowercase(), change.path().to_owned()));
    changes
}

/// What `read` reads of the diff of two texts, by line.
fn compared<T>(old: &str, new: &str, read: impl FnOnce(&TextDiff<'_, '_, str>) -> T) -> T {
    let before: Vec<_> = old.split_inclusive('\n').collect();
    let after: Vec<_> = new.split_inclusive('\n').collect();
    let mut config = TextDiff::configure();
    read(&config.timeout(SEARCH).newline_terminated(true).diff_slices(&before, &after))
}

/// The mode of an entry, as git writes it.
const fn mode(kind: CodeEntryKind) -> &'static str {
    match kind {
        CodeEntryKind::Tree => "40000",
        CodeEntryKind::Blob => "100644",
        CodeEntryKind::Exec => "100755",
        CodeEntryKind::Symlink => "120000",
        CodeEntryKind::Gitlink => "160000",
    }
}
