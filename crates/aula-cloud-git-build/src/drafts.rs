//! The rows of a branch from git, the first build of a draft, and its close.

use aula_cloud_s2s_contract::CommitId;
use aula_cloud_store::Failure;
use aula_cloud_store::activity::{Action, Actor, Draft, record};
use aula_cloud_store::people::PersonId;
use aula_cloud_store::projects::{self, Project, ProjectId, Unarchived};
use aula_cloud_store::records::{self, DraftRow};
use aula_cloud_store::runs::RunId;
use aula_cloud_store::tasks::{BuildInput, Task, TaskKind, ask};
use sqlx::{PgConnection, PgExecutor};

use crate::{ARCHIVED, GitBuild};

/// Who moved a branch in git, and how. It says of whom the new head and the first build of a draft are.
#[derive(Clone, Copy)]
pub enum By<'a> {
    /// The person pushed the draft now: the head is of them, and the build of their agent.
    Push(&'a PersonId),
    /// The person closed the draft: there is no build.
    Close(&'a PersonId),
    /// Only git knows it: a new head is of the person who has the email that git has, and the build of the person of
    /// the head. A closed draft gets no build.
    Git,
}

/// What [`GitBuild::copy_from_git`] wrote.
pub(crate) enum Copied {
    /// Git has no such branch.
    Nothing,
    /// The row of a draft.
    Draft {
        row: Box<DraftRow>,
        /// Whether the row is new.
        new: bool,
    },
    /// Whether a version got its rows, or why the first one with no rows waits.
    Main(Result<bool, String>),
}

/// The member of the organization of `project` with `email`: the newest account, when more than one has it.
pub(crate) async fn person_with(
    database: impl PgExecutor<'_>,
    project: &ProjectId,
    email: &str,
) -> sqlx::Result<Option<PersonId>> {
    sqlx::query_scalar!(
        r#"SELECT people.id AS "id: PersonId"
           FROM projects JOIN members USING (org) JOIN people ON people.id = members.person
           WHERE projects.id = $1 AND email = $2 ORDER BY people.created_at DESC LIMIT 1"#,
        project.key(),
        email,
    )
    .fetch_optional(database)
    .await
}

impl GitBuild {
    /// Writes the rows of a branch from git: the row of a draft, or the rows of each version of `main` that has none.
    /// Nothing else writes them. `change` has the lock of the project, so the last call writes the newest head.
    ///
    /// A new draft gets as its name the subject of its first new commit. A new head is a new revision, also when a push had
    /// many commits, or when the push lost its row. A push gives its person and its time, and each other call finds them in
    /// the commit.
    pub(crate) async fn copy_from_git(
        &self,
        change: &mut PgConnection,
        project: &ProjectId,
        branch: &str,
        by: By<'_>,
    ) -> Result<Copied, Failure> {
        if branch == "main" {
            return Ok(Copied::Main(self.copy_versions(change, project).await?));
        }
        let Some(head) = self.git.draft_head(project, branch).await? else {
            return Ok(Copied::Nothing);
        };
        let row = records::draft(&mut *change, project, branch).await?;
        let was_closed = row.as_ref().is_some_and(|row| row.closed.is_some());
        let closer = match by {
            By::Close(person) if head.closed.is_some() && !was_closed => Some(person),
            _ => None,
        };
        // `None` for the time: now.
        let (person, time) = match by {
            By::Push(person) => (Some(person.clone()), None),
            _ => (person_with(&mut *change, project, &head.person).await?, Some(head.time)),
        };
        let person = person.as_ref().map(PersonId::key);
        let closer_key = closer.map(PersonId::key);
        if row.is_some() {
            sqlx::query!(
                "UPDATE drafts SET closed_at = $3,
                   closed_by = CASE WHEN $3::TIMESTAMPTZ IS NOT NULL THEN COALESCE($4, closed_by) END
                 WHERE project = $1 AND branch = $2",
                project.key(),
                branch,
                head.closed,
                closer_key,
            )
            .execute(&mut *change)
            .await?;
        } else {
            let first = self.git.read(project, |git| git.first_new(branch))?;
            let name = first.as_ref().and_then(|first| first.message.lines().next());
            let name = name.map(str::trim).filter(|name| !name.is_empty()).unwrap_or(branch);
            sqlx::query!(
                "INSERT INTO drafts (project, branch, name, closed_at, closed_by) VALUES ($1, $2, $3, $4, $5)",
                project.key(),
                branch,
                name,
                head.closed,
                closer_key,
            )
            .execute(&mut *change)
            .await?;
        }
        if row.as_ref().is_none_or(|row| row.newest.commit != head.commit) {
            sqlx::query!(
                r#"INSERT INTO revisions (project, branch, number, "commit", subject, pushed_by, pushed_at)
                   VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7, now()))"#,
                project.key(),
                branch,
                row.as_ref().map_or(1, |row| row.newest.number + 1),
                head.commit.as_str(),
                head.subject,
                person,
                time,
            )
            .execute(&mut *change)
            .await?;
        }
        if let Some(person) = closer {
            let draft = Draft::of(&mut *change, project, branch).await?;
            record(change, Actor::web(person), &Action::DraftClosed(draft)).await?;
        }
        let written = records::draft(change, project, branch).await?;
        let written = written.ok_or_else(|| format!("the draft {branch} has no row"))?;
        Ok(Copied::Draft { row: Box::new(written), new: row.is_none() })
    }

    /// Closes a draft at its head `commit`, or says why git refuses it. Nothing changes when the draft is closed already.
    pub(crate) async fn close_draft(
        &self,
        project: &ProjectId,
        branch: &str,
        commit: &CommitId,
        person: &PersonId,
    ) -> Result<Result<(), String>, Failure> {
        let mut change = self.store.database.begin().await?;
        if projects::lock(&mut change, project).await?.is_none() {
            return Ok(Err(ARCHIVED.to_owned()));
        }
        if let Err(why) = self.git.close(project, branch, commit).await? {
            return Ok(Err(why));
        }
        self.copy_from_git(&mut change, project, branch, By::Close(person)).await?;
        change.commit().await?;
        Ok(Ok(()))
    }

    /// Starts the build of the head of a draft, when the head has none. `new`: the draft had no row. It gives the
    /// build and its run, or why the head waits, and does not wait for the build. A second call, also at the same time, does
    /// nothing.
    pub(crate) async fn first_build(
        &self,
        project: &Unarchived<Project>,
        draft: &DraftRow,
        new: bool,
        by: By<'_>,
    ) -> Result<Result<Option<(Task, RunId)>, String>, Failure> {
        let newest = &draft.newest;
        if !self.store.builds_of(&project.id, newest.commit.as_str()).await?.is_empty() {
            return Ok(Ok(None));
        }
        let of_git;
        let by = match by {
            By::Push(person) => Actor::agent(person),
            By::Close(_) => return Ok(Ok(None)),
            By::Git if draft.closed.is_some() => return Ok(Ok(None)),
            By::Git => {
                let person = match &newest.pushed_by {
                    Some(email) => person_with(&self.store.database, &project.id, email).await?,
                    None => None,
                };
                let Some(person) = person else {
                    let why = "nobody has the email of its person: that person must sign in first";
                    return Ok(Err(why.to_owned()));
                };
                of_git = person;
                Actor::agent(&of_git)
            }
        };
        let build = TaskKind::Build(BuildInput {
            branch: draft.branch.clone(),
            commit: newest.commit.clone(),
            subject: newest.subject.clone(),
        });
        let most = self.settings.limits.builds_per_person_per_hour;
        let mut change = self.store.database.begin().await?;
        let asked = ask(&mut change, &self.store.bucket, project, &build, by, most).await?;
        let Some(started) = asked.started else { return Ok(Ok(None)) };
        let of = Draft::of(&mut *change, &project.id, &draft.branch).await?;
        let action = if new { Action::DraftCreated(of) } else { Action::DraftPushed(of) };
        record(&mut change, by, &action).await?;
        change.commit().await?;
        started.tell();
        Ok(Ok(Some((asked.task, started.id))))
    }
}
