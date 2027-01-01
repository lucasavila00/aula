//! The copies of a repository on GitHub and on GitLab. `copy_from_git` and `copy_versions` count each change of a project
//! (`GitBuild::count_change`), and a loop pushes each copy that has one more than its last push.

use std::sync::Arc;
use std::time::Duration;

use aula_cloud_rules::s2s::{MakeCopyCall, RemoveCopyCall};
use aula_cloud_rules::{Action, CopyHost, CopyRefusal, OnCopy};
use aula_cloud_store::Failure;
use aula_cloud_store::activity::{Actor, record};
use aula_cloud_store::copies::CopyHostColumn;
use aula_cloud_store::people::PersonId;
use aula_cloud_store::projects::{self, ProjectId};
use aula_cloud_store::records;
use aula_diagnostic::causes;
use sqlx::PgConnection;
use tokio::process::Command;
use tokio::task::JoinHandle;
use tokio::time::sleep;

use crate::GitBuild;
use crate::runner::Group;

/// The time between two looks at the table.
const EVERY: Duration = Duration::from_secs(1);

/// The most bytes that a row keeps of the output of git.
const MOST_OUTPUT: usize = 10_000;

/// A copy that waits for its push.
struct Waiting {
    project: ProjectId,
    host: CopyHost,
    repository: String,
    public_key: String,
    change: i64,
}

/// Starts the loop. It ends when the server stops, and a push that runs ends too: the next start does it again.
pub fn start(server: &Arc<GitBuild>) -> JoinHandle<()> {
    let server = server.clone();
    tokio::spawn(async move {
        let mut stopping = server.stopping.subscribe();
        let rounds = async {
            loop {
                if let Err(failure) = server.push_copies().await {
                    eprintln!(
                        "aula-cloud error: the copies of the projects: {}",
                        causes(&*failure)
                    );
                }
                sleep(EVERY).await;
            }
        };
        tokio::select! {
            biased;
            _ = stopping.wait_for(|stops| *stops) => {}
            () = rounds => {}
        }
    })
}

impl GitBuild {
    /// Makes the key of a new copy, then its row, or says why not.
    pub(crate) async fn make_copy(
        &self,
        MakeCopyCall { repository, host, to, person }: MakeCopyCall,
    ) -> Result<Result<(), CopyRefusal>, Failure> {
        if !host.is_repository(&to) {
            return Ok(Err(CopyRefusal::WrongRepository));
        }
        let _turn = self.copy_keys.lock().await;
        let project = ProjectId::of(repository);
        let mut change = self.store.database.begin().await?;
        let row = projects::lock(&mut change, &project).await?;
        if records::latest(&mut *change, &project).await?.is_none() {
            return Ok(Err(CopyRefusal::NoVersion));
        }
        let taken = sqlx::query_scalar!(
            r#"SELECT project = $1 AS "same!" FROM copies
               WHERE host = $2 AND (project = $1 OR LOWER(repository) = LOWER($3)) ORDER BY project = $1 DESC LIMIT 1"#,
            project.key(),
            host.id(),
            to,
        );
        match taken.fetch_optional(&mut *change).await? {
            None => {}
            Some(true) => return Ok(Err(CopyRefusal::Overtaken)),
            Some(false) => return Ok(Err(CopyRefusal::Taken)),
        }
        // A key with no row, of a make that failed below, is replaced here.
        let public_key = self.git.make_copy_key(&project, host)?;
        sqlx::query!(
            "INSERT INTO copies (project, host, repository, public_key, made_by) VALUES ($1, $2, $3, $4, $5)",
            project.key(),
            host.id(),
            to,
            public_key,
            person,
        )
        .execute(&mut *change)
        .await?;
        let action = Action::CopyMade(OnCopy {
            project: project.key().to_owned(),
            project_name: row.name,
            host,
            repository: to,
        });
        record(&mut change, Actor::web(&PersonId::of(person)), &action).await?;
        change.commit().await?;
        Ok(Ok(()))
    }

    /// Removes the row of a copy, then its key. The repository on the host stays as it is.
    pub(crate) async fn remove_copy(
        &self,
        RemoveCopyCall { repository, host, person }: RemoveCopyCall,
    ) -> Result<(), Failure> {
        // No new key of the same copy comes between the two.
        let _turn = self.copy_keys.lock().await;
        let project = ProjectId::of(repository);
        let mut change = self.store.database.begin().await?;
        let row = projects::lock(&mut change, &project).await?;
        let removed = sqlx::query_scalar!(
            "DELETE FROM copies WHERE project = $1 AND host = $2 RETURNING repository",
            project.key(),
            host.id(),
        );
        if let Some(repository) = removed.fetch_optional(&mut *change).await? {
            let action = Action::CopyRemoved(OnCopy {
                project: project.key().to_owned(),
                project_name: row.name,
                host,
                repository,
            });
            record(&mut change, Actor::web(&PersonId::of(person)), &action).await?;
            change.commit().await?;
        }
        self.git.remove_copy_key(&project, host)
    }

    /// Says that the branches of a project changed, in the transaction that writes their rows: each of its copies waits for a push.
    /// A copy whose `change` is NULL stays so: nobody pressed **Copy now** yet.
    pub(crate) async fn count_change(
        &self,
        change: &mut PgConnection,
        project: &ProjectId,
    ) -> sqlx::Result<()> {
        sqlx::query!("UPDATE copies SET change = change + 1 WHERE project = $1", project.key())
            .execute(change)
            .await?;
        Ok(())
    }

    /// Pushes each copy that waits, one after the other.
    ///
    /// # Errors
    ///
    /// The database does not answer. A push that fails is in the row of its copy.
    pub async fn push_copies(&self) -> Result<(), Failure> {
        let waiting = sqlx::query_as!(
            Waiting,
            r#"SELECT project AS "project: ProjectId", host AS "host: CopyHostColumn", repository, public_key, change AS "change!"
               FROM copies WHERE change > tried ORDER BY project, host"#,
        );
        for copy in waiting.fetch_all(&self.store.database).await? {
            let pushed =
                self.push_copy(&copy).await.unwrap_or_else(|failure| Err(causes(&*failure)));
            if let Err(why) = &pushed {
                let Waiting { project, host, .. } = &copy;
                eprintln!(
                    "aula-cloud error: the copy of {} on {}: {why}",
                    project.key(),
                    host.id()
                );
            }
            // The key says that it is the same copy: a person can remove it during the push, and make a new one.
            sqlx::query!(
                "UPDATE copies SET tried = $4, error = $5,
                   copied_at = CASE WHEN $5::TEXT IS NULL THEN now() ELSE copied_at END,
                   failed_at = CASE WHEN $5::TEXT IS NOT NULL THEN now() END
                 WHERE project = $1 AND host = $2 AND public_key = $3",
                copy.project.key(),
                copy.host.id(),
                copy.public_key,
                copy.change,
                pushed.err(),
            )
            .execute(&self.store.database)
            .await?;
        }
        Ok(())
    }

    /// Pushes all the refs of a project to a copy, or gives the output of git. A drop kills git and its ssh.
    async fn push_copy(&self, copy: &Waiting) -> Result<Result<(), String>, Failure> {
        let push =
            self.git.copy_push(&copy.project, copy.host, &self.copy_urls, &copy.repository)?;
        let push = push.ok_or("the project has no git repository on the server")?;
        let mut output = String::new();
        let mut keep = |line: &str| {
            // Git says it of each other ref of a push that one ref stops. Postgres keeps no NUL.
            if output.len() < MOST_OUTPUT && !line.ends_with("(atomic push failed)") {
                output.push_str(&line.replace('\0', ""));
                output.push('\n');
            }
        };
        let git = Group::start(&mut Command::from(push.git), &[]).await?;
        let (status, _) = git.end(&mut keep).await?;
        if status.success() {
            return Ok(Ok(()));
        }
        Ok(Err(if output.is_empty() { format!("git push: {status}") } else { output }))
    }
}
