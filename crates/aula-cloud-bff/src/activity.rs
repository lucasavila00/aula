//! The page of the activity: the actions of persons and agents. `aula_cloud_store::activity` writes them.

use aula_cloud_contract::{ActivityRow, PageAfter, Right, Visibility};
use aula_cloud_store::activity::{Action, Draft, OnExport, OnNarrationUrl, OnVideo, platform};
use aula_cloud_store::iso;
use aula_cloud_store::projects::Project;
use sqlx::Result;
use sqlx::types::Json;

use crate::answer::Failure;
use crate::exports::size_text;
use crate::levels::Member;
use crate::pages::downloads::download_href;
use crate::pages::drafts::draft_href;
use crate::pages::view::project_href;
use crate::paging::{Asked, asked, page_after};
use crate::server::Server;

/// The most rows that the page shows at a time.
const ROWS_OF_PAGE: usize = 10;

/// What an action names, in its project.
enum Target<'a> {
    Project,
    /// The branch of a draft.
    Draft(&'a str),
    /// The id of a published video.
    Video(&'a str),
    /// The id of an MP4 file.
    Export(&'a str),
}

/// The id of the project of the action, and what the action names there. `None`: the action is of no project.
fn target(action: &Action) -> Option<(&str, Target<'_>)> {
    Some(match action {
        Action::ProjectCreated { project, .. }
        | Action::ProjectRenamed { project, .. }
        | Action::ProjectAddressChanged { project, .. }
        | Action::ProjectArchived { project, .. }
        | Action::ProjectVisibilityChanged { project, .. } => (project, Target::Project),
        Action::BuildRetried(Draft { project, branch, .. })
        | Action::BuildStopped(Draft { project, branch, .. })
        | Action::BuildMovedToTop(Draft { project, branch, .. })
            if branch == "main" =>
        {
            (project, Target::Project)
        }
        Action::ExportRequested(OnExport { project, export, .. })
        | Action::ExportDownloaded { on: OnExport { project, export, .. }, .. } => {
            (project, Target::Export(export))
        }
        Action::DraftRenamed { project, branch, .. }
        | Action::DraftCreated(Draft { project, branch, .. })
        | Action::DraftPushed(Draft { project, branch, .. })
        | Action::DraftPublished(Draft { project, branch, .. })
        | Action::DraftClosed(Draft { project, branch, .. })
        | Action::BuildRetried(Draft { project, branch, .. })
        | Action::BuildStopped(Draft { project, branch, .. })
        | Action::BuildMovedToTop(Draft { project, branch, .. }) => {
            (project, Target::Draft(branch))
        }
        Action::ThreadStarted(on)
        | Action::ThreadClosed(on)
        | Action::ThreadReopened(on)
        | Action::ThreadArchived(on) => (&on.draft.project, Target::Draft(&on.draft.branch)),
        Action::IssueCreated(on) | Action::IssueArchived(on) | Action::IssueClosed { on, .. } => {
            (&on.project, Target::Video(&on.video))
        }
        Action::NarrationUrlMade(_) | Action::NarrationUrlExpired(_) => return None,
    })
}

/// What the page shows after the person.
fn text(action: &Action) -> String {
    match action {
        Action::ProjectCreated { name, .. } => format!("created the project {name}"),
        Action::ProjectRenamed { was, became, .. } => {
            format!("renamed the project {was} to {became}")
        }
        Action::ProjectAddressChanged { name, was, became, .. } => {
            format!("changed the address of the project {name} from {was} to {became}")
        }
        Action::ProjectArchived { name, .. } => format!("archived the project {name}"),
        Action::ProjectVisibilityChanged { name, visibility, .. } => {
            let became = match visibility {
                Visibility::Private => "private",
                Visibility::PublicUnlisted => "public, unlisted",
                Visibility::PublicListed => "public, listed",
            };
            format!("made the project {name} {became}")
        }
        Action::DraftCreated(draft) => format!("created {}", text_of(draft)),
        Action::DraftPushed(draft) => format!("pushed to {}", text_of(draft)),
        Action::DraftRenamed { project_name, was, became, .. } => {
            format!("renamed the draft {was} to {became} in {project_name}")
        }
        Action::DraftPublished(draft) => format!("published {}", text_of(draft)),
        Action::DraftClosed(draft) => format!("closed {}", text_of(draft)),
        Action::BuildRetried(Draft { branch, project_name, .. }) if branch == "main" => {
            format!("retried a build of {project_name}")
        }
        Action::BuildRetried(draft) => format!("retried a build of {}", text_of(draft)),
        Action::BuildStopped(Draft { branch, project_name, .. }) if branch == "main" => {
            format!("stopped a build of {project_name}")
        }
        Action::BuildStopped(draft) => format!("stopped a build of {}", text_of(draft)),
        Action::BuildMovedToTop(Draft { branch, project_name, .. }) if branch == "main" => {
            format!("moved a build of {project_name} to the top of the queue")
        }
        Action::BuildMovedToTop(draft) => {
            format!("moved a build of {} to the top of the queue", text_of(draft))
        }
        Action::ThreadStarted(on) => format!("commented on {}", text_of(&on.draft)),
        Action::ThreadClosed(on) => format!("closed a comment on {}", text_of(&on.draft)),
        Action::ThreadReopened(on) => format!("opened a comment again on {}", text_of(&on.draft)),
        Action::ThreadArchived(on) => format!("archived a comment on {}", text_of(&on.draft)),
        Action::ExportRequested(on) => format!("asked for {}", file_text(on)),
        Action::ExportDownloaded { on, size } => {
            format!("downloaded {}: {}", file_text(on), size_text(*size))
        }
        Action::NarrationUrlMade(OnNarrationUrl { name, .. }) => {
            format!("made the narration URL {name}")
        }
        Action::NarrationUrlExpired(OnNarrationUrl { name, .. }) => {
            format!("expired the narration URL {name}")
        }
        Action::IssueCreated(OnVideo { video_title, project_name, .. }) => {
            format!("wrote an issue on the video {video_title} in {project_name}")
        }
        Action::IssueArchived(OnVideo { video_title, project_name, .. }) => {
            format!("archived an issue on the video {video_title} in {project_name}")
        }
        Action::IssueClosed { on: OnVideo { video_title, project_name, .. }, closed_text } => {
            format!(
                "closed an issue on the video {video_title} in {project_name}: \"{closed_text}\""
            )
        }
    }
}

/// A draft in the text of an action.
fn text_of(draft: &Draft) -> String {
    format!("the draft {} in {}", draft.draft_name, draft.project_name)
}

/// An MP4 file in the text of an action.
fn file_text(OnExport { video_title, project_name, version, options, .. }: &OnExport) -> String {
    format!("the MP4 file of the video {video_title} in {project_name} ({version}, {options})")
}

/// A time for a person: `45 s`, or `2 min 5 s`.
fn duration_text(seconds: i64) -> String {
    match (seconds / 60, seconds % 60) {
        (0, seconds) => format!("{seconds} s"),
        (minutes, seconds) => format!("{minutes} min {seconds} s"),
    }
}

impl Server {
    /// The page at `cursor` of the actions in the space of `member` that the person can see, newest first, or why there is none. The same
    /// action many times in a row, such as the pushes of an agent to its draft, is one row for each day. A row has
    /// a link only to a project that the person can read.
    pub async fn activity(
        &self,
        cursor: Option<&str>,
        member: &Member,
    ) -> Result<Result<PageAfter<ActivityRow>, String>, Failure> {
        // Only an admin sees an action of no project.
        let all = member.allow(Right::NarrationUrls).is_ok();
        let after = match asked::<i64>(cursor) {
            Ok(Asked::First) => None,
            Ok(Asked::After(row)) => Some(row),
            // The row that is right before that page. `None`: it is the first page.
            Ok(Asked::Before(row)) => {
                sqlx::query_scalar!(
                    r#"WITH actions AS (
                         SELECT id, ((at AT TIME ZONE 'UTC')::DATE, platform, person, action) AS same
                         FROM activity WHERE space = $4 AND id >= $1 AND ($3 OR project IS NOT NULL)
                       ), pairs AS (SELECT *, LAG(same) OVER (ORDER BY id) AS before FROM actions)
                       SELECT id FROM pairs WHERE id > $1 AND same IS DISTINCT FROM before
                       ORDER BY id LIMIT 1 OFFSET $2"#,
                    row,
                    i64::try_from(ROWS_OF_PAGE)?,
                    all,
                    member.space.id.key(),
                )
                .fetch_optional(&self.store.database)
                .await?
            }
            Err(why) => return Ok(Err(why)),
        };
        // `run` is the number of the row of an action, and `first` its first action: a new action never changes it, so it
        // is the key of the row. The other columns are of its last action.
        let rows = sqlx::query!(
            r#"WITH actions AS (
                 SELECT id, ((at AT TIME ZONE 'UTC')::DATE, platform, person, action) AS same
                 FROM activity WHERE space = $4 AND ($1::BIGINT IS NULL OR id < $1) AND ($3 OR project IS NOT NULL)
               ), pairs AS (SELECT *, LAG(same) OVER (ORDER BY id) AS before FROM actions),
               runs AS (
                 SELECT id, COUNT(*) FILTER (WHERE same IS DISTINCT FROM before) OVER (ORDER BY id) AS run FROM pairs
               ), rows AS (
                 SELECT MIN(id) AS first, MAX(id) AS id, COUNT(*) AS times FROM runs GROUP BY run
               )
               SELECT first AS "first!", at, email, platform, action AS "action: Json<Action>", times AS "times!"
               FROM rows JOIN activity USING (id) JOIN people ON people.id = person
               ORDER BY activity.id DESC LIMIT $2"#,
            after,
            i64::try_from(ROWS_OF_PAGE + 1)?,
            all,
            member.space.id.key(),
        )
        .fetch_all(&self.store.database)
        .await?;
        let page = page_after(rows, ROWS_OF_PAGE, after.as_ref(), |row| row.first);
        let projects = self.readable_projects(&member.in_web_app()).await?;
        let mut items = Vec::new();
        for row in page.items {
            let Json(action) = row.action;
            items.push(ActivityRow {
                href: self.href_of(&action, &projects).await?,
                person: row.email,
                platform: platform(&row.platform),
                text: self.text_of(&action).await?,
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

    /// The text of an action. That of a request for an MP4 file says how the work ended, when it ended.
    async fn text_of(&self, action: &Action) -> Result<String, Failure> {
        let text = text(action);
        let Action::ExportRequested(OnExport { export, .. }) = action else { return Ok(text) };
        let Some(export) = self.export_of(export).await? else { return Ok(text) };
        let took = export.started_at.zip(export.ended_at);
        let took = took.map(|(start, end)| duration_text((end - start).num_seconds()));
        Ok(match (export.made, export.failure(), took) {
            (Some((size, _)), _, Some(took)) => {
                format!("{text}: made in {took}, {}", size_text(size))
            }
            (None, Some(why), _) => format!("{text}: {why}"),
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
        let video = match target {
            Target::Project => return Ok(Some(project_href(project))),
            Target::Draft(branch) => return Ok(Some(draft_href(project, branch))),
            Target::Export(id) => return Ok(Some(download_href(project, id))),
            Target::Video(video) => video,
        };
        // A later version can remove the video.
        let published = self.published(&project.id).await?;
        let video = published.as_ref().and_then(|published| published.site.video(video));
        Ok(video.map(|video| self.watch_link(project, &video.link_id)))
    }
}

#[cfg(test)]
mod tests;
