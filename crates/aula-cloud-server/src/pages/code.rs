//! The code of a project: the web app reads the files and the commits with
//! `/api/artifacts/` (`artifacts.rs`). The page only says where it is.

use aula_cloud_contract::{CodeLocation, CodePath, CodeProps, ProjectPath};
use aula_cloud_store::projects::Project;
use aula_cloud_store::records::DraftRow;
use aula_inertia::{Reply, Request};

use super::WebApp;
use super::view::{View, head, missing};

pub async fn root(
    app: WebApp,
    view: View,
    request: Request,
    path: ProjectPath,
    (): (),
) -> Result<CodeProps, Reply> {
    let path = CodePath { address: path.address, path: String::new() };
    folder(app, view, request, path, ()).await
}

/// A folder at a ref.
pub async fn folder(
    _: WebApp,
    view: View,
    _: Request,
    path: CodePath,
    (): (),
) -> Result<CodeProps, Reply> {
    let project = view.project(&path.address).await?;
    let drafts = view.server.drafts(&project.id).await?;
    let (at, path) = split(&drafts, &path.path);
    let location = location(&view, &project, at, path, None).await?;
    page(&view, &project, location).await
}

/// A file at a ref.
pub async fn file(
    _: WebApp,
    view: View,
    _: Request,
    path: CodePath,
    (): (),
) -> Result<CodeProps, Reply> {
    let project = view.project(&path.address).await?;
    let drafts = view.server.drafts(&project.id).await?;
    let (at, file) = split(&drafts, &path.path);
    if file.is_empty() {
        return Err(missing("no file at this link"));
    }
    let folder = file.rsplit_once('/').map_or("", |(folder, _)| folder).to_owned();
    let location = location(&view, &project, at, folder, Some(file)).await?;
    page(&view, &project, location).await
}

async fn page(
    view: &View,
    project: &Project,
    location: Option<CodeLocation>,
) -> Result<CodeProps, Reply> {
    Ok(CodeProps {
        bar: view.bar_of_project(project),
        head: head(&["Code", &project.name]),
        project: view.head_of(project).await?,
        location,
    })
}

/// A place in the code, or `None` for `main` of a project with nothing published.
async fn location(
    view: &View,
    project: &Project,
    at: String,
    path: String,
    file: Option<String>,
) -> Result<Option<CodeLocation>, Reply> {
    let known = at != "main" || view.server.latest(&project.id).await?.is_some();
    let repo = project.address.to_string();
    Ok(known.then_some(CodeLocation { repo, at, path: Some(path), file }))
}

/// The ref and the path of a link. The name of a branch can have a `/`: the longest branch that starts
/// the link is the ref. With none, the first part is (a commit, for example).
fn split(drafts: &[DraftRow], link: &str) -> (String, String) {
    let rest = |name: &str| match link.strip_prefix(name)? {
        "" => Some(String::new()),
        rest => rest.strip_prefix('/').map(ToOwned::to_owned),
    };
    let branches = drafts.iter().map(|draft| draft.branch.as_str()).chain(["main"]);
    let found = branches.filter_map(|name| Some((name, rest(name)?)));
    if let Some((name, rest)) = found.max_by_key(|(name, _)| name.len()) {
        return (name.to_owned(), rest);
    }
    let (name, rest) = link.split_once('/').unwrap_or((link, ""));
    (if link.is_empty() { "main" } else { name }.to_owned(), rest.to_owned())
}
