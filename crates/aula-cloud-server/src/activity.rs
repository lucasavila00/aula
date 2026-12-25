//! The actions of persons and agents in the projects: the table `activity`, and the page that lists it.

use aula_cloud_contract::{ActivityRow, Page, Platform, Visibility};
use serde::{Deserialize, Serialize};
use sqlx::{Result, SqliteConnection, SqliteExecutor};

use crate::answer::Failure;
use crate::levels::Reader;
use crate::pages::drafts::draft_href;
use crate::pages::view::project_href;
use crate::paging::page;
use crate::people::PersonId;
use crate::projects::{ProjectId, ProjectRow};
use crate::server::Server;

/// The most rows that the page shows at a time.
const ROWS_OF_PAGE: usize = 10;

/// Who does an action: a person on a page, or the agent of the person.
#[derive(Clone, Copy)]
pub struct Actor<'a> {
    pub person: &'a PersonId,
    pub platform: Platform,
}

impl<'a> Actor<'a> {
    /// The person, on a page.
    pub fn web(person: &'a PersonId) -> Self {
        Self { person, platform: Platform::Web }
    }

    /// The agent of the person, with a tool.
    pub fn agent(person: &'a PersonId) -> Self {
        Self { person, platform: Platform::Mcp }
    }

    /// The text of a column `platform`.
    pub fn column(self) -> &'static str {
        match self.platform {
            Platform::Web => "web",
            Platform::Mcp => "mcp",
        }
    }
}

/// The platform of a column `platform`.
pub fn platform(column: &str) -> Platform {
    if column == "mcp" { Platform::Mcp } else { Platform::Web }
}

/// One action, as the column `action` of `activity` has it in JSON. It has the names of the time of the
/// action.
///
/// A variant and its fields never change, and are never removed: rows have them. An action that needs other
/// data gets a new variant, such as `ProjectRenamedV2`.
#[derive(Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Action {
    ProjectCreated {
        project: String,
        name: String,
    },
    ProjectRenamed {
        project: String,
        was: String,
        became: String,
    },
    ProjectAddressChanged {
        project: String,
        name: String,
        was: String,
        became: String,
    },
    ProjectArchived {
        project: String,
        name: String,
    },
    ProjectVisibilityChanged {
        project: String,
        name: String,
        /// The new value.
        visibility: Visibility,
    },
    DraftCreated(Draft),
    DraftPushed(Draft),
    DraftRenamed {
        project: String,
        project_name: String,
        branch: String,
        was: String,
        became: String,
    },
    DraftPublished(Draft),
    DraftClosed(Draft),
    BuildRetried(Draft),
    CommentCreated(OnVideo),
    CommentClosed {
        #[serde(flatten)]
        on: OnVideo,
        /// Why the person closed it.
        closed_text: String,
    },
    CommentArchived(OnVideo),
    ThreadStarted(OnDraft),
    ThreadClosed(OnDraft),
    ThreadReopened(OnDraft),
    ThreadArchived(OnDraft),
}

/// The draft of an action. Its fields are fields of the variant, with the same rule.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Draft {
    pub project: String,
    pub project_name: String,
    /// `main` for a retry of a build of `main`.
    pub branch: String,
    pub draft_name: String,
}

/// The comment of an action, and its video. Its fields are fields of the variant, with the same rule.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OnVideo {
    pub project: String,
    pub project_name: String,
    pub video: String,
    pub video_title: String,
    pub comment: String,
}

/// The thread of an action, and its draft. Its fields are fields of the variant, with the same rule.
#[derive(Serialize, Deserialize)]
pub struct OnDraft {
    #[serde(flatten)]
    pub draft: Draft,
    /// The id of the thread.
    pub thread: String,
}

/// What an action names, in its project.
enum Target<'a> {
    Project,
    /// The branch of a draft.
    Draft(&'a str),
    /// The id of a published video.
    Video(&'a str),
}

impl Action {
    /// The id of the project of the action, and what the action names there.
    fn target(&self) -> (&str, Target<'_>) {
        match self {
            Self::ProjectCreated { project, .. }
            | Self::ProjectRenamed { project, .. }
            | Self::ProjectAddressChanged { project, .. }
            | Self::ProjectArchived { project, .. }
            | Self::ProjectVisibilityChanged { project, .. } => (project, Target::Project),
            Self::BuildRetried(Draft { project, branch, .. }) if branch == "main" => {
                (project, Target::Project)
            }
            Self::DraftRenamed { project, branch, .. }
            | Self::DraftCreated(Draft { project, branch, .. })
            | Self::DraftPushed(Draft { project, branch, .. })
            | Self::DraftPublished(Draft { project, branch, .. })
            | Self::DraftClosed(Draft { project, branch, .. })
            | Self::BuildRetried(Draft { project, branch, .. }) => (project, Target::Draft(branch)),
            Self::ThreadStarted(on)
            | Self::ThreadClosed(on)
            | Self::ThreadReopened(on)
            | Self::ThreadArchived(on) => (&on.draft.project, Target::Draft(&on.draft.branch)),
            Self::CommentCreated(on)
            | Self::CommentArchived(on)
            | Self::CommentClosed { on, .. } => (&on.project, Target::Video(&on.video)),
        }
    }

    /// What the page shows after the person.
    fn text(&self) -> String {
        match self {
            Self::ProjectCreated { name, .. } => format!("created the project {name}"),
            Self::ProjectRenamed { was, became, .. } => {
                format!("renamed the project {was} to {became}")
            }
            Self::ProjectAddressChanged { name, was, became, .. } => {
                format!("changed the address of the project {name} from {was} to {became}")
            }
            Self::ProjectArchived { name, .. } => format!("archived the project {name}"),
            Self::ProjectVisibilityChanged { name, visibility, .. } => {
                let became = match visibility {
                    Visibility::Private => "private",
                    Visibility::PublicUnlisted => "public, unlisted",
                    Visibility::PublicListed => "public, listed",
                };
                format!("made the project {name} {became}")
            }
            Self::DraftCreated(draft) => format!("created {}", draft.text()),
            Self::DraftPushed(draft) => format!("pushed to {}", draft.text()),
            Self::DraftRenamed { project_name, was, became, .. } => {
                format!("renamed the draft {was} to {became} in {project_name}")
            }
            Self::DraftPublished(draft) => format!("published {}", draft.text()),
            Self::DraftClosed(draft) => format!("closed {}", draft.text()),
            Self::BuildRetried(Draft { branch, project_name, .. }) if branch == "main" => {
                format!("retried a build of {project_name}")
            }
            Self::BuildRetried(draft) => format!("retried a build of {}", draft.text()),
            Self::ThreadStarted(on) => format!("started a thread on {}", on.draft.text()),
            Self::ThreadClosed(on) => format!("closed a thread on {}", on.draft.text()),
            Self::ThreadReopened(on) => format!("opened a thread again on {}", on.draft.text()),
            Self::ThreadArchived(on) => format!("archived a thread on {}", on.draft.text()),
            Self::CommentCreated(OnVideo { video_title, project_name, .. }) => {
                format!("commented on the video {video_title} in {project_name}")
            }
            Self::CommentArchived(OnVideo { video_title, project_name, .. }) => {
                format!("archived a comment on the video {video_title} in {project_name}")
            }
            Self::CommentClosed { on: OnVideo { video_title, project_name, .. }, closed_text } => {
                format!(
                    "closed a comment on the video {video_title} in {project_name}: \"{closed_text}\""
                )
            }
        }
    }
}

impl Draft {
    /// The draft `branch` of a project, with the names that it has now.
    pub async fn of(
        database: impl SqliteExecutor<'_>,
        project: &ProjectId,
        branch: &str,
    ) -> Result<Self> {
        sqlx::query_as!(
            Self,
            r#"SELECT projects.id AS project, projects.name AS project_name, ?2 AS "branch!: String",
                 COALESCE(drafts.name, ?2) AS "draft_name!: String"
               FROM projects LEFT JOIN drafts ON drafts.project = projects.id AND drafts.branch = ?2
               WHERE projects.id = ?1"#,
            project,
            branch,
        )
        .fetch_one(database)
        .await
    }

    fn text(&self) -> String {
        format!("the draft {} in {}", self.draft_name, self.project_name)
    }
}

/// Writes the row of an action of `by`. `connection` is the transaction of the action.
pub async fn record(
    connection: &mut SqliteConnection,
    by: Actor<'_>,
    action: &Action,
) -> Result<(), Failure> {
    let (action, platform) = (serde_json::to_string(action)?, by.column());
    sqlx::query!(
        "INSERT INTO activity (at, person, platform, action)
         VALUES (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), ?, ?, ?)",
        by.person,
        platform,
        action,
    )
    .execute(connection)
    .await?;
    Ok(())
}

impl Server {
    /// The page at `cursor` of the actions of all the projects, newest first, or why there is none. The same
    /// action many times in a row, such as the pushes of an agent to its draft, is one row for each day. A row has
    /// a link only to a project that `reader` can read.
    pub async fn activity(
        &self,
        cursor: Option<&str>,
        reader: Reader,
    ) -> Result<Result<Page<ActivityRow>, String>, Failure> {
        let total = sqlx::query_scalar!(
            "WITH actions AS (
               SELECT id, substr(at, 1, 10) || platform || person || action AS same FROM activity
             ), pairs AS (SELECT same, LAG(same) OVER (ORDER BY id) AS before FROM actions)
             SELECT COUNT(*) FROM pairs WHERE same IS NOT before"
        )
        .fetch_one(&self.database)
        .await?;
        let mut asked = 0..0;
        let page = page(cursor, ROWS_OF_PAGE, usize::try_from(total)?, |range| {
            asked = range;
            Vec::new()
        });
        let page = match page {
            Ok(page) => page,
            Err(why) => return Ok(Err(why)),
        };
        let (count, start) = (i64::try_from(asked.len())?, i64::try_from(asked.start)?);
        // `run` is the number of the row of an action. The other columns are of the action of `MAX(id)`.
        let rows = sqlx::query!(
            r#"WITH actions AS (
               SELECT *, (SELECT email FROM people WHERE people.id = person) AS email,
                 substr(at, 1, 10) || platform || person || action AS same FROM activity
             ), pairs AS (SELECT *, LAG(same) OVER (ORDER BY id) AS before FROM actions),
             runs AS (SELECT *, SUM(same IS NOT before) OVER (ORDER BY id) AS run FROM pairs)
             SELECT MAX(id) AS "id!: i64", at AS "at!: String", email AS "email!: String",
               platform AS "platform!: String", action AS "action!: String", COUNT(*) AS "times!: i64"
             FROM runs GROUP BY run ORDER BY run DESC LIMIT ? OFFSET ?"#,
            count,
            start,
        )
        .fetch_all(&self.database)
        .await?;
        let projects = self.readable_projects(reader).await?;
        let mut items = Vec::new();
        for row in rows {
            let action: Action = serde_json::from_str(&row.action)?;
            items.push(ActivityRow {
                href: self.href_of(&action, &projects).await?,
                person: row.email,
                platform: platform(&row.platform),
                text: action.text(),
                times: usize::try_from(row.times)?,
                time: row.at,
            });
        }
        Ok(Ok(Page { items, ..page }))
    }

    /// The link of what an action names, if it is still there. `projects` are those that the person can read.
    async fn href_of(
        &self,
        action: &Action,
        projects: &[ProjectRow],
    ) -> Result<Option<String>, Failure> {
        let (id, target) = action.target();
        let Some(project) = projects.iter().find(|project| project.id.key() == id) else {
            return Ok(None);
        };
        let video = match target {
            Target::Project => return Ok(Some(project_href(&project.address))),
            Target::Draft(branch) => return Ok(Some(draft_href(&project.address, branch))),
            Target::Video(video) => video,
        };
        // A later version can remove the video.
        let Some(git) = self.open_project(project.clone())? else { return Ok(None) };
        let Some(main) = git.refs.main() else { return Ok(None) };
        let published = self.said(&project.id, main.as_str()).await?;
        let there = published.is_some_and(|said| said.video(video).is_some());
        Ok(there.then(|| self.video_link(&project.address, None, video)))
    }
}

#[cfg(test)]
mod tests;
