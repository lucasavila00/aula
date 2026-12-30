//! The actions of persons and agents: the rows of the table `activity`.

use aula_cloud_contract::{Platform, Role, Visibility};
use serde::{Deserialize, Serialize};
use sqlx::types::Json;
use sqlx::{PgConnection, PgExecutor, Result};

use crate::Failure;
use crate::orgs::OrgId;
use crate::people::PersonId;
use crate::projects::ProjectId;
use crate::runs::{Run, RunId};
use crate::tasks::{Task, TaskId};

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
/// action. The column `project` of `activity` is its field `project`. An action with no such field is of the
/// organization.
///
/// Rows have each variant and its fields: none is removed, and a new name of one needs a migration of the rows. An action that needs
/// other data gets a new variant, such as `ProjectRenamedV2`.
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
    /// A build or a download that got a new run.
    TaskRetried(OnTask),
    /// A run that a person stopped.
    RunStopped(OnRun),
    /// A run that is now the first of the queue.
    RunMovedToTop(OnRun),
    /// A person wants the MP4 file of a video.
    DownloadRequested(OnTask),
    /// A person downloads the MP4 file.
    FileDownloaded {
        /// The download.
        #[serde(flatten)]
        on: OnTask,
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
    /// A new comment on a draft.
    CommentStarted(OnDraft),
    /// The end of a comment.
    CommentClosed(OnDraft),
    /// A closed comment that is open again.
    CommentReopened(OnDraft),
    /// A comment that its agent took back.
    CommentArchived(OnDraft),
    /// A new name of the organization.
    OrgRenamed {
        /// The old value.
        was: String,
        /// The new value.
        became: String,
    },
    /// A new main address of the organization.
    OrgAddressChanged {
        /// The name of the organization.
        name: String,
        /// The old value.
        was: String,
        /// The new value.
        became: String,
    },
    /// An invitation of an email, or a new role of one.
    PersonInvited {
        /// The email.
        email: String,
        /// The role that the person gets.
        role: Role,
    },
    /// An invitation that an organization admin took back.
    InvitationCancelled {
        /// The email.
        email: String,
    },
    /// A person who is no longer a member: an organization admin removed them.
    MemberRemoved {
        /// The email of the person.
        email: String,
    },
    /// The person of the row is no longer a member: they left.
    MemberLeft,
    /// A new narration URL. Only an old row has this and the next one.
    NarrationUrlMade(OnNarrationUrl),
    /// A narration URL that an organization admin expired.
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
    /// The title of the video.
    pub video_title: String,
    /// The id of the issue.
    pub issue: String,
}

/// The build or the download of an action. Its fields are fields of the variant, with the same rule.
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OnTask {
    /// The id of the project.
    pub project: String,
    /// The name of the project.
    pub project_name: String,
    /// The number of the build or the download.
    pub task: TaskId,
    /// `download 123 (MP4 of Bonds, v12, George, 1080p, 60 fps)`.
    pub title: String,
}

/// The run of an action. Its fields are fields of the variant, with the same rule.
#[derive(Debug, Serialize, Deserialize)]
pub struct OnRun {
    /// The number of the run.
    pub run: RunId,
    /// What it makes.
    #[serde(flatten)]
    pub of: OnTask,
}

/// The comment of an action, and its draft. Its fields are fields of the variant, with the same rule.
#[derive(Debug, Serialize, Deserialize)]
pub struct OnDraft {
    /// The draft.
    #[serde(flatten)]
    pub draft: Draft,
    /// The id of the comment.
    pub comment: String,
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

impl OnTask {
    /// The task `task`, with the name that its project has now.
    pub async fn of(database: impl PgExecutor<'_>, task: &Task) -> Result<Self> {
        let project = task.project.key();
        let name = sqlx::query_scalar!("SELECT name FROM projects WHERE id = $1", project);
        Ok(Self {
            project: project.to_owned(),
            project_name: name.fetch_one(database).await?,
            task: task.id,
            title: task.to_string(),
        })
    }
}

impl OnRun {
    /// The run `run`, with the name that its project has now.
    pub(crate) async fn of(database: impl PgExecutor<'_>, run: &Run) -> Result<Self> {
        Ok(Self { run: run.id, of: OnTask::of(database, &run.task).await? })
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

/// Writes the row of an action of `by` on the organization `org`, as [`record`].
pub async fn record_of_org(
    connection: &mut PgConnection,
    by: Actor<'_>,
    org: &OrgId,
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
