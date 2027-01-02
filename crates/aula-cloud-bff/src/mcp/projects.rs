//! The tools `list`, `project` and `draft`: a person sees the same facts on the home page, on the page of a project and
//! on the page of a draft.

use std::fmt::Write as _;
use std::time::Duration;

use aula_cloud_contract::{Base, ChangeState, DraftIssue, Issue, VideoChange};
use aula_cloud_rules::drafts::{FirstBuild, NO_PERSON};
use aula_cloud_rules::publish::DraftRefusal;
use aula_cloud_rules::{DoneBy, RunState, Visibility};
use aula_cloud_store::projects::Project;
use aula_cloud_store::records::{
    self, Build, DraftRow, ShownBuild, StoredRevision, StoredVersion, current,
};
use aula_cloud_store::runs::RunId;
use aula_cloud_store::stored::{RunReport, StepTime};
use aula_contract::SiteVideo;
use aula_diagnostic::{duration_text, plural};
use chrono::Utc;

use super::{Answer, BranchInput, ProjectInput, Tools, state_name};
use crate::answer::Failure;
use crate::builds;
use crate::pages::changes::{NO_BASE, base_of, counts_of};
use crate::pages::drafts::DraftNow;
use crate::pages::projects::head_of;
use crate::pages::view::Passed;
use crate::server::Server;
use crate::sign_in::Person;

/// The most errors of a build that the text of an answer has.
const ERRORS_OF_TEXT: usize = 10;

/// The commit that a build is of, for the texts on it.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Of {
    /// The newest version.
    Main,
    /// The newest revision of a draft.
    Draft,
}

impl Tools {
    /// One line for each project of the organizations of the person. For an organization admin, the archived ones too, last.
    pub(super) async fn list(&self, person: &Person) -> Answer {
        let server = &self.server;
        let members = server.memberships(person).await?;
        if members.is_empty() {
            return Ok(Ok(self.no_org()));
        }
        let mut lines = Vec::new();
        for member in members {
            let projects = server.readable_projects(&member.reader()).await?;
            if projects.is_empty() {
                let org = &member.org.address;
                lines.push(format!(
                    "{org} has no project yet. Call remote with {org}/<a new address> to make one."
                ));
            }
            for project in projects {
                let latest = server.latest(&project.id).await?;
                let published = server.published(&project.id).await?;
                let head = head_of(server, &project, published.as_ref()).await?;
                lines.push(format!(
                    "{} · {} · {} · {}",
                    line_of(&project, latest.as_ref()),
                    plural(head.counts.videos, "video", "videos"),
                    plural(head.open_drafts, "open draft", "open drafts"),
                    plural(head.open_issues, "open issue", "open issues"),
                ));
            }
        }
        Ok(Ok(lines.join("\n")))
    }

    /// The build of the newest version of a project, its videos, and one line for each open draft.
    pub(super) async fn project(&self, person: &Person, input: ProjectInput) -> Answer {
        let server = &self.server;
        let project = match self.readable(person, &input.address).await? {
            Ok(project) => project,
            Err(why) => return Ok(Err(format!("{why}. Call list for the addresses"))),
        };
        let latest = server.latest(&project.id).await?;
        let mut text = line_of(&project, latest.as_ref());
        let published = match &latest {
            Some(StoredVersion { commit, .. }) => {
                let builds = server.store.builds_of(&project.id, commit.as_str()).await?;
                write!(text, "\n  main @{commit}{}", self.build_text(&builds, Of::Main).await?)?;
                server.passed(current(&builds)).await?
            }
            None => None,
        };
        let issues = server.open_issue_count(&project.id).await?;
        if issues > 0 {
            let count = plural(issues, "open issue", "open issues");
            write!(text, "\n  {count}: call issues with this address")?;
        }
        if let Some(published) = &published {
            let videos = server.published_videos(&project, &published.id, &published.site.videos);
            let count = plural(videos.len(), "published video", "published videos");
            write!(text, "\n  {count}:")?;
            for video in videos {
                write!(text, "\n    {} \"{}\": {}", video.local_id, video.title, video.link)?;
            }
        }
        let mut drafts = server.store.drafts(&project.id).await?;
        drafts.retain(DraftRow::is_open);
        if drafts.is_empty() {
            text += "\n  no open draft";
            return Ok(Ok(text));
        }
        let count = plural(drafts.len(), "open draft", "open drafts");
        write!(text, "\n  {count}: call draft with this address and the branch")?;
        let versions = server.store.versions(&project.id).await?;
        for DraftRow { name, branch, newest, .. } in &drafts {
            let StoredRevision { number, commit, pushed_by, .. } = newest;
            let by = pushed_by.as_deref().unwrap_or_default();
            let builds = server.store.builds_of(&project.id, commit.as_str()).await?;
            let state = match ShownBuild::of(&builds) {
                ShownBuild::None => "not built",
                ShownBuild::Active(_) => "building",
                ShownBuild::Passed(build) | ShownBuild::Ended(build) => state_name(build.state),
            };
            write!(text, "\n    {name} ({branch}) revision {number}, pushed by {by}: {state}")?;
            if let Some(Passed { site, .. }) = server.passed(current(&builds)).await? {
                let base = base_of(server, &project, &versions, branch, commit).await?;
                let older;
                let line = match (&base, &published) {
                    (Base::None, _) => Some(NO_BASE.to_owned()),
                    (Base::First, _) => Some(site.changes_from(None).counts().to_string()),
                    (Base::Version { commit, .. }, Some(published))
                        if published.build.commit == *commit =>
                    {
                        Some(site.changes_from(Some(&published.site)).counts().to_string())
                    }
                    // The build of the base did not pass: nothing says what changed.
                    (Base::Version { commit, .. }, _) => {
                        older = server.site_of(&project.id, commit).await?;
                        older
                            .as_ref()
                            .map(|older| site.changes_from(Some(older)).counts().to_string())
                    }
                };
                if let Some(line) = line {
                    write!(text, ". {line}")?;
                }
            }
        }
        Ok(Ok(text))
    }

    /// The newest revision of a draft: its build, what it changes, and what stops its publish.
    pub(super) async fn draft(&self, person: &Person, input: BranchInput) -> Answer {
        let server = &self.server;
        let BranchInput { address, branch } = &input;
        let project = match self.readable(person, address).await? {
            Ok(project) => project,
            Err(why) => return Ok(Err(format!("{why}. Call list for the addresses"))),
        };
        let Some(draft) = records::draft(&server.store.database, &project.id, branch).await? else {
            return Ok(Err(format!(
                "{address} has no draft {branch}. Call project with {address} for its open drafts"
            )));
        };
        let now = server.draft_now(&project, &draft).await?;
        let (StoredRevision { number, commit, pushed_by, .. }, builds) = now.newest()?;
        let by = pushed_by.as_deref().unwrap_or_default();
        let mut text = format!(
            "{}{} ({branch}) in {}: revision {number} @{commit}, pushed by {by}",
            if project.archived.is_some() { ARCHIVED } else { "" },
            draft.name,
            project.path(),
        );
        match (&draft.version, &draft.closed) {
            (Some((version, _)), _) => write!(text, "\n  published as version {version}")?,
            (None, Some(DoneBy { person, time })) => {
                write!(text, "\n  closed by {person} at {time}: a push opens it again")?;
            }
            (None, None) => {}
        }
        text += &self.build_text(builds, Of::Draft).await?;
        match now.first_build {
            None => {}
            Some(FirstBuild::NeedsPerson) => write!(text, ". {NO_PERSON}")?,
            Some(FirstBuild::Starts) => {
                text += ": the app starts its build by itself. Call draft again after 15 seconds";
            }
        }
        text += &changes_text(server, &project, &draft, &now).unwrap_or_default();
        text += &issues_text(server, &project, &draft, &now).await?;
        // The state of the draft and that of its build are above.
        let why = match now.not_publishable {
            Some(DraftRefusal::Missing { version }) => Some(format!(
                "version {version} is not in this draft: merge main into it, and push"
            )),
            Some(DraftRefusal::OpenComments { count }) => Some(format!(
                "the draft has {}: call comments with this address and branch",
                plural(count, "open comment", "open comments")
            )),
            _ => None,
        };
        if let Some(why) = why {
            write!(text, "\n  cannot be published: {why}")?;
        }
        write!(text, "\n  draft page: {}", server.draft_link(&project, branch))?;
        Ok(Ok(text))
    }

    /// The state of the build of a commit with the runs `builds`, its errors, and the number of its warnings.
    async fn build_text(&self, builds: &[Build], of: Of) -> Result<String, Failure> {
        let tool = match of {
            Of::Main => "project",
            Of::Draft => "draft",
        };
        let again = format!("Call {tool} again after 15 seconds");
        let build = match ShownBuild::of(builds) {
            ShownBuild::Passed(build) | ShownBuild::Active(build) | ShownBuild::Ended(build) => {
                build
            }
            ShownBuild::None => return Ok("\n  not built".to_owned()),
        };
        let run = build.run;
        let numbers = format!("(build {}, run {run})", build.task);
        if build.state.is_active() {
            return Ok(format!("\n  {} {numbers}. {again}", building(build)));
        }
        let report = self.server.report(build.report.as_deref()).await?;
        let steps = report.as_ref().map(|report| steps_text(&report.steps)).unwrap_or_default();
        let mut text = if build.state == RunState::Passed {
            format!("\n  passed {numbers}{steps}")
        } else {
            let at = build.step.as_ref().map(|step| format!(" at {step}")).unwrap_or_default();
            let errors = errors_text(run, report.as_ref()).replace('\n', "\n    ");
            let next = match (build.state, &build.stopped_by) {
                (RunState::Stopped, Some(person)) => format!(
                    "\n  stopped by {person}: do not call retry with run {run} unless the person asks"
                ),
                (RunState::Stopped, None) => {
                    format!("\n  to build it again, call retry with run {run}")
                }
                _ => String::new(),
            };
            format!("\n  {} {numbers}{at}{steps}\n    {errors}{next}", state_name(build.state))
        };
        text += &warnings_text(build, of);
        Ok(text)
    }
}

/// The mark of an archived project.
const ARCHIVED: &str = "ARCHIVED: ";

/// A project in one line, with its newest version `latest`.
fn line_of(project: &Project, latest: Option<&StoredVersion>) -> String {
    let of = format!("{} ({})", project.name, project.path());
    let latest = latest.map_or_else(
        || "no version yet".to_owned(),
        |StoredVersion { number, title, published_by, .. }| {
            format!("version {number}, \"{title}\", published by {published_by}")
        },
    );
    if let Some(DoneBy { person, time }) = &project.archived {
        // Nobody watches it with no sign-in, whatever its visibility was.
        return format!("{ARCHIVED}{of}, archived by {person} at {time}: {latest}");
    }
    let public = match project.visibility {
        Visibility::Private => "",
        Visibility::PublicUnlisted => ", unlisted",
        Visibility::PublicListed => ", public",
    };
    format!("{of}: {latest}{public}")
}

/// What a draft changes: its line, then each video that is not the same with its link. With no version to compare with, each
/// video has its link and no kind. `None` when the build of the draft did not pass.
fn changes_text(
    server: &Server,
    project: &Project,
    draft: &DraftRow,
    now: &DraftNow,
) -> Option<String> {
    let site = now.site()?;
    let link =
        |video: &str| server.revision_link(project, &draft.branch, draft.newest.number, video);
    let with_no_kind = |line: &str| {
        let videos = site
            .videos
            .iter()
            .map(|SiteVideo { id, title, .. }| format!("\n    {id} \"{title}\": {}", link(id)));
        format!("\n  {line}{}", videos.collect::<String>())
    };
    let Some(changes) = &now.changes else {
        return Some(with_no_kind("The build of the version to compare with did not pass."));
    };
    let mut text = match &now.base {
        Base::None => return Some(with_no_kind(NO_BASE)),
        Base::First => format!("\n  the first version: {}", counts_of(changes)),
        Base::Version { number, .. } => {
            format!("\n  changes from version {number}: {}", counts_of(changes))
        }
    };
    for VideoChange { local_id, title, state, link: page, .. } in &changes.videos {
        let state = match state {
            ChangeState::Added => "added",
            ChangeState::Removed => "removed",
            ChangeState::Changed => "changed",
            ChangeState::Same => continue,
        };
        let page = page.clone().unwrap_or_else(|| link(local_id));
        text += &format!("\n    {state} {local_id} \"{title}\": {page}");
    }
    Some(text)
}

/// The issues that a draft fixes, and a warning for each open one whose sentence it removes.
pub(super) async fn issues_text(
    server: &Server,
    project: &Project,
    draft: &DraftRow,
    now: &DraftNow,
) -> Result<String, Failure> {
    let line = |Issue { id, person, text, .. }: &Issue| format!("{id} {person}: {text:?}");
    let mut text = String::new();
    for DraftIssue { issue, .. } in &now.issues {
        write!(text, "\n  fixes {}", line(issue))?;
    }
    // After the publish, `main` has the sentences of the draft.
    let sites = now.before.published().zip(now.site()).filter(|_| draft.version.is_none());
    if let Some((published, site)) = sites {
        for issue in server.removed_issues(project, &draft.branch, published, site).await? {
            write!(
                text,
                "\n  warning: this draft removes a sentence that has an open issue\n    {}\n    the sentence was: {:?}",
                line(&issue),
                issue.paragraph,
            )?;
        }
    }
    Ok(text)
}

/// What a build that is not ended does, and the seconds since its push.
fn building(build: &Build) -> String {
    let doing = match build.state {
        RunState::Queued => "in the queue",
        _ => build.step.as_deref().unwrap_or("starting"),
    };
    let since = Utc::now().signed_duration_since(build.created_at).as_seconds_f64();
    format!("building: {doing}, {}", duration_text(since, 0))
}

/// The first errors of a run, and the number of the others.
pub(super) fn errors_text(run: RunId, report: Option<&RunReport>) -> String {
    let errors = builds::errors(report);
    let shown = errors.iter().take(ERRORS_OF_TEXT).map(ToString::to_string);
    let shown = shown.collect::<Vec<_>>().join("\n");
    match errors.len().saturating_sub(ERRORS_OF_TEXT) {
        0 => shown,
        more => format!(
            "{shown}\n{}: call errors with run {run}",
            plural(more, "more error", "more errors")
        ),
    }
}

/// The number of the warnings of a build, and what to do with them.
fn warnings_text(build: &Build, of: Of) -> String {
    let count = usize::try_from(build.warnings).unwrap_or_default();
    if count == 0 {
        return String::new();
    }
    let them = if count == 1 { "it if it is right" } else { "those that are right" };
    let then = match (build.state, of) {
        (RunState::Passed, Of::Draft) => format!("correct {them}, and push again"),
        (_, Of::Main) => format!("correct {them} in a draft"),
        (_, Of::Draft) => format!("correct {them} in the same push as the errors"),
    };
    let count = plural(count, "warning", "warnings");
    format!("\n  {count}: call warnings with run {}, {then}", build.run)
}

/// The steps of a build: `: npm ci 31 s · aula check 6 s (total 37 s)`.
fn steps_text(steps: &[StepTime]) -> String {
    if steps.is_empty() {
        return String::new();
    }
    let seconds = |ms| duration_text(Duration::from_millis(ms).as_secs_f64(), 0);
    let each: Vec<_> =
        steps.iter().map(|one| format!("{} {}", one.step, seconds(one.ms))).collect();
    let total = seconds(steps.iter().map(|one| one.ms).sum());
    format!(": {} (total {total})", each.join(" · "))
}
