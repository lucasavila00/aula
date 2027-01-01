//! The rows of a branch from git, the first build of a draft, and its close.

use aula_cloud_rules::Action;
use aula_cloud_rules::drafts::{FirstBuild, NO_PERSON, first_build, is_draft};
use aula_cloud_rules::git::CommitId;
use aula_cloud_rules::publish::DraftRefusal;
use aula_cloud_store::activity::{Actor, draft_of, record};
use aula_cloud_store::people::PersonId;
use aula_cloud_store::projects::{self, Project, ProjectId};
use aula_cloud_store::records::{self, DraftRow};
use aula_cloud_store::runs::{New, RunId};
use aula_cloud_store::tasks::{BuildInput, Task, TaskInput, ask};
use aula_cloud_store::{Failure, iso};
use sqlx::{PgConnection, PgExecutor};

use crate::GitBuild;

/// Who moved a branch in git, and how. It says of whom the new head of a draft is.
#[derive(Clone, Copy)]
pub enum By<'a> {
    /// The person pushed the draft now: the head is of them.
    Push(&'a PersonId),
    /// The person closed the draft: there is no build.
    Close(&'a PersonId),
    /// Only git knows it: a new head is of the person who has the email that git has.
    Git,
}

/// What [`GitBuild::copy_from_git`] wrote.
pub(crate) enum Copied {
    /// Git has no such branch.
    Nothing,
    /// The row of a draft.
    Draft(Box<DraftRow>),
    /// Whether a version got its rows, or why the first one with no rows waits.
    Main(Result<bool, String>),
}

/// The person with `email` of a commit of `project`: a member of its organization, or a person who left it. When more than one
/// account has the email, a member comes first, and then the newest one.
pub(crate) async fn person_with(
    database: impl PgExecutor<'_>,
    project: &ProjectId,
    email: &str,
) -> sqlx::Result<Option<PersonId>> {
    sqlx::query_scalar!(
        r#"SELECT people.id AS "id: PersonId"
           FROM people LEFT JOIN members ON person = people.id AND org = (SELECT org FROM projects WHERE id = $1)
           WHERE email = $2 ORDER BY person IS NULL, created_at DESC LIMIT 1"#,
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
    ///
    /// A change of a ref is also a change for the copies of the project ([`GitBuild::count_change`]).
    pub(crate) async fn copy_from_git(
        &self,
        change: &mut PgConnection,
        project: &ProjectId,
        branch: &str,
        by: By<'_>,
    ) -> Result<Copied, Failure> {
        if !is_draft(branch) {
            let drafts = self.link_ids_of_drafts(change, project).await?;
            return Ok(Copied::Main(self.copy_versions(change, project, drafts).await?));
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
        let pusher = person.as_ref().map(PersonId::key);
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
                pusher,
                time,
            )
            .execute(&mut *change)
            .await?;
            if !matches!(by, By::Close(_))
                && let Some(person) = &person
            {
                let draft = draft_of(&mut *change, project, branch).await?;
                let action = match row {
                    Some(_) => Action::DraftPushed(draft),
                    None => Action::DraftCreated(draft),
                };
                record(change, Actor::agent(person), &action).await?;
            }
        } else if let Some(row) = &row
            && row.newest.person.is_none()
            && person.is_some()
        {
            // Nobody had the email of the head before.
            sqlx::query!(
                "UPDATE revisions SET pushed_by = $4 WHERE project = $1 AND branch = $2 AND number = $3",
                project.key(),
                branch,
                row.newest.number,
                pusher,
            )
            .execute(&mut *change)
            .await?;
        }
        // Each minute also comes here for a draft that waits for its person, and then nothing changed.
        let has = row
            .as_ref()
            .map(|row| (&row.newest.commit, row.closed.as_ref().map(|closed| &*closed.time)));
        let closed = head.closed.map(iso);
        if has != Some((&head.commit, closed.as_deref())) {
            self.count_change(&mut *change, project).await?;
        }
        if let Some(person) = closer {
            let draft = draft_of(&mut *change, project, branch).await?;
            record(change, Actor::web(person), &Action::DraftClosed(draft)).await?;
        }
        let written = records::draft(change, project, branch).await?;
        let written = written.ok_or_else(|| format!("the draft {branch} has no row"))?;
        Ok(Copied::Draft(Box::new(written)))
    }

    /// Closes a draft at its head `commit`, or says why git refuses it. Nothing changes when the draft is closed already.
    pub(crate) async fn close_draft(
        &self,
        project: &ProjectId,
        branch: &str,
        commit: &CommitId,
        person: &PersonId,
    ) -> Result<Result<(), DraftRefusal>, Failure> {
        let mut change = self.store.database.begin().await?;
        projects::lock(&mut change, project).await?;
        if let Err(why) = self.git.close(project, branch, commit).await? {
            return Ok(Err(why));
        }
        self.copy_from_git(&mut change, project, branch, By::Close(person)).await?;
        change.commit().await?;
        Ok(Ok(()))
    }

    /// Starts the build of the head of a draft, when the head has none and the draft is open. It gives the build and its run,
    /// or why the head waits, and does not wait for the build. A second call, also at the same time, does nothing.
    pub(crate) async fn first_build(
        &self,
        project: &Project,
        draft: &DraftRow,
        by: By<'_>,
    ) -> Result<Result<Option<(Task, RunId)>, &'static str>, Failure> {
        let newest = &draft.newest;
        if matches!(by, By::Close(_)) {
            return Ok(Ok(None));
        }
        let builds = self.store.builds_of(&project.id, newest.commit.as_str()).await?;
        match first_build(draft.state(), !builds.is_empty(), newest.person.is_some()) {
            None => return Ok(Ok(None)),
            Some(FirstBuild::NeedsPerson) => return Ok(Err(NO_PERSON)),
            Some(FirstBuild::Starts) => {}
        }
        let person = newest.person.as_ref().ok_or("a build that starts has a person")?;
        let build = TaskInput::Build(BuildInput {
            commit: newest.commit.clone(),
            subject: newest.subject.clone(),
        });
        let new = match by {
            By::Push(_) => New::Asked,
            By::Close(_) | By::Git => New::ByServer,
        };
        let by = Actor::agent(person);
        let mut change = self.store.database.begin().await?;
        let asked = ask(&mut change, &self.store.bucket, project, &build, by, new).await?;
        change.commit().await?;
        Ok(Ok(asked.started.then_some((asked.task, asked.run))))
    }
}
