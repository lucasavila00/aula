//! The actions of the web app: `aula-cloud-contract` says what each does. An action
//! answers with the page to show next.
//!
//! Publish and Close can be refused because the page is old: the page of the draft then says why.

use aula_cloud_contract::{
    AfterRetry, ArchiveProject, BranchPath, BuildPath, BuildState, CloseComment, CloseDraft,
    CommitPath, CreateProject, ProjectErrors, ProjectPath, PublishDraft, RenameDraft,
    RenameProject, RetryBuild, SetCodeMode, SetLevel, SetShowArchived, SetVisibility, ShowActivity,
    ShowClosedComments, ShowCommits, ShowPeople, ShowProjects, ShowWarnings, StartThread,
    TextErrors, ThreadChange, VideoPath, VideoQuery, WriteComment, WriteMessage,
};
use aula_git_server::{CommitId, Error, Publish as Publishing};
use aula_inertia::{Reply, Request, failure, page_again, page_at, page_here, redirect};
use axum::http::{HeaderMap, StatusCode};

use super::WebApp;
use super::activity::activity_page;
use super::builds::build_page;
use super::changes::{plural, version_at};
use super::drafts::{commits_page, draft_href, draft_page, whole};
use super::listed::home_page;
use super::people::people_page;
use super::projects::videos_page;
use super::video::video_page;
use super::view::{Project, View, drafts_href, missing, project_href, reading};
use crate::activity::{Action, Actor, Draft, record};
use crate::answer::Failure;
use crate::builds;
use crate::comments::{ClosedPage, NewComment};
use crate::levels::Right;
use crate::projects::{Address, Closed, ProjectId, Unarchived};
use crate::records::{Build, BuildId, clean_name, current, newest};
use crate::server::Server;
use crate::threads::Write;

fn bad(message: &str) -> Reply {
    failure(StatusCode::BAD_REQUEST, message)
}

/// The errors of the name `name`, and of `address` for the project `of` (`None` for a new one).
async fn project_errors(
    server: &Server,
    name: &str,
    address: Option<&Address>,
    of: Option<&ProjectId>,
) -> Result<ProjectErrors, Failure> {
    let address = match address {
        None => Some("Type an address with 1 to 63 letters, digits and hyphens."),
        Some(address) => match server.unarchived(address.as_str()).await? {
            Err(Closed::Missing) => None,
            Err(Closed::Archived) => Some("An archived project has this address. Change it."),
            Ok(owner) if Some(&owner.id) == of => None,
            Ok(_) => Some("Another project has this address. Change it."),
        },
    };
    Ok(ProjectErrors { name: name.is_empty().then_some("Type a name."), address })
}

/// The page `back` again, with why the server refused the text.
fn text_refused(back: String, text: String) -> Reply {
    page_again(back, &TextErrors { text })
}

/// The path and the query of the page `back` of the app.
fn page_of(app: &WebApp, back: &str) -> Result<String, Reply> {
    let root = &app.server.settings.app.root;
    let page = root.join(back).ok().filter(|page| page.origin() == root.origin());
    let page = page.ok_or_else(|| bad("back is a path of the web app"))?;
    let query = page.query().map(|query| format!("?{query}")).unwrap_or_default();
    Ok(format!("{}{query}", page.path()))
}

/// The project of an action on a draft, or why the action is refused.
async fn project_of_draft(
    view: &View,
    address: &str,
    branch: &str,
) -> Result<Unarchived<Project>, Reply> {
    let project = match view.server.unarchived(address).await? {
        Ok(row) => row.open(&view.server)?,
        Err(Closed::Archived) => {
            return Err(failure(StatusCode::FORBIDDEN, Closed::Archived.why(address)));
        }
        Err(Closed::Missing) => None,
    };
    let project = project.ok_or_else(|| missing(Closed::Missing.why(address)))?;
    if branch == "main" {
        return Err(bad("main is not a draft: publish a draft"));
    }
    Ok(project)
}

/// Makes a project. The home page shows why it cannot.
pub async fn create(app: WebApp, request: Request, body: CreateProject) -> Result<Reply, Reply> {
    let person = app.person(&request).await?;
    let (name, address) = (clean_name(&body.name), Address::parse(&body.address));
    if let (false, Some(address)) = (name.is_empty(), &address)
        && app.server.create_project(address, &name, Actor::web(&person.id)).await?
    {
        return Ok(redirect(project_href(address)));
    }
    let errors = project_errors(&app.server, &name, address.as_ref(), None).await?;
    Ok(page_again("/", &errors))
}

/// Gives a project its name and its main address. The page `back` shows why it cannot.
pub async fn rename(app: WebApp, request: Request, body: RenameProject) -> Result<Reply, Reply> {
    let view = View::of(&app, &request).await?;
    let project = view.unarchived(&body.address).await?;
    let back = page_of(&app, &body.back)?;
    let (name, address) = (clean_name(&body.name), Address::parse(&body.new_address));
    if let (false, Some(address)) = (name.is_empty(), &address)
        && app.server.rename_project(&project, &name, address, &view.person.id).await?
    {
        // A page of the project moves to its main address.
        return Ok(redirect(back));
    }
    let of = Some(&project.id);
    let errors = project_errors(&app.server, &name, address.as_ref(), of).await?;
    Ok(page_again(back, &errors))
}

/// Hides a project. Its git repository and its builds stay.
pub async fn archive(app: WebApp, request: Request, body: ArchiveProject) -> Result<Reply, Reply> {
    let view = View::of(&app, &request).await?;
    let allowed = view.person.allow(Right::ArchiveProject)?;
    let project = view.unarchived(&body.address).await?;
    app.server.archive(&project, &allowed).await?;
    Ok(redirect("/"))
}

/// Sets who can watch the published videos of a project. The page `back` shows the new value.
pub async fn set_visibility(
    app: WebApp,
    request: Request,
    body: SetVisibility,
) -> Result<Reply, Reply> {
    let view = View::of(&app, &request).await?;
    let allowed = view.person.allow(Right::ChangeVisibility)?;
    let project = view.unarchived(&body.address).await?;
    let back = page_of(&app, &body.back)?;
    app.server.set_visibility(&project, body.visibility, &allowed).await?;
    Ok(redirect(back))
}

pub async fn rename_draft(
    app: WebApp,
    request: Request,
    body: RenameDraft,
) -> Result<Reply, Reply> {
    let RenameDraft { address, branch, name } = &body;
    let view = View::of(&app, &request).await?;
    let project = project_of_draft(&view, address, branch).await?;
    let name = clean_name(name);
    if name.is_empty() {
        return Err(bad("a draft needs a name"));
    }
    if project.refs.branch(branch).is_none() {
        return Err(missing("the project has no such draft"));
    }
    app.server.rename_draft(&project, branch, &name, &view.person.id).await?;
    Ok(redirect(draft_href(&project.address, branch)))
}

/// Publishes a draft at its head: a new version, with the name of the draft.
pub async fn publish(app: WebApp, request: Request, body: PublishDraft) -> Result<Reply, Reply> {
    let PublishDraft { address, branch, commit, base } = body;
    let view = View::of(&app, &request).await?;
    let project = project_of_draft(&view, &address, &branch).await?;
    let commit =
        CommitId::parse(&commit).ok_or_else(|| bad("Publish needs the whole commit id"))?;
    let base = match &*base {
        "none" => None,
        base => {
            let base = CommitId::parse(base);
            Some(base.ok_or_else(|| bad("Publish needs the whole commit id of the base"))?)
        }
    };
    let server = &app.server;
    let aula = match built(server, &project.id, &commit).await? {
        Ok(aula) => aula,
        Err(why) => return refused_publish(&view, &project, branch, &why).await,
    };
    let title = server.branch_name(&project.id, &branch).await?;
    let publishing = Publishing {
        draft: &branch,
        commit: &commit,
        base: base.as_ref(),
        title: &title,
        published_by: &view.person.email,
        aula: &aula,
    };
    let published = {
        // A new thread has the same lock: it is counted here, or it finds a published draft.
        let _turn = server.threads.lock().await;
        match server.open_threads(&project.id, &branch).await? {
            0 => reading(|| server.repositories.publish(project.id.repository(), &publishing)),
            open => Err(Error::Refused(format!(
                "the draft has {}: close each one, then publish",
                plural(open, "open comment", "open comments")
            ))),
        }
    };
    match published {
        Ok(published) => {
            let (main, person) = (&published.commit, &view.person.id);
            builds::copy_to_main(server, &project, &commit, main, &branch, person).await?;
            Ok(redirect(draft_href(&project.address, &branch)))
        }
        Err(Error::Refused(why)) => refused_publish(&view, &project, branch, &why).await,
        Err(Error::Failed(error)) => Err(error.into()),
    }
}

async fn refused_publish(
    view: &View,
    project: &Project,
    branch: String,
    why: &str,
) -> Result<Reply, Reply> {
    refused(view, project, branch, format!("Publish refused: {why}")).await
}

/// The version of aula of the build of a draft, or why the draft cannot be published.
async fn built(
    server: &Server,
    project: &ProjectId,
    commit: &CommitId,
) -> Result<Result<String, String>, Failure> {
    let builds = server.builds_of(project, commit.as_str()).await?;
    if let Some(build) = current(&builds) {
        return match server.said_of(Some(build))? {
            Some(said) => Ok(Ok(said.snapshot.aula)),
            None => {
                Err(format!("the build {} passed, and has no result of it", build.id.key()).into())
            }
        };
    }
    let why = match newest(&builds) {
        Some(Build { state: BuildState::Refused, error, .. }) => {
            let error = error.as_deref().unwrap_or_default();
            return Ok(Err(format!("the build of the draft was refused: {error}")));
        }
        Some(Build { state: BuildState::Stopped, .. }) => {
            "the build of the draft stopped: retry it, and publish the draft when its build passes"
        }
        Some(build) if !build.is_active() => {
            "the build of the draft failed: publish the draft when a new push fixes its errors"
        }
        _ => "the build of the draft has not ended: publish the draft when its build passes",
    };
    Ok(Err(why.to_owned()))
}

/// Writes a comment on a sentence of a version. The page `back` shows that the text is missing.
pub async fn write_comment(
    app: WebApp,
    request: Request,
    body: WriteComment,
) -> Result<Reply, Reply> {
    let WriteComment { address, commit, video, chapter, number, text, back } = body;
    let view = View::of(&app, &request).await?;
    let project = view.unarchived(&address).await?;
    let back = page_of(&app, &back)?;
    let text = text.trim();
    if text.is_empty() {
        return Ok(text_refused(back, "Write the comment.".to_owned()));
    }
    let versions = project.versions()?;
    let commit = CommitId::parse(&commit).filter(|commit| version_at(&versions, commit).is_some());
    let commit = commit.ok_or_else(|| bad("a comment is on a published version"))?;
    let number = whole(number).ok_or_else(|| bad("number is the number of a sentence"))?;
    let by = Actor::web(&view.person.id);
    let comment =
        NewComment { commit: &commit, video: &video, chapter: &chapter, number, text, by };
    let said = app.server.said(&project.id, commit.as_str()).await?;
    if app.server.write_comment(&project, said.as_ref(), comment).await?.is_none() {
        return Err(missing("the version has no such sentence"));
    }
    Ok(redirect(back))
}

/// Closes a comment, with why. The page `back` shows that the text is missing.
pub async fn close_comment(
    app: WebApp,
    request: Request,
    body: CloseComment,
) -> Result<Reply, Reply> {
    let view = View::of(&app, &request).await?;
    let project = view.unarchived(&body.address).await?;
    let back = page_of(&app, &body.back)?;
    let text = body.text.trim();
    if text.is_empty() {
        return Ok(text_refused(back, "Write why you close the comment.".to_owned()));
    }
    app.server.close_comment(&project, &body.comment, text, &view.person.id).await?;
    Ok(redirect(back))
}

/// Starts a thread of a draft.
pub async fn start_thread(
    app: WebApp,
    request: Request,
    body: StartThread,
) -> Result<Reply, Reply> {
    let StartThread { address, branch, text, back } = body;
    write_in_thread(&app, &request, &address, &branch, Write::Start, &text, &back).await
}

/// Writes in a thread of a draft: an answer, or why it closes or opens again.
pub async fn write_message(
    app: WebApp,
    request: Request,
    body: WriteMessage,
) -> Result<Reply, Reply> {
    let WriteMessage { address, branch, thread, text, does, back } = body;
    let write = match does {
        None => Write::Answer(&thread),
        Some(ThreadChange::Close) => Write::Close(&thread),
        Some(ThreadChange::Open) => Write::Reopen(&thread),
    };
    write_in_thread(&app, &request, &address, &branch, write, &text, &back).await
}

/// Writes a message on a draft. The dialog on the page `back` shows why it cannot.
async fn write_in_thread(
    app: &WebApp,
    request: &Request,
    address: &str,
    branch: &str,
    write: Write<'_>,
    text: &str,
    back: &str,
) -> Result<Reply, Reply> {
    let view = View::of(app, request).await?;
    project_of_draft(&view, address, branch).await?;
    let back = page_of(app, back)?;
    match app
        .server
        .write_message(address, branch, write, text, Actor::web(&view.person.id))
        .await?
    {
        Ok(_) => Ok(redirect(back)),
        Err(refused) => Ok(text_refused(back, refused.why())),
    }
}

/// The page of a video or of a project, with a page of its closed comments.
pub async fn show_closed_comments(
    app: WebApp,
    request: Request,
    body: ShowClosedComments,
) -> Result<Reply, Reply> {
    let view = View::of(&app, &request).await?;
    let ShowClosedComments { address, link, cursor } = body;
    let shown = Some(ClosedPage { cursor: cursor.as_deref() });
    Ok(match link {
        Some(link) => {
            let path = VideoPath { link };
            let page = video_page(&view, &path, VideoQuery { at: None }, shown).await?;
            page_at(&aula_cloud_contract::VIDEO, &path, &VideoQuery { at: None }, &page)
        }
        None => {
            let path = ProjectPath { address };
            let page = videos_page(&view, &path, shown).await?;
            page_at(&aula_cloud_contract::PROJECT, &path, &(), &page)
        }
    })
}

/// The history of a branch, with more commits than the page shows.
pub async fn show_commits(
    app: WebApp,
    request: Request,
    body: ShowCommits,
) -> Result<Reply, Reply> {
    let view = View::of(&app, &request).await?;
    let ShowCommits { address, branch, shown } = body;
    let project = view.project(&address).await?;
    let shown = whole(shown).ok_or_else(|| bad("shown is a count of commits"))?;
    let path = BranchPath { address: project.address.to_string(), branch };
    let page = commits_page(&view, &path, shown).await?;
    Ok(page_at(&aula_cloud_contract::COMMITS, &path, &(), &page))
}

/// The page of a build, with another page of its warnings.
pub async fn show_warnings(
    app: WebApp,
    request: Request,
    body: ShowWarnings,
) -> Result<Reply, Reply> {
    let view = View::of(&app, &request).await?;
    let ShowWarnings { address, commit, n, cursor } = body;
    let address = view.project(&address).await?.address.to_string();
    let path = BuildPath { address, commit, n };
    let page = build_page(&view, &path, cursor.as_deref()).await?;
    Ok(page_at(&aula_cloud_contract::BUILD, &path, &(), &page))
}

/// The page of the activity, with another page of its actions.
pub async fn show_activity(
    app: WebApp,
    request: Request,
    body: ShowActivity,
) -> Result<Reply, Reply> {
    let view = View::of(&app, &request).await?;
    let page = activity_page(&view, body.cursor.as_deref()).await?;
    Ok(page_at(&aula_cloud_contract::ACTIVITY, &(), &(), &page))
}

/// The page of the people, with another page of its list.
pub async fn show_people(app: WebApp, request: Request, body: ShowPeople) -> Result<Reply, Reply> {
    let view = View::of(&app, &request).await?;
    let page = people_page(&view, body.cursor.as_deref()).await?;
    Ok(page_at(&aula_cloud_contract::PEOPLE, &(), &(), &page))
}

/// The home page of a person with no sign-in, with another page of the listed projects. `Server::opens_page`
/// (`strangers.rs`) opens it for a stranger. With no such project, `/` has the answer.
pub async fn show_projects(
    app: WebApp,
    request: Request,
    body: ShowProjects,
) -> Result<Reply, Reply> {
    let Some(page) = home_page(&app.server, body.cursor.as_deref()).await? else {
        return Ok(redirect("/"));
    };
    let home = Request { url: app.server.settings.app.root.clone(), ..request };
    Ok(page_here(&home, &page, HeaderMap::new()))
}

/// Gives a person a level.
pub async fn set_level(app: WebApp, request: Request, body: SetLevel) -> Result<Reply, Reply> {
    let allowed = app.person(&request).await?.allow(Right::ChangeLevels)?;
    let cursor = app.server.set_level(&allowed, &body.person, body.level).await?;
    // An admin can change their own level: this reads it again.
    let view = View::of(&app, &request).await?;
    let page = people_page(&view, Some(&cursor)).await?;
    Ok(page_at(&aula_cloud_contract::PEOPLE, &(), &(), &page))
}

/// Builds the commit of a build again.
pub async fn retry(app: WebApp, request: Request, body: RetryBuild) -> Result<Reply, Reply> {
    let RetryBuild { address, commit, n, redirect: after } = body;
    let view = View::of(&app, &request).await?;
    let server = &app.server;
    let project = server.unarchived(&address).await?.map_err(|_| missing("not found"))?;
    let asked = whole(n).and_then(|n| i64::try_from(n).ok());
    let asked = asked.ok_or_else(|| missing("not found"))?;
    if server.build(&BuildId::of(&project.id, &commit, asked)).await?.is_none() {
        return Err(missing("not found"));
    }
    // The page offers Retry only when it is possible: this page is old.
    let next = builds::retry(server, &project, &commit, Actor::web(&view.person.id)).await?;
    let next = next.map_err(|_| {
        let message = "this build cannot run again now: load its page again";
        failure(StatusCode::CONFLICT, message)
    })?;
    // The page of a build does not reload: it opens when the build is ended.
    let build = builds::ended(server, &next).await?;
    let address = project.address.to_string();
    Ok(redirect(match after {
        AfterRetry::Commit => {
            aula_cloud_contract::COMMIT.href(&CommitPath { address, commit }, &())
        }
        AfterRetry::Build => {
            let n = f64::from(u32::try_from(build.n)?);
            aula_cloud_contract::BUILD.href(&BuildPath { address, commit, n }, &())
        }
    }))
}

/// Closes a draft at its head. The page of the draft shows why it cannot.
pub async fn close(app: WebApp, request: Request, body: CloseDraft) -> Result<Reply, Reply> {
    let CloseDraft { address, branch, commit } = body;
    let view = View::of(&app, &request).await?;
    let project = project_of_draft(&view, &address, &branch).await?;
    let commit = CommitId::parse(&commit).ok_or_else(|| bad("Close needs the whole commit id"))?;
    match reading(|| app.server.repositories.close(project.id.repository(), &branch, &commit)) {
        Ok(()) => {
            let database = &app.server.database;
            let closed = Action::DraftClosed(Draft::of(database, &project.id, &branch).await?);
            record(&mut *database.acquire().await?, Actor::web(&view.person.id), &closed).await?;
            Ok(redirect(drafts_href(&project.address)))
        }
        Err(Error::Refused(why)) => {
            let why = format!("Close refused: {why}");
            refused(&view, &project, branch, why).await
        }
        Err(Error::Failed(error)) => Err(error.into()),
    }
}

/// The page of a draft, with which action is refused and why.
async fn refused(
    view: &View,
    project: &Project,
    branch: String,
    why: String,
) -> Result<Reply, Reply> {
    let path = BranchPath { address: project.address.to_string(), branch };
    let page = draft_page(view, &path, Some(why)).await?;
    Ok(page_at(&aula_cloud_contract::DRAFT, &path, &(), &page))
}

/// Shows the archived projects to an admin, or hides them.
pub async fn show_archived(
    app: WebApp,
    request: Request,
    body: SetShowArchived,
) -> Result<Reply, Reply> {
    let allowed = app.person(&request).await?.allow(Right::ShowArchived)?;
    app.server.set_show_archived(&allowed, body.show_archived).await?;
    Ok(redirect(page_of(&app, &body.back)?))
}

pub async fn code_mode(app: WebApp, request: Request, body: SetCodeMode) -> Result<Reply, Reply> {
    let view = View::of(&app, &request).await?;
    app.server.set_code_mode(&view.person.id, body.code_mode).await?;
    Ok(redirect(page_of(&app, &body.back)?))
}
