//! The actions of persons and agents in the projects: the table `activity`, and the page that lists it.

use aula_cloud_contract::{ActivityRow, Page, Platform};
use serde::{Deserialize, Serialize};
use sqlx::{Result, SqliteConnection, SqliteExecutor};

use crate::answer::Failure;
use crate::pages::view::relative_time;
use crate::paging::page;
use crate::projects::ProjectId;
use crate::server::Server;

/// The most actions that the page shows at a time.
const ACTIONS_OF_PAGE: usize = 10;

/// Who does an action: a person on a page, or the agent of the person.
#[derive(Clone, Copy)]
pub struct Actor<'a> {
    pub person: &'a str,
    pub platform: Platform,
}

impl<'a> Actor<'a> {
    /// The person, on a page.
    pub fn web(person: &'a str) -> Self {
        Self { person, platform: Platform::Web }
    }

    /// The agent of the person, with a tool.
    pub fn agent(person: &'a str) -> Self {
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

impl Action {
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
                 COALESCE(NULLIF(drafts.name, ''), ?2) AS "draft_name!: String"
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
    /// The page at `cursor` of the actions of all the projects, newest first, or why there is none.
    pub async fn activity(
        &self,
        cursor: Option<&str>,
    ) -> Result<Result<Page<ActivityRow>, String>, Failure> {
        let total =
            sqlx::query_scalar!("SELECT COUNT(*) FROM activity").fetch_one(&self.database).await?;
        let mut asked = 0..0;
        let page = page(cursor, ACTIONS_OF_PAGE, usize::try_from(total)?, |range| {
            asked = range;
            Vec::new()
        });
        let page = match page {
            Ok(page) => page,
            Err(why) => return Ok(Err(why)),
        };
        let (count, start) = (i64::try_from(asked.len())?, i64::try_from(asked.start)?);
        let rows = sqlx::query!(
            "SELECT at, person, platform, action FROM activity ORDER BY id DESC LIMIT ? OFFSET ?",
            count,
            start,
        )
        .fetch_all(&self.database)
        .await?;
        let mut items = Vec::new();
        for row in rows {
            let text = serde_json::from_str::<Action>(&row.action)?.text();
            items.push(ActivityRow {
                person: row.person,
                platform: platform(&row.platform),
                text,
                time: relative_time(&row.at),
            });
        }
        Ok(Ok(Page { items, ..page }))
    }
}

#[cfg(test)]
mod tests;
