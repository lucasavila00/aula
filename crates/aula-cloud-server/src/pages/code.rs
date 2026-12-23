//! The code of a project: the web app reads the files and the commits with
//! `/api/artifacts/` (`artifacts.rs`). The page only says where it is.

use aula_cloud_contract::{CodeLocation, CodePath, CodeProps, RepositoryPath};
use aula_inertia::{Reply, Request};

use super::WebApp;
use super::view::{Project, View, missing};

pub async fn root(
    app: WebApp,
    request: Request,
    path: RepositoryPath,
    (): (),
) -> Result<CodeProps, Reply> {
    let path = CodePath { repository: path.repository, path: String::new() };
    folder(app, request, path, ()).await
}

/// A folder at a ref.
pub async fn folder(
    app: WebApp,
    request: Request,
    path: CodePath,
    (): (),
) -> Result<CodeProps, Reply> {
    let view = View::of(&app, &request).await?;
    let project = view.project(&path.repository)?;
    let (at, path) = split(&project, &path.path);
    let location = location(&project, at, path, None);
    let head = view.head_of(&project, &project.versions()?).await?;
    Ok(CodeProps { bar: view.bar_of_project(), project: head, location })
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
    let location = location(&project, at, folder, Some(file));
    let head = view.head_of(&project, &project.versions()?).await?;
    Ok(CodeProps { bar: view.bar_of_project(), project: head, location })
}

/// A place in the code, or `None` for `main` of a project with nothing published.
fn location(
    project: &Project,
    at: String,
    path: String,
    file: Option<String>,
) -> Option<CodeLocation> {
    let known = at != "main" || project.refs.main().is_some();
    known.then(|| CodeLocation { repo: project.id.clone(), at, path: Some(path), file })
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
