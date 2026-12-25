//! The published versions: Publish, and the rows of a version.

use aula_cloud_contract::BuildState;
use aula_cloud_store::activity::{Action, Actor, Draft, record};
use aula_cloud_store::new_build::{Cause, Order};
use aula_cloud_store::people::PersonId;
use aula_cloud_store::projects::{Project, ProjectId, Unarchived};
use aula_cloud_store::records::{Build, current, newest};
use aula_cloud_store::stored::{BuildResult, End};
use aula_cloud_store::{Failure, secret, time_of};
use aula_diagnostic::plural;
use aula_git_server::{CommitId, Publish, Version};
use sqlx::{PgConnection, Result};

use super::GitBuild;

/// The draft that a person publishes.
pub struct Publishing<'a> {
    /// Its branch.
    pub draft: &'a str,
    /// The head that the person saw.
    pub commit: &'a CommitId,
    /// The commit of the version that the person saw as the published one. `None`: there was none.
    pub base: Option<&'a CommitId>,
    pub person: &'a PersonId,
    /// The email of the person: git keeps it.
    pub email: &'a str,
}

impl GitBuild {
    /// Publishes a draft at its head, with the name of the draft: a new version with its rows. It gives why it cannot.
    pub async fn publish(
        &self,
        project: &Unarchived<Project>,
        asked: &Publishing<'_>,
    ) -> Result<Result<(), String>, Failure> {
        let project = &project.id;
        let Publishing { draft, commit, base, person, email } = *asked;
        let aula = match self.built(project, commit).await? {
            Ok(aula) => aula,
            Err(why) => return Ok(Err(why)),
        };
        let title = self.store.branch_name(project, draft).await?;
        let publish =
            Publish { draft, commit, base, title: &title, published_by: email, aula: &aula };
        // A new thread has the same lock: it is counted here, or it finds a published draft. The next publish waits
        // until this version has its build.
        let _turn = self.threads.lock().await;
        let open = self.store.open_threads(project, draft).await?;
        if open > 0 {
            return Ok(Err(format!(
                "the draft has {}: close each one, then publish",
                plural(open, "open comment", "open comments")
            )));
        }
        let version = match self.git.publish(project, &publish).await? {
            Ok(version) => version,
            Err(why) => return Ok(Err(why)),
        };
        self.copy_to_main(project, &version, Actor::web(person), Cause::Moved).await??;
        Ok(Ok(()))
    }

    /// The version of aula of the build of a draft, or why the draft cannot be published.
    async fn built(
        &self,
        project: &ProjectId,
        commit: &CommitId,
    ) -> Result<Result<String, String>, Failure> {
        let builds = self.store.builds_of(project, commit.as_str()).await?;
        if let Some(build) = current(&builds) {
            let result = self.store.result(build).await?;
            return match result.and_then(|result| result.end.said()) {
                Some(said) => Ok(Ok(said.snapshot.aula)),
                None => {
                    Err(format!("the build {} passed, and has no result of it", build.id.key())
                        .into())
                }
            };
        }
        let why = match newest(&builds) {
            Some(Build { state: BuildState::Refused, error, .. }) => {
                let error = error.as_deref().unwrap_or_default();
                return Ok(Err(format!("the build of the draft was refused: {error}")));
            }
            Some(Build { state: BuildState::Stopped, .. }) => {
                "the build of the draft stopped: retry it, and publish the draft when its build passes"
            }
            Some(build) if !build.is_active() => {
                "the build of the draft failed: publish the draft when a new push fixes its errors"
            }
            _ => "the build of the draft has not ended: publish the draft when its build passes",
        };
        Ok(Err(why.to_owned()))
    }

    /// Does what follows a publish: writes the row of `version`, and gives its commit of `main` the build of the draft that it
    /// published, because the two commits have the same tree. The same transaction closes the comments that the draft fixes,
    /// and makes the keys of the videos. It gives whether it did it, or why it cannot. A second call, also at the same time,
    /// does nothing.
    pub async fn copy_to_main(
        &self,
        project: &ProjectId,
        version: &Version,
        by: Actor<'_>,
        cause: Cause,
    ) -> Result<Result<bool, String>, Failure> {
        let Version { source, commit: main, draft, .. } = version;
        let builds = self.store.builds_of(project, source.as_str()).await?;
        let Some(build) = current(&builds) else {
            let name = self.store.branch_name(project, draft).await?;
            return Ok(Err(format!(
                "version {} needs the build of its draft \"{name}\", and no build of the draft is there: retry the build of the draft first",
                version.number,
            )));
        };
        let result = self.store.result(build).await?;
        let result = result.ok_or_else(|| format!("the build {} has no result", build.id.key()))?;
        let id = Order {
            project: project.clone(),
            branch: "main".to_owned(),
            commit: main.clone(),
            n: 1,
        }
        .id();
        let result = BuildResult { steps: Vec::new(), ..result };
        let End::Passed { site, .. } = &result.end else {
            return Err(format!("the result of {} did not pass", build.id.key()).into());
        };
        let warnings = i64::try_from(result.warnings.len())?;
        let (main, platform) = (main.as_str(), by.column());
        let mut change = self.store.database.begin().await?;
        let inserted = sqlx::query!(
            r#"INSERT INTO builds (id, project, branch, "commit", n, state, site, warnings, result, pushed_by, platform, subject, created_at, ended_at)
               VALUES ($1, $2, 'main', $3, 1, 'passed', $4, $5, $6::TEXT::JSON, $7, $8, $9, now(), now()) ON CONFLICT DO NOTHING"#,
            id.key(),
            project.key(),
            main,
            site,
            warnings,
            serde_json::to_string(&result)?,
            by.person.key(),
            platform,
            version.title,
        )
        .execute(&mut *change)
        .await?;
        if inserted.rows_affected() == 0 {
            return Ok(Ok(false));
        }
        sqlx::query!(
            r#"INSERT INTO versions (project, number, "commit", draft, source, site, title, published_by, published_at)
               VALUES ($1, $2, $3, $4, $5, $6, $7,
                 (SELECT id FROM people WHERE email = $8 ORDER BY created_at DESC LIMIT 1), $9)"#,
            project.key(),
            i64::try_from(version.number)?,
            main,
            draft,
            source.as_str(),
            site,
            version.title,
            version.published_by,
            time_of(version.time),
        )
        .execute(&mut *change)
        .await?;
        let action = match cause {
            Cause::Created | Cause::Moved => {
                Action::DraftPublished(Draft::of(&mut *change, project, draft).await?)
            }
            Cause::Retried => Action::BuildRetried(Draft::of(&mut *change, project, "main").await?),
        };
        record(&mut change, by, &action).await?;
        close_fixed(&mut change, project, draft, main).await?;
        make_keys(&mut change, project, &result.end).await?;
        change.commit().await?;
        Ok(Ok(true))
    }
}

/// Closes the open comments in the list of the draft that the commit `version` of `main` published.
pub async fn close_fixed(
    database: &mut PgConnection,
    project: &ProjectId,
    draft: &str,
    version: &str,
) -> Result<()> {
    sqlx::query!(
        "UPDATE comments SET closed_in = $3, closed_at = now()
         WHERE closed_at IS NULL AND archived_at IS NULL
           AND id IN (SELECT comment FROM fixes WHERE project = $1 AND branch = $2)",
        project.key(),
        draft,
        version,
    )
    .execute(database)
    .await?;
    Ok(())
}

/// Makes the key of each video of a version that has none yet. `end` is the end of the build of the version. The
/// transaction that publishes the version calls it, so each published video has a key, and it never changes. A key
/// opens nothing while the project is private.
pub async fn make_keys(
    database: &mut PgConnection,
    project: &ProjectId,
    end: &End,
) -> Result<(), Failure> {
    let End::Passed { videos, .. } = end else { return Ok(()) };
    for video in videos {
        let key = secret::<16>()?;
        sqlx::query!(
            "INSERT INTO video_keys (project, video, key) VALUES ($1, $2, $3)
             ON CONFLICT (project, video) DO NOTHING",
            project.key(),
            video,
            key,
        )
        .execute(&mut *database)
        .await?;
    }
    Ok(())
}
