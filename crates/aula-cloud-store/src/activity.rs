//! The actions of persons and agents: the rows of the table `activity`.

use aula_cloud_contract::{Platform, Visibility};
use serde::{Deserialize, Serialize};
use sqlx::types::Json;
use sqlx::{PgConnection, PgExecutor, Result};

use crate::Failure;
use crate::jobs::{Job, JobId};
use crate::orgs::OrgId;
use crate::people::PersonId;
use crate::projects::ProjectId;

/// Who does an action: a person on a page, or the agent of the person.
#[derive(Clone, Copy)]
pub struct Actor<'a> {
    /// The person.
    pub person: &'a PersonId,
    /// Who did it: the person, or their agent.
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
/// action. The column `project` of `activity` is its field `project`. An action with no such field is of no
/// project, and only an admin sees it.
///
/// A variant and its fields never change, and are never removed: rows have them. An action that needs other
/// data gets a new variant, such as `ProjectRenamedV2`.
#[derive(Debug, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Action {
    /// A new project.
    ProjectCreated {
        /// The id of the project.
        project: String,
        /// The name of the project.
        name: String,
    },
    /// A new name of a project.
    ProjectRenamed {
        /// The id of the project.
        project: String,
        /// The old value.
        was: String,
        /// The new value.
        became: String,
    },
    /// A new main address of a project.
    ProjectAddressChanged {
        /// The id of the project.
        project: String,
        /// The name of the project.
        name: String,
        /// The old value.
        was: String,
        /// The new value.
        became: String,
    },
    /// The end of a project.
    ProjectArchived {
        /// The id of the project.
        project: String,
        /// The name of the project.
        name: String,
    },
    /// Who can watch the published videos of a project.
    ProjectVisibilityChanged {
        /// The id of the project.
        project: String,
        /// The name of the project.
        name: String,
        /// The new value.
        visibility: Visibility,
    },
    /// The first push of a draft.
    DraftCreated(Draft),
    /// A later push of a draft.
    DraftPushed(Draft),
    /// A new name of a draft.
    DraftRenamed {
        /// The id of the project.
        project: String,
        /// The name of the project.
        project_name: String,
        /// The branch of the draft.
        branch: String,
        /// The old value.
        was: String,
        /// The new value.
        became: String,
    },
    /// A new version.
    DraftPublished(Draft),
    /// A draft that nobody publishes.
    DraftClosed(Draft),
    /// A job whose work a new job does again.
    JobRetried(OnJob),
    /// A job that a person stopped.
    JobStopped(OnJob),
    /// A job that is now the first of the queue.
    JobMovedToTop(OnJob),
    /// A person wants the MP4 file of a video.
    ExportRequested(OnExport),
    /// A person downloads the MP4 file.
    ExportDownloaded {
        /// The file.
        #[serde(flatten)]
        on: OnExport,
        /// The bytes of the file.
        size: i64,
    },
    /// A new issue on a video.
    IssueCreated(OnVideo),
    /// An issue that a person closed.
    IssueClosed {
        /// The issue.
        #[serde(flatten)]
        on: OnVideo,
        /// Why the person closed it.
        closed_text: String,
    },
    /// An issue that its agent took back.
    IssueArchived(OnVideo),
    /// A new thread on a draft.
    ThreadStarted(OnDraft),
    /// The end of a thread.
    ThreadClosed(OnDraft),
    /// A closed thread that is open again.
    ThreadReopened(OnDraft),
    /// A thread that its agent took back.
    ThreadArchived(OnDraft),
    /// A new narration URL.
    NarrationUrlMade(OnNarrationUrl),
    /// A narration URL that an admin expired.
    NarrationUrlExpired(OnNarrationUrl),
}

/// The draft of an action. Its fields are fields of the variant, with the same rule.
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Draft {
    /// The id of the project.
    pub project: String,
    /// The name of the project.
    pub project_name: String,
    /// Its branch.
    pub branch: String,
    /// The name of the draft.
    pub draft_name: String,
}

/// The issue of an action, and its video. Its fields are fields of the variant, with the same rule.
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OnVideo {
    /// The id of the project.
    pub project: String,
    /// The name of the project.
    pub project_name: String,
    /// The id of the video.
    pub video: String,
    /// The title of the video.
    pub video_title: String,
    /// The id of the issue.
    pub issue: String,
}

/// The MP4 file of an action. Its fields are fields of the variant, with the same rule.
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OnExport {
    /// The id of the project.
    pub project: String,
    /// The name of the project.
    pub project_name: String,
    /// The id of the video.
    pub video: String,
    /// The title of the video.
    pub video_title: String,
    /// The version, `v12`, or the name of the draft.
    pub version: String,
    /// The options, for a person.
    pub options: String,
    /// The job that makes the file, or made it.
    pub job: JobId,
}

/// The job of an action. Its fields are fields of the variant, with the same rule.
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OnJob {
    /// The id of the project.
    pub project: String,
    /// The name of the project.
    pub project_name: String,
    /// The number of the job.
    pub job: JobId,
    /// What the job makes.
    pub title: String,
}

/// The thread of an action, and its draft. Its fields are fields of the variant, with the same rule.
#[derive(Debug, Serialize, Deserialize)]
pub struct OnDraft {
    /// The draft.
    #[serde(flatten)]
    pub draft: Draft,
    /// The id of the thread.
    pub thread: String,
}

/// The narration URL of an action, with no secret. Its fields are fields of the variant, with the same rule.
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OnNarrationUrl {
    /// The id of the URL.
    pub narration_url: i64,
    /// The name of the URL.
    pub name: String,
}

impl Draft {
    /// The draft `branch` of a project, with the names that it has now.
    pub async fn of(
        database: impl PgExecutor<'_>,
        project: &ProjectId,
        branch: &str,
    ) -> Result<Self> {
        sqlx::query_as!(
            Self,
            r#"SELECT projects.id AS project, projects.name AS project_name, $2 AS "branch!",
                 COALESCE(drafts.name, $2) AS "draft_name!"
               FROM projects LEFT JOIN drafts ON drafts.project = projects.id AND drafts.branch = $2
               WHERE projects.id = $1"#,
            project.key(),
            branch,
        )
        .fetch_one(database)
        .await
    }
}

impl OnJob {
    /// The job `job`, with the name that its project has now.
    pub(crate) async fn of(database: impl PgExecutor<'_>, job: &Job) -> Result<Self> {
        let project = job.project.key();
        let name = sqlx::query_scalar!("SELECT name FROM projects WHERE id = $1", project);
        Ok(Self {
            project: project.to_owned(),
            project_name: name.fetch_one(database).await?,
            job: job.id,
            title: job.title.clone(),
        })
    }
}

/// Writes the row of an action of `by` on a project. `connection` is the transaction of the action.
pub async fn record(
    connection: &mut PgConnection,
    by: Actor<'_>,
    action: &Action,
) -> Result<(), Failure> {
    sqlx::query!(
        "INSERT INTO activity (org, at, person, platform, action)
         VALUES ((SELECT org FROM projects WHERE id = $3::JSONB ->> 'project'), now(), $1, $2, $3)",
        by.person.key(),
        by.column(),
        Json(action) as _,
    )
    .execute(connection)
    .await?;
    Ok(())
}

/// The same for an action of no project, in `org`.
pub async fn record_in(
    connection: &mut PgConnection,
    org: &OrgId,
    by: Actor<'_>,
    action: &Action,
) -> Result<(), Failure> {
    sqlx::query!(
        "INSERT INTO activity (org, at, person, platform, action) VALUES ($1, now(), $2, $3, $4)",
        org.key(),
        by.person.key(),
        by.column(),
        Json(action) as _,
    )
    .execute(connection)
    .await?;
    Ok(())
}
