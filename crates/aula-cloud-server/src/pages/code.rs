//! The code browser of a project: the web app reads the files and the commits with
//! `/api/artifacts/` (`artifacts.rs`). The page only says where it is.

use aula_cloud_contract::{CodeLocation, CodePath, CodeProps, CodeQuery, CodeTab, RepositoryPath};
use aula_inertia::{Reply, Request};

use super::WebApp;
use super::view::{Project, View, missing};

pub async fn root(
    app: WebApp,
    request: Request,
    path: RepositoryPath,
    query: CodeQuery,
) -> Result<CodeProps, Reply> {
    let path = CodePath { repository: path.repository, path: String::new() };
    folder(app, request, path, query).await
}

/// A folder at a ref, or the commits of the ref.
pub async fn folder(
    app: WebApp,
    request: Request,
    path: CodePath,
    query: CodeQuery,
) -> Result<CodeProps, Reply> {
    let view = View::of(&app, &request).await?;
    let project = view.project(&path.repository)?;
    let (at, folder) = split(&project, &path.path);
    let location = if query.tab == Some(CodeTab::Commits) {
        let commit = query.commit.filter(|commit| !commit.is_empty());
        let repo = project.id.clone();
        CodeLocation { repo, at, tab: CodeTab::Commits, path: None, file: None, commit }
    } else {
        let (repo, path) = (project.id.clone(), Some(folder));
        CodeLocation { repo, at, tab: CodeTab::Files, path, file: None, commit: None }
    };
    Ok(CodeProps { bar: view.bar_of_project(&project.id), repository: project.id, location })
}

/// A file at a ref.
pub async fn file(
    app: WebApp,
    request: Request,
    path: CodePath,
    (): (),
) -> Result<CodeProps, Reply> {
    let view = View::of(&app, &request).await?;
    let project = view.project(&path.repository)?;
    let (at, file) = split(&project, &path.path);
    if file.is_empty() {
        return Err(missing("no file at this link"));
    }
    let folder = file.rsplit_once('/').map_or("", |(folder, _)| folder).to_owned();
    let location = CodeLocation {
        repo: project.id.clone(),
        at,
        tab: CodeTab::Files,
        path: Some(folder),
        file: Some(file),
        commit: None,
    };
    Ok(CodeProps { bar: view.bar_of_project(&project.id), repository: project.id, location })
}

/// The ref and the path of a link. The name of a branch can have a `/`: the longest branch that starts
/// the link is the ref. With none, the first part is (a commit, for example).
fn split(project: &Project, link: &str) -> (String, String) {
    let rest = |name: &str| match link.strip_prefix(name)? {
        "" => Some(String::new()),
        rest => rest.strip_prefix('/').map(ToOwned::to_owned),
    };
    let branches = project.refs.branches().map(|(name, _)| name).chain(["main"]);
    let found = branches.filter_map(|name| Some((name, rest(name)?)));
    if let Some((name, rest)) = found.max_by_key(|(name, _)| name.len()) {
        return (name.to_owned(), rest);
    }
    let (name, rest) = link.split_once('/').unwrap_or((link, ""));
    (if link.is_empty() { "main" } else { name }.to_owned(), rest.to_owned())
}
