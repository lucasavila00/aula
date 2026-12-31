//! The page of the activity: the actions of persons and agents. `aula_cloud_store::activity` writes them.

use aula_cloud_contract::{ActivityLink, ActivityRow, ActivityText, ActivityView, PageAfter};
use aula_cloud_store::activity::{Action, Draft, OnNarrationUrl, OnRun, OnTask, OnVideo, platform};
use aula_cloud_store::iso;
use aula_cloud_store::projects::Project;
use aula_cloud_store::runs::RunId;
use aula_cloud_store::tasks::TaskId;
use aula_cloud_values::{Right, Visibility};
use sqlx::Result;
use sqlx::types::Json;

use crate::answer::Failure;
use crate::downloads::size_text;
use crate::pages::drafts::draft_href;
use crate::pages::runs::task_href;
use crate::pages::view::project_href;
use crate::paging::{Asked, asked, page_after};
use crate::roles::Member;
use crate::runs::run_href;
use crate::server::Server;

/// The most rows that the page shows at a time.
const ROWS_OF_PAGE: usize = 10;

/// What an action names, in its project.
enum Target<'a> {
    Project,
    /// The branch of a draft.
    Draft(&'a str),
    /// The id of an issue: its published video.
    Issue(&'a str),
    /// A build or a download.
    Task(TaskId),
    /// A run.
    Run(RunId),
}

/// The id of the project of the action, and what the action names there. `None`: the action is of no project.
fn target(action: &Action) -> Option<(&str, Target<'_>)> {
    Some(match action {
        Action::ProjectCreated { project, .. }
        | Action::ProjectRenamed { project, .. }
        | Action::ProjectAddressChanged { project, .. }
        | Action::ProjectArchived { project, .. }
        | Action::ProjectVisibilityChanged { project, .. } => (project, Target::Project),
        Action::TaskRetried(on)
        | Action::DownloadRequested(on)
        | Action::FileDownloaded { on, .. } => (&on.project, Target::Task(on.task)),
        Action::RunStopped(on) | Action::RunMovedToTop(on) => (&on.of.project, Target::Run(on.run)),
        Action::DraftRenamed { project, branch, .. }
        | Action::DraftCreated(Draft { project, branch, .. })
        | Action::DraftPushed(Draft { project, branch, .. })
        | Action::DraftPublished(Draft { project, branch, .. })
        | Action::DraftClosed(Draft { project, branch, .. }) => (project, Target::Draft(branch)),
        Action::CommentStarted(on)
        | Action::CommentClosed(on)
        | Action::CommentReopened(on)
        | Action::CommentArchived(on) => (&on.draft.project, Target::Draft(&on.draft.branch)),
        Action::IssueCreated(on) | Action::IssueArchived(on) | Action::IssueClosed { on, .. } => {
            (&on.project, Target::Issue(&on.issue))
        }
        Action::OrgRenamed { .. }
        | Action::OrgAddressChanged { .. }
        | Action::PersonInvited { .. }
        | Action::InvitationCancelled { .. }
        | Action::MemberRemoved { .. }
        | Action::MemberLeft
        | Action::NarrationUrlMade(_)
        | Action::NarrationUrlExpired(_) => return None,
    })
}

/// What the page shows after the person: a sentence with the name of the thing that the action is about.
struct Sentence {
    before: String,
    /// Empty: the action is about nothing that has a page (`target`).
    name: String,
    after: String,
}

impl Sentence {
    fn new(before: impl Into<String>, name: impl Into<String>, after: impl Into<String>) -> Self {
        Self { before: before.into(), name: name.into(), after: after.into() }
    }

    fn with_no_name(text: impl Into<String>) -> Self {
        Self::new(text, "", "")
    }

    /// `did` is what the person did to `draft`.
    fn of_draft(did: &str, draft: &Draft) -> Self {
        let Draft { draft_name, project_name, .. } = draft;
        Self::new(format!("{did} the draft "), draft_name, format!(" in {project_name}"))
    }

    fn of_issue(did: &str, on: &OnVideo) -> Self {
        let OnVideo { video_title, project_name, .. } = on;
        let before = format!("{did} an issue on the video ");
        Self::new(before, video_title, format!(" in {project_name}"))
    }

    /// `did` a build or a download. With code mode off it is a file: `the MP4 of Bonds, v12, George, 1080p, 60 fps`.
    fn of_task(did: &str, OnTask { project_name, title, .. }: &OnTask, code_mode: bool) -> Self {
        let after = format!(" in {project_name}");
        if code_mode {
            return Self::new(format!("{did} "), title, after);
        }
        let (_, file) = title.split_once('(').unwrap_or(("", title));
        Self::new(format!("{did} the "), file.strip_suffix(')').unwrap_or(file), after)
    }

    fn of_run(did: &str, OnRun { run, of }: &OnRun) -> Self {
        let OnTask { project_name, title, .. } = of;
        let after = format!(" of {title} in {project_name}");
        Self::new(format!("{did} "), format!("run {run}"), after)
    }

    /// The same sentence with `more` at its end.
    fn and(mut self, more: &str) -> Self {
        self.after.push_str(more);
        self
    }

    /// The sentence for the page. `href` is the page of the thing.
    fn shown(self, href: Option<String>) -> ActivityText {
        let Self { before, name, after } = self;
        match href {
            Some(href) => ActivityText { before, link: Some(ActivityLink { name, href }), after },
            None => {
                let before = format!("{before}{name}{after}");
                ActivityText { before, link: None, after: String::new() }
            }
        }
    }
}

/// The sentence of an action. `code_mode` adds the number of a download.
fn text(action: &Action, code_mode: bool) -> Sentence {
    match action {
        Action::ProjectCreated { name, .. } => Sentence::new("created the project ", name, ""),
        Action::ProjectRenamed { was, became, .. } => {
            Sentence::new(format!("renamed the project {was} to "), became, "")
        }
        Action::ProjectAddressChanged { name, was, became, .. } => {
            let after = format!(" from {was} to {became}");
            Sentence::new("changed the address of the project ", name, after)
        }
        Action::ProjectArchived { name, .. } => Sentence::new("archived the project ", name, ""),
        Action::ProjectVisibilityChanged { name, visibility, .. } => {
            let became = match visibility {
                Visibility::Private => " private",
                Visibility::PublicUnlisted => " unlisted",
                Visibility::PublicListed => " public",
            };
            Sentence::new("made the project ", name, became)
        }
        Action::DraftCreated(draft) => Sentence::of_draft("created", draft),
        Action::DraftPushed(draft) => Sentence::of_draft("changed", draft),
        Action::DraftRenamed { project_name, was, became, .. } => {
            let before = format!("renamed the draft {was} to ");
            Sentence::new(before, became, format!(" in {project_name}"))
        }
        Action::DraftPublished(draft) => Sentence::of_draft("published", draft),
        Action::DraftClosed(draft) => Sentence::of_draft("closed", draft),
        Action::TaskRetried(on) => Sentence::of_task("retried", on, code_mode),
        Action::RunStopped(on) => Sentence::of_run("stopped", on),
        Action::RunMovedToTop(on) => Sentence::of_run("moved", on).and(" to the top of the queue"),
        Action::CommentStarted(on) => Sentence::of_draft("commented on", &on.draft),
        Action::CommentClosed(on) => Sentence::of_draft("closed a comment on", &on.draft),
        Action::CommentReopened(on) => Sentence::of_draft("opened a comment again on", &on.draft),
        Action::CommentArchived(on) => Sentence::of_draft("archived a comment on", &on.draft),
        Action::DownloadRequested(on) => Sentence::of_task("asked for", on, code_mode),
        Action::FileDownloaded { on, size } => {
            let did = if code_mode { "downloaded the file of" } else { "downloaded" };
            Sentence::of_task(did, on, code_mode).and(&format!(": {}", size_text(*size)))
        }
        Action::OrgRenamed { was, became } => {
            Sentence::with_no_name(format!("renamed the organization {was} to {became}"))
        }
        Action::OrgAddressChanged { name, was, became } => Sentence::with_no_name(format!(
            "changed the address of the organization {name} from {was} to {became}"
        )),
        Action::PersonInvited { email, role } => {
            Sentence::with_no_name(format!("invited {email} as {}", role.name()))
        }
        Action::InvitationCancelled { email } => {
            Sentence::with_no_name(format!("cancelled the invitation of {email}"))
        }
        Action::MemberRemoved { email } => {
            Sentence::with_no_name(format!("removed {email} from the organization"))
        }
        Action::MemberLeft => Sentence::with_no_name("left the organization"),
        Action::NarrationUrlMade(OnNarrationUrl { name, .. }) => {
            Sentence::with_no_name(format!("made the narration URL {name}"))
        }
        Action::NarrationUrlExpired(OnNarrationUrl { name, .. }) => {
            Sentence::with_no_name(format!("expired the narration URL {name}"))
        }
        Action::IssueCreated(on) => Sentence::of_issue("wrote", on),
        Action::IssueArchived(on) => Sentence::of_issue("archived", on),
        Action::IssueClosed { on, closed_text } => {
            Sentence::of_issue("closed", on).and(&format!(": \"{closed_text}\""))
        }
    }
}

/// A time for a person: `45 s`, or `2 min 5 s`.
pub fn duration_text(seconds: i64) -> String {
    match (seconds / 60, seconds % 60) {
        (0, seconds) => format!("{seconds} s"),
        (minutes, seconds) => format!("{minutes} min {seconds} s"),
    }
}

/// The actions that a list shows: those that `member` can see and that have the words of the search.
struct Listed<'a> {
    member: &'a Member,
    /// `None`: those of all the people.
    person: Option<&'a str>,
    words: &'a [String],
}

/// A query of the actions of a list, each with the action before it: how it gets its rows, which ids it reads, and its end.
/// The words are in the texts of an action that a row shows.
macro_rules! actions {
    ($query:ident, $ids:literal, $end:literal, $of:expr $(, $value:expr)* $(,)?) => {{
        let Listed { member, person, words } = $of;
        sqlx::$query!(
            r#"WITH actions AS (
                 SELECT id, ((at AT TIME ZONE 'UTC')::DATE, platform, person, action) AS same
                 FROM activity WHERE org = $1 AND ($2 OR action ->> 'kind' NOT IN ('narrationUrlMade', 'narrationUrlExpired'))
                   AND ($3 OR NOT (action ->> 'kind' IN ('runStopped', 'runMovedToTop')
                     OR action ->> 'kind' = 'taskRetried' AND action ->> 'title' LIKE 'build %'))
                   AND ($4::TEXT IS NULL OR person = $4)
                   AND has_words($5, (SELECT email FROM people WHERE people.id = person),
                     action ->> 'name', action ->> 'projectName', action ->> 'draftName', action ->> 'videoTitle',
                     action ->> 'was', action ->> 'became', action ->> 'email', action ->> 'closedText', 'run ' || (action ->> 'run'),
                     CASE WHEN $3 THEN action ->> 'title'
                       ELSE substr(action ->> 'title', strpos(action ->> 'title', '(') + 1) END)
                   AND "#
                + $ids
                + "), pairs AS (SELECT *, LAG(same) OVER (ORDER BY id) AS before FROM actions)"
                + $end,
            member.org.id.key(),
            // Whether the person sees the actions on narration URLs.
            member.role.has(Right::ReadAllNarration),
            member.person.code_mode,
            *person,
            *words,
            $($value),*
        )
    }};
}

impl Server {
    /// The page at `cursor` of the actions in the organization of `member` that the person can see, newest first, or why there is none. The same
    /// action many times in a row, such as the pushes of an agent to its draft, is one row for each day. A row has
    /// a link only to a project that the person can read. With code mode off, there is no action on a run or a build.
    /// `Mine` leaves out the actions of the other people before it makes the rows, so an action of another person
    /// does not divide a row. The search does the same with the actions that do not have `words`.
    pub async fn activity(
        &self,
        view: ActivityView,
        words: &[String],
        cursor: Option<&str>,
        member: &Member,
    ) -> Result<Result<PageAfter<ActivityRow>, String>, Failure> {
        let code_mode = member.person.code_mode;
        let person = match view {
            ActivityView::Mine => Some(member.person.id.key()),
            ActivityView::All => None,
        };
        let listed = Listed { member, person, words };
        let after = match asked::<i64>(cursor) {
            Ok(Asked::First) => None,
            Ok(Asked::After(row)) => Some(row),
            // The row that is right before that page. `None`: it is the first page.
            Ok(Asked::Before(row)) => {
                actions!(
                    query_scalar,
                    "id >= $6",
                    " SELECT id FROM pairs WHERE id > $6 AND same IS DISTINCT FROM before ORDER BY id LIMIT 1 OFFSET $7",
                    &listed,
                    row,
                    i64::try_from(ROWS_OF_PAGE)?,
                )
                .fetch_optional(&self.store.database)
                .await?
            }
            Err(why) => return Ok(Err(why)),
        };
        // `run` is the number of the row of an action, and `first` its first action: a new action never changes it, so it
        // is the key of the row. The other columns are of its last action.
        let rows = actions!(
            query,
            "($6::BIGINT IS NULL OR id < $6)",
            r#", runs AS (
                 SELECT id, COUNT(*) FILTER (WHERE same IS DISTINCT FROM before) OVER (ORDER BY id) AS run FROM pairs
               ), rows AS (
                 SELECT MIN(id) AS first, MAX(id) AS id, COUNT(*) AS times FROM runs GROUP BY run
               )
               SELECT first AS "first!", at, email, platform, action AS "action: Json<Action>", times AS "times!"
               FROM rows JOIN activity USING (id) JOIN people ON people.id = person
               ORDER BY activity.id DESC LIMIT $7"#,
            &listed,
            after,
            i64::try_from(ROWS_OF_PAGE + 1)?,
        )
        .fetch_all(&self.store.database)
        .await?;
        let page = page_after(rows, ROWS_OF_PAGE, after.as_ref(), |row| row.first);
        let projects = self.readable_projects(&member.reader()).await?;
        let mut items = Vec::new();
        for row in page.items {
            let Json(action) = row.action;
            let href = self.href_of(&action, &projects).await?;
            items.push(ActivityRow {
                person: row.email,
                platform: platform(&row.platform),
                text: self.text_of(&action, code_mode).await?.shown(href),
                times: usize::try_from(row.times)?,
                time: iso(row.at),
            });
        }
        Ok(Ok(PageAfter {
            items,
            previous_cursor: page.previous_cursor,
            next_cursor: page.next_cursor,
        }))
    }

    /// The sentence of an action. That of a request for a download says how its newest run ended, when it ended.
    async fn text_of(&self, action: &Action, code_mode: bool) -> Result<Sentence, Failure> {
        let text = text(action, code_mode);
        let Action::DownloadRequested(on) = action else { return Ok(text) };
        let Some(download) = self.download(on.task).await? else { return Ok(text) };
        let took = download.started_at.zip(download.ended_at);
        let took = took.map(|(start, end)| duration_text((end - start).num_seconds()));
        Ok(match (download.why, download.made, took) {
            (Some(why), _, _) if code_mode => text.and(&format!(": {why}")),
            (Some(_), _, _) => text.and(": it was not made"),
            (None, Some((size, _)), Some(took)) => {
                text.and(&format!(": made in {took}, {}", size_text(size)))
            }
            _ => text,
        })
    }

    /// The link of what an action names, if it is still there. `projects` are those that the person can read.
    async fn href_of(
        &self,
        action: &Action,
        projects: &[Project],
    ) -> Result<Option<String>, Failure> {
        let Some((id, target)) = target(action) else { return Ok(None) };
        let Some(project) = projects.iter().find(|project| project.id.key() == id) else {
            return Ok(None);
        };
        let task = match target {
            Target::Project => return Ok(Some(project_href(project))),
            Target::Draft(branch) => return Ok(Some(draft_href(project, branch))),
            Target::Issue(issue) => {
                let link_id = self.link_of_issue(issue).await?;
                let link_id = link_id.ok_or("the issue of an action has no row")?;
                // A later version can remove the video.
                let published = self.video_of_link(&project.id, &link_id).await?;
                return Ok(published.map(|_| self.watch_link(project, &link_id)));
            }
            Target::Task(id) => id,
            Target::Run(id) => return Ok(Some(run_href(project, id))),
        };
        let runs = self.runs_of(&[task]).await?;
        let run = runs.first().ok_or("the build or the download of an action has no run")?;
        Ok(Some(task_href(project, run)))
    }
}

#[cfg(test)]
mod tests;
