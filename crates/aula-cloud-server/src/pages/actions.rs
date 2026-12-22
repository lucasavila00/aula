//! The actions of the web app: `packages/aula-cloud-core/src/actions.ts` says what each does. An action
//! answers with the page to show next.

use aula_git_server::{CommitId, Error, RepositoryId};
use aula_inertia::{Action, Reply, Request, failure, page_at, redirect};
use axum::http::StatusCode;
use serde::Deserialize;

use super::WebApp;
use super::drafts::{draft_href, draft_page};
use super::projects::videos_page;
use super::props::{self, BranchPath, PageView, ProjectErrors, RepositoryPath, ViewQuery};
use super::view::{Project, View, missing, project_href, reading};
use crate::records::clean_name;

pub const CREATE: Action<Create> = Action::new("/actions/project/create");
pub const RENAME: Action<Rename> = Action::new("/actions/project/rename");
pub const ARCHIVE: Action<Archive> = Action::new("/actions/project/archive");
pub const RENAME_DRAFT: Action<RenameDraft> = Action::new("/actions/draft/rename");
pub const CLOSE: Action<Close> = Action::new("/actions/draft/close");
pub const CODE_MODE: Action<CodeMode> = Action::new("/actions/code-mode");

#[derive(Deserialize)]
pub struct Create {
    repository: String,
    name: String,
}

#[derive(Deserialize)]
pub struct Rename {
    repository: String,
    name: String,
    /// The page to show again.
    back: String,
}

#[derive(Deserialize)]
pub struct Archive {
    repository: String,
}

#[derive(Deserialize)]
pub struct RenameDraft {
    repository: String,
    branch: String,
    name: String,
}

#[derive(Deserialize)]
pub struct Close {
    repository: String,
    branch: String,
    /// The head of the draft that the page showed.
    commit: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CodeMode {
    code_mode: bool,
    /// The page to show again.
    back: String,
}

fn bad(message: &str) -> Reply {
    failure(StatusCode::BAD_REQUEST, message)
}

/// Shows the page `back` of the app again.
fn back_to(app: &WebApp, back: &str) -> Result<Reply, Reply> {
    let root = &app.server.settings.app.root;
    let page = root.join(back).ok().filter(|page| page.origin() == root.origin());
    let page = page.ok_or_else(|| bad("back is a path of the web app"))?;
    let query = page.query().map(|query| format!("?{query}")).unwrap_or_default();
    Ok(redirect(format!("{}{query}", page.path())))
}

/// The project of an action on a draft, or why the action is refused.
fn project_of_draft(view: &View, repository: &str, branch: &str) -> Result<Project, Reply> {
    if view.is_archived(repository) {
        let message = format!("the repository {repository} is archived");
        return Err(failure(StatusCode::FORBIDDEN, message));
    }
    let project = view.project(repository)?;
    if branch == "main" {
        return Err(bad("main is not a draft: publish a draft"));
    }
    Ok(project)
}

/// Makes a project. The home page shows why it cannot.
pub async fn create(app: WebApp, request: Request, body: Create) -> Result<Reply, Reply> {
    let view = View::of(&app, &request).await?;
    let repositories = &app.server.repositories;
    let repository = RepositoryId::parse(&body.repository);
    let id = match &repository {
        None => Some("Type an address with 1 to 63 letters, digits and hyphens."),
        Some(_) if view.is_archived(&body.repository) => {
            Some("An archived project has this address. Change it.")
        }
        Some(repository) => reading(|| repositories.read(repository))?
            .map(|_| "Another project has this address. Change it."),
    };
    let name = clean_name(&body.name);
    if let (None, false, Some(repository)) = (id, name.is_empty(), &repository) {
        reading(|| repositories.create(repository))?;
        app.server.name_repository(repository.as_str(), &name).await?;
        return Ok(redirect(project_href(repository.as_str())));
    }
    let errors = ProjectErrors {
        name: name.is_empty().then(|| "Type a name.".to_owned()),
        id: id.map(ToOwned::to_owned),
    };
    Ok(page_at(&props::VIDEOS, &(), &(), &videos_page(&view, errors).await?))
}

pub async fn rename(app: WebApp, request: Request, body: Rename) -> Result<Reply, Reply> {
    let project = View::of(&app, &request).await?.project(&body.repository)?;
    let name = clean_name(&body.name);
    if name.is_empty() {
        return Err(bad("A project needs a name"));
    }
    app.server.name_repository(&project.id, &name).await?;
    back_to(&app, &body.back)
}

/// Hides a project. Its git repository and its builds stay.
pub async fn archive(app: WebApp, request: Request, body: Archive) -> Result<Reply, Reply> {
    let view = View::of(&app, &request).await?;
    let project = view.project(&body.repository)?;
    app.server.archive(&project.id, view.user()).await?;
    Ok(redirect("/"))
}

pub async fn rename_draft(
    app: WebApp,
    request: Request,
    body: RenameDraft,
) -> Result<Reply, Reply> {
    let RenameDraft { repository, branch, name } = &body;
    let project = project_of_draft(&View::of(&app, &request).await?, repository, branch)?;
    let name = clean_name(name);
    if name.is_empty() {
        return Err(bad("a draft needs a name"));
    }
    if project.refs.branch(branch).is_none() {
        return Err(missing("the project has no such draft"));
    }
    app.server.rename_draft(repository, branch, &name).await?;
    Ok(redirect(draft_href(repository, branch)))
}

/// Closes a draft at its head. The page of the draft shows why it cannot.
pub async fn close(app: WebApp, request: Request, body: Close) -> Result<Reply, Reply> {
    let Close { repository, branch, commit } = body;
    let view = View::of(&app, &request).await?;
    project_of_draft(&view, &repository, &branch)?;
    let commit = CommitId::parse(&commit).ok_or_else(|| bad("Close needs the whole commit id"))?;
    let id = RepositoryId::parse(&repository).ok_or_else(|| missing("not found"))?;
    match reading(|| app.server.repositories.close(&id, &branch, &commit)) {
        Ok(()) => Ok(redirect(props::DRAFTS.href(&RepositoryPath { repository }, &()))),
        Err(Error::Refused(why)) => refused(&view, BranchPath { repository, branch }, why).await,
        Err(Error::Failed(error)) => Err(error.into()),
    }
}

/// The page of a draft, with why its action is refused.
async fn refused(view: &View, path: BranchPath, why: String) -> Result<Reply, Reply> {
    let page = draft_page(view, &path, PageView::Changes, Some(why)).await?;
    Ok(page_at(&props::DRAFT, &path, &ViewQuery::default(), &page))
}

pub async fn code_mode(app: WebApp, request: Request, body: CodeMode) -> Result<Reply, Reply> {
    let view = View::of(&app, &request).await?;
    app.server.set_code_mode(view.user(), body.code_mode).await?;
    back_to(&app, &body.back)
}
