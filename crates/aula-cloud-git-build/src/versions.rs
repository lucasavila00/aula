//! The published versions: Publish, and the rows of a version.

use aula_cloud_contract::BuildState;
use aula_cloud_s2s_contract::{Publish, Version};
use aula_cloud_store::activity::{Action, Actor, Draft, record};
use aula_cloud_store::new_build::{Cause, Order};
use aula_cloud_store::people::PersonId;
use aula_cloud_store::projects::{self, ProjectId};
use aula_cloud_store::records::{Build, ShownBuild, current, open_threads};
use aula_cloud_store::stored::{BuildResult, End};
use aula_cloud_store::{Failure, secret, time_of};
use aula_diagnostic::plural;
use sqlx::{PgConnection, Result};

use crate::{ARCHIVED, GitBuild};

impl GitBuild {
    /// Publishes a draft at its head, with the name of the draft: a new version with its rows. It gives why it cannot.
    pub(crate) async fn publish(&self, asked: Publish) -> Result<Result<(), String>, Failure> {
        let Publish { repository, draft, commit, base, person, email } = asked;
        let (project, person) = (ProjectId::of(repository), PersonId::of(person));
        let builds = self.store.builds_of(&project, commit.as_str()).await?;
        if let Some(why) = not_passed(ShownBuild::of(&builds)) {
            return Ok(Err(why));
        }
        let result = self.passed(&builds).await?;
        let result = result.ok_or_else(|| format!("the build of {commit} has no result"))?;
        let End::Passed { site } = &result.end else {
            return Err(format!("the result of the build of {commit} did not pass").into());
        };
        let aula =
            sqlx::query_scalar!("SELECT aula FROM site_videos WHERE site = $1 LIMIT 1", site);
        let aula = aula.fetch_one(&self.store.database).await?;
        let title = self.store.branch_name(&project, &draft).await?;
        let publish = aula_git_server::Publish {
            draft: &draft,
            commit: &commit,
            base: base.as_ref(),
            title: &title,
            published_by: &email,
            aula: &aula,
        };
        let mut change = self.store.database.begin().await?;
        // A new message of a thread takes the same lock: it is counted here, or it finds a published draft. The next
        // publish waits until this version has its rows.
        if projects::lock(&mut change, &project).await?.is_none() {
            return Ok(Err(ARCHIVED.to_owned()));
        }
        let open = open_threads(&mut *change, &project, &draft).await?;
        if open > 0 {
            return Ok(Err(format!(
                "the draft has {}: close each one, then publish",
                plural(open, "open comment", "open comments")
            )));
        }
        let version = match self.git.publish(&project, &publish).await? {
            Ok(version) => version,
            Err(why) => return Ok(Err(why)),
        };
        let by = Actor::web(&person);
        write_version(&mut change, &project, &version, result, by, Cause::Moved).await?;
        change.commit().await?;
        Ok(Ok(()))
    }

    /// The result of the build that a commit has now, when it passed. `builds` are those of the commit.
    async fn passed(&self, builds: &[Build]) -> Result<Option<BuildResult>, Failure> {
        let Some(build) = current(builds) else { return Ok(None) };
        let result = self.store.result(build).await?;
        Ok(Some(result.ok_or_else(|| format!("the build {} has no result", build.id.key()))?))
    }

    /// Does what follows a publish that lost its rows: `write_version`. It gives whether it did it, or why it cannot. A
    /// second call, also at the same time, does nothing.
    pub(crate) async fn copy_to_main(
        &self,
        project: &ProjectId,
        version: &Version,
        by: Actor<'_>,
        cause: Cause,
    ) -> Result<Result<bool, String>, Failure> {
        let builds = self.store.builds_of(project, version.source.as_str()).await?;
        let Some(result) = self.passed(&builds).await? else {
            let name = self.store.branch_name(project, &version.draft).await?;
            return Ok(Err(format!(
                "version {} needs the build of its draft \"{name}\", and no build of the draft is there: retry the build of the draft first",
                version.number,
            )));
        };
        let mut change = self.store.database.begin().await?;
        let written = write_version(&mut change, project, version, result, by, cause).await?;
        change.commit().await?;
        Ok(Ok(written))
    }
}

/// Why the draft whose head shows the build `shown` cannot be published. `None`: the build passed.
fn not_passed(shown: ShownBuild<'_>) -> Option<String> {
    let why = match shown {
        ShownBuild::Passed(_) => return None,
        ShownBuild::None => {
            "the draft has no build: retry it, and publish the draft when its build passes"
        }
        ShownBuild::Active(_) => {
            "the build of the draft has not ended: publish the draft when its build passes"
        }
        ShownBuild::Ended(Build { state: BuildState::Refused, error, .. }) => {
            let error = error.as_deref().unwrap_or_default();
            return Some(format!("the build of the draft was refused: {error}"));
        }
        ShownBuild::Ended(Build { state: BuildState::Stopped, .. }) => {
            "the build of the draft stopped: retry it, and publish the draft when its build passes"
        }
        ShownBuild::Ended(_) => {
            "the build of the draft failed: publish the draft when a new push fixes its errors"
        }
    };
    Some(why.to_owned())
}

/// Writes the row of `version`, and gives its commit of `main` the build of the draft that it published, with the result
/// `result`, because the two commits have the same tree. It also closes the comments that the draft fixes, and makes the
/// keys of the videos. `false`: the version has its rows already.
async fn write_version(
    change: &mut PgConnection,
    project: &ProjectId,
    version: &Version,
    result: BuildResult,
    by: Actor<'_>,
    cause: Cause,
) -> Result<bool, Failure> {
    let Version { source, commit: main, draft, .. } = version;
    let id =
        Order { project: project.clone(), branch: "main".to_owned(), commit: main.clone(), n: 1 }
            .id();
    let result = BuildResult { steps: Vec::new(), ..result };
    let End::Passed { site } = &result.end else {
        return Err(format!("the result of the build of {source} did not pass").into());
    };
    let warnings = i64::try_from(result.warnings.len())?;
    let (main, platform) = (main.as_str(), by.column());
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
        return Ok(false);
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
    record(change, by, &action).await?;
    close_fixed(change, project, draft, main).await?;
    make_keys(change, project, site).await?;
    Ok(true)
}

/// Closes the open comments in the list of the draft that the commit `version` of `main` published.
async fn close_fixed(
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

/// Makes the key of each video of a version that has none yet. `site` is the site of the version. The
/// transaction that publishes the version calls it, so each published video has a key, and it never changes. While
/// the project is private, a key opens its video only for a person who is signed in.
pub async fn make_keys(
    database: &mut PgConnection,
    project: &ProjectId,
    site: &str,
) -> Result<(), Failure> {
    let videos = sqlx::query_scalar!("SELECT video FROM site_videos WHERE site = $1", site);
    for video in videos.fetch_all(&mut *database).await? {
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
