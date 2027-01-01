//! The actions of persons and agents: the rows of the table `activity`.

use aula_cloud_rules::{Action, Draft, OnRun, OnTask, Platform};
use sqlx::types::Json;
use sqlx::{PgConnection, PgExecutor, Result};

use crate::Failure;
use crate::orgs::OrgId;
use crate::people::PersonId;
use crate::projects::ProjectId;
use crate::runs::Run;
use crate::tasks::Task;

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

/// The draft `branch` of a project, with the names that it has now.
pub async fn draft_of(
    database: impl PgExecutor<'_>,
    project: &ProjectId,
    branch: &str,
) -> Result<Draft> {
    sqlx::query_as!(
        Draft,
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

/// The task `task`, with the name that its project has now.
pub async fn on_task(database: impl PgExecutor<'_>, task: &Task) -> Result<OnTask> {
    let project = task.project.key();
    let name = sqlx::query_scalar!("SELECT name FROM projects WHERE id = $1", project);
    Ok(OnTask {
        project: project.to_owned(),
        project_name: name.fetch_one(database).await?,
        task: task.id.key(),
        makes: task.makes.clone(),
    })
}

/// The run `run`, with the name that its project has now.
pub(crate) async fn on_run(database: impl PgExecutor<'_>, run: &Run) -> Result<OnRun> {
    Ok(OnRun { run: run.id.key(), of: on_task(database, &run.task).await? })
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
