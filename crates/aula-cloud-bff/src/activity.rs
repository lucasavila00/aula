//! The page of the activity: the actions of persons and agents. `aula_cloud_store::activity` writes them.

use aula_cloud_contract::{ActivityRow, ActivityView, DownloadOutcome, PageAfter};
use aula_cloud_rules::{Action, Draft, OnCopy, Right};
use aula_cloud_store::activity::platform;
use aula_cloud_store::iso;
use aula_cloud_store::projects::Project;
use aula_cloud_store::runs::RunId;
use aula_cloud_store::tasks::TaskId;
use aula_diagnostic::file_size;
use sqlx::Result;
use sqlx::types::Json;

use crate::answer::Failure;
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
        | Action::ProjectVisibilityChanged { project, .. }
        | Action::CopyMade(OnCopy { project, .. })
        | Action::CopyRemoved(OnCopy { project, .. }) => (project, Target::Project),
        Action::TaskRetried(on)
        | Action::DownloadRequested(on)
        | Action::FileDownloaded { on, .. } => (&on.project, Target::Task(TaskId::of(on.task))),
        Action::RunStopped(on) | Action::RunMovedToTop(on) => {
            (&on.of.project, Target::Run(RunId::of(on.run)))
        }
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
        | Action::MemberAdded { .. }
        | Action::MemberRemoved { .. }
        | Action::MemberLeft
        | Action::NarrationUrlMade(_)
        | Action::NarrationUrlExpired(_) => return None,
    })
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
                     OR action ->> 'kind' = 'taskRetried' AND action #>> '{makes,kind}' = 'build'))
                   AND ($4::TEXT IS NULL OR person = $4)
                   AND has_words($5, (SELECT email FROM people WHERE people.id = person),
                     action ->> 'name', action ->> 'projectName', action ->> 'draftName', action ->> 'videoTitle',
                     action ->> 'was', action ->> 'became', action ->> 'email', action ->> 'closedText',
                     action ->> 'host', action ->> 'repository',
                     -- The names of a run in the languages of the web app.
                     'run execução ejecución ' || (action ->> 'run'),
                     action #>> '{makes,title}', action #>> '{makes,version}', action #>> '{makes,options,voice}',
                     (action #>> '{makes,options,height}') || 'p', (action #>> '{makes,options,fps}') || ' fps',
                     CASE WHEN $3 THEN concat_ws(' ', action ->> 'task', action #>> '{makes,kind}', action #>> '{makes,commit}') END)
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
                outcome: self.outcome_of(&action, code_mode).await?,
                file_size: match action {
                    Action::FileDownloaded { size, .. } => Some(file_size(size.try_into()?)),
                    _ => None,
                },
                action,
                href,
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

    /// How the newest run of a request for a download ended, when it ended.
    async fn outcome_of(
        &self,
        action: &Action,
        code_mode: bool,
    ) -> Result<Option<DownloadOutcome>, Failure> {
        let Action::DownloadRequested(on) = action else { return Ok(None) };
        let Some(download) = self.download(TaskId::of(on.task)).await? else { return Ok(None) };
        let took = download.started_at.zip(download.ended_at);
        Ok(match (download.why, download.made, took) {
            (Some(why), ..) => Some(DownloadOutcome::NotMade { why: code_mode.then_some(why) }),
            (None, Some((size, _)), Some((start, end))) => {
                let milliseconds = (end - start).num_milliseconds();
                Some(DownloadOutcome::Made { milliseconds, size: file_size(size.try_into()?) })
            }
            _ => None,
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
