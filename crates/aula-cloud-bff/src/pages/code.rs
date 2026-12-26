//! The code of a project: the files at a ref, a file or a README, and the bytes of a file. The tab Commits of the page asks
//! for its commits with the actions `ShowCodeCommits` and `ShowCodeCommit`.

use aula_cloud_contract::{
    BLOB, Base, CodeBranch, CodeChanges, CodeCommit, CodeCommitChanges, CodeCommits, CodeEntry,
    CodeEntryKind, CodeFile, CodeLocation, CodePath, CodeProps, CodeTree, ProjectPath, RAW_CODE,
    TREE, TREE_ROOT, code_key,
};
use aula_cloud_s2s_contract::{
    ChangesOf, Commit, CommitId, Entry, Log, OneCommit, Paths, Tree, text_of,
};
use aula_cloud_store::projects::Project;
use aula_cloud_store::records::VersionRow;
use aula_inertia::{Reply, Request};
use axum::extract;
use axum::http::{HeaderName, HeaderValue, header};
use axum::response::{IntoResponse as _, Response};

use super::WebApp;
use super::drafts::person_of;
use super::view::{View, head, iso_time, missing};
use crate::answer::Failure;

/// The number of the commits that the tab Commits adds each time.
const COMMITS: usize = 50;
/// The most bytes of a file that the page shows.
const FILE_BYTES: usize = 4 << 20;

/// What the link of a page of the code names.
pub struct Place {
    pub address: String,
    /// A ref, then a path. Empty: the root folder of `main`.
    path: String,
    /// Whether the path is that of a file.
    is_file: bool,
}

impl Place {
    /// The place of the page at the path `link`.
    pub fn read(link: &str) -> Option<Self> {
        let folder = |CodePath { address, path }| Self { address, path, is_file: false };
        let root = TREE_ROOT.read(link).map(|ProjectPath { address }| root_of(address));
        let file = || Some(Self { is_file: true, ..folder(BLOB.read(link)?) });
        root.or_else(|| TREE.read(link).map(folder)).or_else(file)
    }
}

const fn root_of(address: String) -> Place {
    Place { address, path: String::new(), is_file: false }
}

pub async fn root(
    _: WebApp,
    view: View,
    _: Request,
    path: ProjectPath,
    (): (),
) -> Result<CodeProps, Reply> {
    page(&view, root_of(path.address)).await
}

/// A folder at a ref.
pub async fn folder(
    _: WebApp,
    view: View,
    _: Request,
    CodePath { address, path }: CodePath,
    (): (),
) -> Result<CodeProps, Reply> {
    page(&view, Place { address, path, is_file: false }).await
}

/// A file at a ref.
pub async fn file(
    _: WebApp,
    view: View,
    _: Request,
    CodePath { address, path }: CodePath,
    (): (),
) -> Result<CodeProps, Reply> {
    page(&view, Place { address, path, is_file: true }).await
}

/// The page of a place, with no commits.
pub async fn page(view: &View, place: Place) -> Result<CodeProps, Reply> {
    let project = view.project(&place.address).await?;
    let branches = branches(view, &project).await?;
    let (at, path) = split(&branches, &place.path);
    if place.is_file && path.is_empty() {
        return Err(missing("no file at this link"));
    }
    let mut props = CodeProps {
        bar: view.bar_of_project(&project),
        head: head(&["Code", &project.name]),
        project: view.head_of(&project).await?,
        location: None,
        branches: Vec::new(),
        tree: None,
        file: None,
        commits: None,
        commit: None,
    };
    let commit = commit_at(&branches, &at);
    if commit.is_none() && at == "main" {
        // Nothing is published.
        return Ok(props);
    }
    let paths = match &commit {
        Some(commit) => {
            let repository = project.id.repository().clone();
            view.server.git.call(Paths { repository, commit: commit.clone() }).await?
        }
        None => None,
    };
    if let (Some(commit), Some(paths)) = (&commit, paths) {
        let files = Files { view, project: &project, commit };
        let found = files.find(&path).await?;
        (props.tree, props.file) = if place.is_file {
            (Some(CodeTree { paths, folder: None }), Some(files.show(&path, found).await?))
        } else {
            let folder = match found {
                Some(Found::Folder(entries)) => Some(sorted(entries)),
                _ => None,
            };
            let readme = folder.iter().flatten().find(|entry| is_readme(entry));
            let file = match readme {
                Some(entry) => {
                    let start = if path.is_empty() { "" } else { "/" };
                    let path = format!("{path}{start}{}", entry.name);
                    Some(files.show(&path, Some(Found::File(entry.id.clone()))).await?)
                }
                None => None,
            };
            let entry = |Entry { name, kind, .. }| CodeEntry { name, kind };
            let entries = folder.map(|entries| entries.into_iter().map(entry).collect());
            (Some(CodeTree { paths, folder: entries }), file)
        };
    }
    let (folder, file) = if place.is_file {
        let folder = path.rsplit_once('/').map_or("", |(folder, _)| folder).to_owned();
        (folder, Some(path))
    } else {
        (path, None)
    };
    let repo = project.address.to_string();
    props.location = Some(CodeLocation { repo, at, path: Some(folder), file });
    props.branches = branches;
    Ok(props)
}

/// The commits of a ref after the first `offset` ones.
pub async fn commits(
    view: &View,
    project: &Project,
    at: &str,
    offset: usize,
) -> Result<CodeCommits, Failure> {
    let server = &view.server;
    let repository = project.id.repository().clone();
    let log = Log { repository, at: at.to_owned(), offset, limit: Some(COMMITS + 1) };
    let mut log = server.git.call(log).await?;
    let more = log.len() > COMMITS;
    log.truncate(COMMITS);
    let versions = server.store.versions(&project.id).await?;
    Ok(CodeCommits { items: log.iter().map(|commit| row(commit, &versions)).collect(), more })
}

/// A commit and its changes, or `None` when there is no such commit.
pub async fn commit(
    view: &View,
    project: &Project,
    commit: &str,
) -> Result<Option<CodeCommitChanges>, Failure> {
    let server = &view.server;
    let Some(id) = CommitId::parse(commit) else { return Ok(None) };
    let repository = project.id.repository();
    let commit = OneCommit { repository: repository.clone(), commit: id.clone() };
    let Some(commit) = server.git.call(commit).await? else { return Ok(None) };
    let versions = server.store.versions(&project.id).await?;
    let base = commit.parents.first().cloned();
    let changes = ChangesOf { repository: repository.clone(), base, head: id };
    let changes = server.git.call(changes).await?;
    Ok(Some(CodeCommitChanges { commit: row(&commit, &versions), changes }))
}

impl View {
    /// The changes of the code from `base` to `head`. `None` with code mode off, and when the browser has them: a page
    /// that loads again during a build does not make them again.
    pub async fn code_changes(
        &self,
        request: &Request,
        project: &Project,
        base: Option<CommitId>,
        head: &CommitId,
    ) -> Result<Option<CodeChanges>, Failure> {
        let key = code_key(base.as_ref().map(CommitId::as_str), head.as_str());
        if !self.person.code_mode || request.keeps(&key) {
            return Ok(None);
        }
        let repository = project.id.repository().clone();
        Ok(Some(self.server.git.call(ChangesOf { repository, base, head: head.clone() }).await?))
    }

    /// The changes of the code from the version `base`. `None` also with no such version.
    pub async fn code_changes_from(
        &self,
        request: &Request,
        project: &Project,
        base: &Base,
        head: &CommitId,
    ) -> Result<Option<CodeChanges>, Failure> {
        let Some(base) = base.commit().and_then(CommitId::parse) else { return Ok(None) };
        self.code_changes(request, project, Some(base), head).await
    }
}

/// The bytes of a file at a ref, with the type that the page shows it with.
pub async fn raw(
    app: WebApp,
    view: View,
    request: extract::Request,
    path: CodePath,
) -> Result<Response, Failure> {
    let (parts, _) = request.into_parts();
    match raw_of(&view, &path).await {
        Ok(answer) => Ok(answer),
        Err(reply) => {
            let request = Request::new(&app, &parts);
            Ok(aula_inertia::answer(&app, &request, reply).await?)
        }
    }
}

async fn raw_of(view: &View, link: &CodePath) -> Result<Response, Reply> {
    let project = view.project(&link.address).await?;
    let branches = branches(view, &project).await?;
    let (at, path) = split(&branches, &link.path);
    let none = || missing("no file at this link");
    let commit = commit_at(&branches, &at).ok_or_else(none)?;
    let files = Files { view, project: &project, commit: &commit };
    let Some(Found::File(id)) = files.find(&path).await? else { return Err(none()) };
    let bytes = view.server.git.file(&project.id, &id).await?.ok_or_else(none)?;
    // A file of a repository never runs on the origin of the app.
    const SAFE: [(HeaderName, HeaderValue); 3] = [
        (header::CACHE_CONTROL, HeaderValue::from_static("private, no-store")),
        (header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff")),
        (header::CONTENT_SECURITY_POLICY, HeaderValue::from_static("default-src 'none'; sandbox")),
    ];
    Ok(([(header::CONTENT_TYPE, type_of(&path, &bytes))], SAFE, bytes).into_response())
}

fn type_of(path: &str, bytes: &[u8]) -> &'static str {
    let extension = path.rsplit_once('.').map(|(_, extension)| extension.to_lowercase());
    match extension.as_deref() {
        Some("png") => "image/png",
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("gif") => "image/gif",
        Some("webp") => "image/webp",
        Some("ico") => "image/x-icon",
        Some("pdf") => "application/pdf",
        _ if text_of(bytes).is_some() => "text/plain;charset=utf-8",
        _ => "application/octet-stream",
    }
}

/// The files of a commit.
struct Files<'a> {
    view: &'a View,
    project: &'a Project,
    commit: &'a CommitId,
}

/// What is at a path.
enum Found {
    Folder(Vec<Entry>),
    /// A file: the id of its object.
    File(String),
}

impl Files<'_> {
    /// What is at `path`. An empty path is the root folder.
    async fn find(&self, path: &str) -> Result<Option<Found>, Failure> {
        let (git, repository) = (&self.view.server.git, self.project.id.repository());
        let mut names = path.split('/').filter(|name| !name.is_empty());
        let mut id = self.commit.as_str().to_owned();
        loop {
            let folder = Tree { repository: repository.clone(), id };
            let Some(entries) = git.call(folder).await? else { return Ok(None) };
            let Some(name) = names.next() else { return Ok(Some(Found::Folder(entries))) };
            let entry = entries.into_iter().find(|entry| entry.name == name);
            match entry {
                Some(entry) if entry.kind == CodeEntryKind::Tree => id = entry.id,
                Some(entry) if names.next().is_none() => return Ok(Some(Found::File(entry.id))),
                _ => return Ok(None),
            }
        }
    }

    /// What the page shows of the file `found` at `path`.
    async fn show(&self, path: &str, found: Option<Found>) -> Result<CodeFile, Failure> {
        let id = match found {
            Some(Found::File(id)) => id,
            Some(Found::Folder(_)) => return Ok(CodeFile::Folder),
            None => return Ok(CodeFile::Missing),
        };
        let bytes = self.view.server.git.file(&self.project.id, &id).await?;
        let Some(bytes) = bytes else { return Ok(CodeFile::Missing) };
        let size = bytes.len();
        if size > FILE_BYTES {
            return Ok(CodeFile::TooLarge);
        }
        let address = self.project.address.to_string();
        let url = RAW_CODE.href(&CodePath { address, path: format!("{}/{path}", self.commit) });
        Ok(match text_of(&bytes) {
            Some(text) => CodeFile::Text { text, size, url },
            None => CodeFile::Binary { size, url },
        })
    }
}

/// The folders first, then the files, by name.
fn sorted(mut entries: Vec<Entry>) -> Vec<Entry> {
    entries
        .sort_by_cached_key(|entry| (entry.kind != CodeEntryKind::Tree, entry.name.to_lowercase()));
    entries
}

/// Whether the page shows the file below the entries of its folder: the rule of `findReadme` of the web app.
fn is_readme(entry: &Entry) -> bool {
    const NAMES: [&str; 4] = ["readme", "readme.md", "readme.markdown", "readme.txt"];
    entry.kind == CodeEntryKind::Blob && NAMES.contains(&&*entry.name.to_ascii_lowercase())
}

/// A commit. Its author is the checked person (`person_of`), not the author that the commit names.
fn row(commit: &Commit, versions: &[VersionRow]) -> CodeCommit {
    CodeCommit {
        hash: commit.id.to_string(),
        message: commit.message.clone(),
        author: person_of(commit, versions).to_owned(),
        time: iso_time(commit.committer.time),
        parents: commit.parents.iter().map(ToString::to_string).collect(),
    }
}

/// The drafts, then `main` when it has a version.
async fn branches(view: &View, project: &Project) -> Result<Vec<CodeBranch>, Failure> {
    let drafts = view.server.drafts(&project.id).await?.into_iter();
    let drafts = drafts.map(|draft| (draft.branch, draft.head));
    let latest = view.server.latest(&project.id).await?;
    let main = latest.map(|version| ("main".to_owned(), version.commit));
    let heads = drafts.chain(main);
    Ok(heads.map(|(name, commit)| CodeBranch { name, commit: commit.to_string() }).collect())
}

/// The commit of a branch or of a commit id.
fn commit_at(branches: &[CodeBranch], at: &str) -> Option<CommitId> {
    let branch = branches.iter().find(|branch| branch.name == at);
    CommitId::parse(branch.map_or(at, |branch| &branch.commit))
}

/// The ref and the path of a link. The name of a branch can have a `/`: the longest branch that starts
/// the link is the ref. With none, the first part is (a commit, for example).
fn split(branches: &[CodeBranch], link: &str) -> (String, String) {
    let rest = |name: &str| match link.strip_prefix(name)? {
        "" => Some(String::new()),
        rest => rest.strip_prefix('/').map(ToOwned::to_owned),
    };
    let names = branches.iter().map(|branch| branch.name.as_str()).chain(["main"]);
    let found = names.filter_map(|name| Some((name, rest(name)?)));
    if let Some((name, rest)) = found.max_by_key(|(name, _)| name.len()) {
        return (name.to_owned(), rest);
    }
    let (name, rest) = link.split_once('/').unwrap_or((link, ""));
    (if link.is_empty() { "main" } else { name }.to_owned(), rest.to_owned())
}
