//! The actions of the web app: `aula-cloud-contract` says what each does. An action
//! answers with the page to show next.
//!
//! Publish and Close can be refused because the page is old: the page of the draft then says why.

use crate::answer::Reply;
use aula_cloud_contract::{
    AddressRefusal, AnswerComment, ArchiveProject, BranchPath, ChangeComment, CloseDraft,
    CloseIssue, CommentChange, CopyAction, CreateProject, DraftAction, MakeCopy, NameErrors,
    NameRefusal, PROJECT, ProjectPath, PublishDraft, Refusal, RefusedAction, RenameDraft,
    RenameProject, Retry, RunAction, SentenceOf, SetVisibility, TextErrors, WriteComment,
    WriteIssue, is_page,
};
use aula_cloud_rules::drafts::is_draft;
use aula_cloud_rules::git::CommitId;
use aula_cloud_rules::one_line;
use aula_cloud_store::activity::Actor;
use aula_cloud_store::projects::{Address, Project, ProjectId};
use aula_cloud_store::tasks::TaskInput;
use aula_inertia::{Request, failure, page_again, page_here, redirect};
use axum::http::{HeaderMap, StatusCode};

use super::WebApp;
use super::changes::version_at;
use super::drafts::draft_page;
use super::view::{View, drafts_href, home, missing};
use crate::answer::Failure;
use crate::comments::{CommentOn, NotWritten, Write};
use crate::issues::{NewIssue, Sentence, WrittenText};
use crate::limits::no_build;
use crate::projects::refusal_of;
use crate::roles::Allowed;
use crate::runs::{ReadRun, run_href};

/// The answer to a request that no page sends.
fn wrong() -> Reply {
    failure(StatusCode::BAD_REQUEST, Refusal::WrongRequest)
}

/// The errors of the name `name`, and of `address` for the project `of` (`None` for a new one).
async fn project_errors(
    View { server, member, .. }: &View,
    name: &str,
    address: &Result<Address, AddressRefusal>,
    of: Option<&ProjectId>,
) -> Result<NameErrors, Failure> {
    let address = match address {
        Err(refused) => Some(refused.clone()),
        Ok(address) => match server.store.project_at(&member.org.id, address.as_str()).await? {
            None => None,
            Some(owner) if Some(&owner.id) == of => None,
            Some(owner) => {
                let archived = owner.archived.is_some();
                Some(if archived { AddressRefusal::TakenByArchived } else { AddressRefusal::Taken })
            }
        },
    };
    Ok(NameErrors { name: name.is_empty().then_some(NameRefusal::Empty), address })
}

/// The page `back` again, with why the server refused the text.
fn text_refused(back: String, text: Refusal) -> Reply {
    page_again(back, &TextErrors { text })
}

/// The path and the query of the page `back` of the app.
pub fn page_of(app: &WebApp, back: &str) -> Result<String, Reply> {
    let root = &app.server.config.app_url.root;
    let page = root.join(back).ok().filter(|page| page.origin() == root.origin());
    // A path of no page can be `//other.test/`, which a browser reads as another site.
    let page = page.filter(|page| is_page(page.path()));
    let page = page.ok_or_else(wrong)?;
    let query = page.query().map(|query| format!("?{query}")).unwrap_or_default();
    Ok(format!("{}{query}", page.path()))
}

/// `main` has the published versions, and it is no draft.
fn check_draft(branch: &str) -> Result<(), Reply> {
    if is_draft(branch) { Ok(()) } else { Err(wrong()) }
}

/// Makes a project. The home page shows why it cannot.
pub async fn create(
    app: WebApp,
    (view, allowed): (View, Allowed),
    _: Request,
    body: CreateProject,
) -> Result<Reply, Reply> {
    let (name, address) = (one_line(&body.name), Address::parse(&body.address).map_err(refusal_of));
    if let (false, Ok(address)) = (name.is_empty(), &address)
        && app
            .server
            .create_project(&view.member.org.id, address, &name, allowed.in_web_app())
            .await?
    {
        let path = ProjectPath { org: view.org().org, address: address.to_string() };
        return Ok(redirect(PROJECT.href(&path, &())));
    }
    let errors = project_errors(&view, &name, &address, None).await?;
    Ok(page_again(home(&view.member.org.address), &errors))
}

/// Gives a project its name and its main address. The page `back` shows why it cannot.
pub async fn rename(
    app: WebApp,
    (view, allowed): (View, Allowed),
    _: Request,
    body: RenameProject,
) -> Result<Reply, Reply> {
    let project = view.with_settings(&body.address).await?;
    let back = page_of(&app, &body.back)?;
    let (name, address) =
        (one_line(&body.name), Address::parse(&body.new_address).map_err(refusal_of));
    if let (false, Ok(address)) = (name.is_empty(), &address)
        && app.server.rename_project(&project, &name, address, &allowed).await?
    {
        // A page of the project moves to its main address.
        return Ok(redirect(back));
    }
    let of = Some(&project.id);
    let errors = project_errors(&view, &name, &address, of).await?;
    Ok(page_again(back, &errors))
}

/// Hides a project. Its git repository and its builds stay.
pub async fn archive(
    app: WebApp,
    (view, allowed): (View, Allowed),
    _: Request,
    body: ArchiveProject,
) -> Result<Reply, Reply> {
    let project = view.with_settings(&body.address).await?;
    app.server.archive(&project, &allowed).await?;
    Ok(redirect(home(&view.member.org.address)))
}

/// Sets who can watch the published videos of a project. The page `back` shows the new value.
pub async fn set_visibility(
    app: WebApp,
    (view, allowed): (View, Allowed),
    _: Request,
    body: SetVisibility,
) -> Result<Reply, Reply> {
    let project = view.with_settings(&body.address).await?;
    let back = page_of(&app, &body.back)?;
    app.server.set_visibility(&project, body.visibility, &allowed).await?;
    Ok(redirect(back))
}

/// Makes the key of a new copy on GitHub or GitLab. The page `back` shows it, or why there is none.
pub async fn make_copy(
    app: WebApp,
    (view, allowed): (View, Allowed),
    _: Request,
    body: MakeCopy,
) -> Result<Reply, Reply> {
    let project = view.with_settings(&body.address).await?;
    let back = page_of(&app, &body.back)?;
    match app.server.make_copy(&project, body.host, body.repository.trim(), &allowed).await? {
        Ok(()) => Ok(redirect(back)),
        Err(why) => Ok(text_refused(back, why)),
    }
}

/// Asks for a push to a copy. The page `back` shows that it waits.
pub async fn copy_now(
    app: WebApp,
    (view, _): (View, Allowed),
    _: Request,
    body: CopyAction,
) -> Result<Reply, Reply> {
    let project = view.with_settings(&body.address).await?;
    let back = page_of(&app, &body.back)?;
    app.server.copy_now(&project.id, body.host).await?;
    Ok(redirect(back))
}

/// Removes a copy. The repository on the host stays as it is.
pub async fn remove_copy(
    app: WebApp,
    (view, allowed): (View, Allowed),
    _: Request,
    body: CopyAction,
) -> Result<Reply, Reply> {
    let project = view.with_settings(&body.address).await?;
    let back = page_of(&app, &body.back)?;
    app.server.remove_copy(&project, body.host, &allowed).await?;
    Ok(redirect(back))
}

/// Gives a draft its name. The page `back` shows why it cannot.
pub async fn rename_draft(
    app: WebApp,
    (view, allowed): (View, Allowed),
    _: Request,
    body: RenameDraft,
) -> Result<Reply, Reply> {
    let RenameDraft { address, branch, name, back } = &body;
    let project = view.project(address).await?;
    let back = page_of(&app, back)?;
    check_draft(branch)?;
    let name = one_line(name);
    if name.is_empty() {
        return Ok(page_again(back, &NameErrors { name: Some(NameRefusal::Empty), address: None }));
    }
    if !app.server.rename_draft(&project, branch, &name, &allowed).await? {
        return Err(missing(Refusal::NoDraft));
    }
    Ok(redirect(back))
}

/// Publishes a draft at its head: a new version, with the name of the draft.
pub async fn publish(
    app: WebApp,
    (view, allowed): (View, Allowed),
    request: Request,
    body: PublishDraft,
) -> Result<Reply, Reply> {
    let PublishDraft { address, branch, commit, back } = body;
    let project = view.project(&address).await?;
    let back = page_of(&app, &back)?;
    check_draft(&branch)?;
    let commit = CommitId::parse(&commit).ok_or_else(wrong)?;
    match app.server.git.publish(&project.id, &branch, commit, &allowed.person).await? {
        Ok(()) => Ok(redirect(back)),
        Err(why) => {
            let refusal = RefusedAction { action: DraftAction::Publish, why };
            refused(&view, &request, &project, branch, &back, refusal).await
        }
    }
}

/// Writes an issue on a paragraph of a version. The page `back` shows why the text is refused.
pub async fn write_issue(
    app: WebApp,
    view: View,
    _: Request,
    body: WriteIssue,
) -> Result<Reply, Reply> {
    let WriteIssue { address, commit, local_id, chapter, number, text, back } = body;
    let project = view.project(&address).await?;
    let back = page_of(&app, &back)?;
    let text = match WrittenText::parse(&text) {
        Ok(text) => text,
        Err(why) => return Ok(text_refused(back, why)),
    };
    let versions = app.server.store.versions(&project.id).await?;
    let commit =
        CommitId::parse(&commit).filter(|commit| version_at(&versions, "main", commit).is_some());
    let commit = commit.ok_or_else(wrong)?;
    let by = Actor::web(&view.member.person.id);
    let place = SentenceOf { local_id, chapter, number };
    let found = sentence_of(&app, &project, &commit, &place).await?;
    let (video_title, sentence) = found.ok_or_else(|| missing(Refusal::NoSentence))?;
    let issue = NewIssue { commit: &commit, sentence, video_title, text: &text, by };
    match app.server.write_issue(&project, issue).await? {
        Ok(_) => Ok(redirect(back)),
        Err(why) => Ok(text_refused(back, why)),
    }
}

/// The sentence `place` of the build of `commit`, with the title of its video. `None`: the build has no such sentence.
async fn sentence_of(
    app: &WebApp,
    project: &Project,
    commit: &CommitId,
    place: &SentenceOf,
) -> Result<Option<(String, Sentence)>, Failure> {
    let SentenceOf { local_id, chapter, number } = place;
    let site = app.server.site_of(&project.id, commit.as_str()).await?;
    let Some(video) = site.as_ref().and_then(|site| site.video(local_id)) else { return Ok(None) };
    let said = app.server.said(video).await?;
    Ok(Sentence::of(&said, chapter, *number).map(|sentence| (said.video.title, sentence)))
}

/// Closes an issue, with why. The page `back` shows why the text is refused.
pub async fn close_issue(
    app: WebApp,
    (view, allowed): (View, Allowed),
    _: Request,
    body: CloseIssue,
) -> Result<Reply, Reply> {
    let project = view.project(&body.address).await?;
    let back = page_of(&app, &body.back)?;
    let text = match WrittenText::parse(&body.text) {
        Ok(text) => text,
        Err(why) => return Ok(text_refused(back, why)),
    };
    app.server.close_issue(&project, &body.issue, &text, &allowed).await?;
    Ok(redirect(back))
}

/// Writes a comment on a draft: on a sentence of the revision that the person watches, or on the whole draft.
pub async fn write_comment(
    app: WebApp,
    view: View,
    _: Request,
    body: WriteComment,
) -> Result<Reply, Reply> {
    let WriteComment { address, branch, commit, place, text, back } = body;
    let project = view.project(&address).await?;
    let commit = CommitId::parse(&commit);
    let commit = commit.ok_or_else(wrong)?;
    let sentence = match place {
        None => None,
        Some(place) => {
            let found = sentence_of(&app, &project, &commit, &place).await?;
            let (_, sentence) = found.ok_or_else(|| missing(Refusal::NoSentence))?;
            Some(sentence)
        }
    };
    let write = Write::Start(&CommentOn { commit: &commit, sentence });
    write_on_draft(&app, &view, &project, &branch, write, &text, &back).await
}

/// Answers a comment on a draft.
pub async fn answer_comment(
    app: WebApp,
    view: View,
    _: Request,
    body: AnswerComment,
) -> Result<Reply, Reply> {
    let AnswerComment { address, branch, comment, text, back } = body;
    let project = view.project(&address).await?;
    let write = Write::Answer(&comment);
    write_on_draft(&app, &view, &project, &branch, write, &text, &back).await
}

/// Closes a comment on a draft or opens it again, with a text that says why.
pub async fn change_comment(
    app: WebApp,
    (view, _): (View, Allowed),
    _: Request,
    body: ChangeComment,
) -> Result<Reply, Reply> {
    let ChangeComment { address, branch, comment, text, does, back } = body;
    let project = view.project(&address).await?;
    let write = match does {
        CommentChange::Close => Write::Close(&comment),
        CommentChange::Open => Write::Reopen(&comment),
    };
    write_on_draft(&app, &view, &project, &branch, write, &text, &back).await
}

/// Writes a text on a draft. The dialog on the page `back` shows why it cannot.
async fn write_on_draft(
    app: &WebApp,
    view: &View,
    project: &Project,
    branch: &str,
    write: Write<'_>,
    text: &str,
    back: &str,
) -> Result<Reply, Reply> {
    check_draft(branch)?;
    let back = page_of(app, back)?;
    let text = match WrittenText::parse(text) {
        Ok(text) => text,
        Err(why) => return Ok(text_refused(back, why)),
    };
    let by = Actor::web(&view.member.person.id);
    match app.server.write_comment(project, branch, write, &text, by).await? {
        Ok(_) => Ok(redirect(back)),
        Err(NotWritten::Refused(why)) => Ok(text_refused(back, why)),
        Err(NotWritten::WrongCommit(_)) => Err(wrong()),
    }
}

/// The run with the number `number`, when the person can read its project.
async fn run_of(view: &View, number: i64) -> Result<ReadRun, Reply> {
    view.server.run(number, &[view.member.reader()]).await?.map_err(missing)
}

/// Stops a run.
pub async fn stop(
    app: WebApp,
    (view, allowed): (View, Allowed),
    _: Request,
    body: RunAction,
) -> Result<Reply, Reply> {
    let back = page_of(&app, &body.back)?;
    let ReadRun { run, .. } = run_of(&view, body.run).await?;
    app.server.store.stop(&run, allowed.in_web_app()).await.map_err(Failure::from)?;
    Ok(redirect(back))
}

/// Puts a run that waits at the top of the queue.
pub async fn move_to_top(
    app: WebApp,
    (view, allowed): (View, Allowed),
    _: Request,
    body: RunAction,
) -> Result<Reply, Reply> {
    let back = page_of(&app, &body.back)?;
    let ReadRun { run, .. } = run_of(&view, body.run).await?;
    app.server.store.move_to_top(&run, allowed.in_web_app()).await.map_err(Failure::from)?;
    Ok(redirect(back))
}

/// Starts a new run of the build or the download of a run, and shows its page or the page `back`.
pub async fn retry(
    app: WebApp,
    (view, allowed): (View, Allowed),
    _: Request,
    body: Retry,
) -> Result<Reply, Reply> {
    let server = &app.server;
    let back = body.back.map(|back| page_of(&app, &back)).transpose()?;
    let found = run_of(&view, body.run).await?;
    let (project, task, person) = (&found.project, &found.run.task, &allowed.person);
    if let TaskInput::Build(_) = task.kind
        && let Some(why) = no_build(server, &view.settings, person).await?
    {
        return Ok(text_refused(back.unwrap_or_else(|| run_href(project, found.run.id)), why));
    }
    let next = server.store.retry(project, task, allowed.in_web_app()).await;
    match next.map_err(Failure::from)? {
        Ok(next) => Ok(redirect(back.unwrap_or_else(|| run_href(project, next)))),
        // Another person was faster, or the page is old.
        Err(_) => Err(failure(StatusCode::CONFLICT, Refusal::NothingToRetry)),
    }
}

/// Closes a draft at its head. The page of the draft shows why it cannot.
pub async fn close(
    app: WebApp,
    (view, allowed): (View, Allowed),
    request: Request,
    body: CloseDraft,
) -> Result<Reply, Reply> {
    let CloseDraft { address, branch, commit, back } = body;
    let project = view.project(&address).await?;
    let back = page_of(&app, &back)?;
    check_draft(&branch)?;
    let commit = CommitId::parse(&commit).ok_or_else(wrong)?;
    match app.server.git.close(&project.id, &branch, commit, &allowed.person).await? {
        Ok(()) => Ok(redirect(drafts_href(&project))),
        Err(why) => {
            let refusal = RefusedAction { action: DraftAction::Close, why };
            refused(&view, &request, &project, branch, &back, refusal).await
        }
    }
}

/// The page of a draft at its URL `back`, with which action is refused and why.
async fn refused(
    view: &View,
    request: &Request,
    project: &Project,
    branch: String,
    back: &str,
    refusal: RefusedAction,
) -> Result<Reply, Reply> {
    let url = view.server.config.app_url.root.join(back).map_err(Failure::from)?;
    let path =
        BranchPath { org: project.org.to_string(), address: project.address.to_string(), branch };
    let page = draft_page(view, request, &path, Some(refusal)).await?;
    Ok(page_here(&Request { url, ..request.clone() }, &page, HeaderMap::new()))
}
