//! The published versions: Publish, and the rows of a version.

use aula_cloud_s2s_contract::{Publish, Version};
use aula_cloud_store::activity::{Action, Actor, Draft, record};
use aula_cloud_store::new_build::{Cause, Order};
use aula_cloud_store::people::PersonId;
use aula_cloud_store::projects::{self, ProjectId};
use aula_cloud_store::records::{self, Build, ShownBuild, current, not_publishable, open_threads};
use aula_cloud_store::stored::{BuildResult, End};
use aula_cloud_store::{Failure, random_bytes, time_of};
use aula_site::link_id::link_id;
use sqlx::{PgConnection, Result};

use crate::{ARCHIVED, GitBuild};

impl GitBuild {
    /// Publishes a draft at its head, with the name of the draft: a new version with its rows. It gives why it cannot
    /// ([`not_publishable`], [`take_link_ids`], or a refusal of git).
    pub(crate) async fn publish(&self, asked: Publish) -> Result<Result<(), String>, Failure> {
        let Publish { repository, draft, commit, base, person, email } = asked;
        let (project, person) = (ProjectId::of(repository), PersonId::of(person));
        let builds = self.store.builds_of(&project, commit.as_str()).await?;
        let result = self.passed(&builds).await?;
        let mut change = self.store.database.begin().await?;
        // A new message of a thread takes the same lock: it is counted here, or it finds a published draft. The next
        // publish waits until this version has its rows.
        if projects::lock(&mut change, &project).await?.is_none() {
            return Ok(Err(ARCHIVED.to_owned()));
        }
        let Some(row) = records::draft(&mut *change, &project, &draft).await? else {
            return Ok(Err("the project has no such draft".to_owned()));
        };
        let open = open_threads(&mut *change, &project, &draft).await?;
        if let Some(why) = not_publishable(&row, ShownBuild::of(&builds), open) {
            return Ok(Err(why));
        }
        let result = result.ok_or_else(|| format!("the build of {commit} has no result"))?;
        let End::Passed { site } = &result.end else {
            return Err(format!("the result of the build of {commit} did not pass").into());
        };
        // A refusal of git drops the transaction, and these rows with it.
        if let Err(why) = take_link_ids(&mut change, &project, site).await? {
            return Ok(Err(why));
        }
        let aula =
            sqlx::query_scalar!("SELECT aula FROM site_videos WHERE site = $1 LIMIT 1", site);
        let aula = aula.fetch_one(&mut *change).await?;
        let publish = aula_git_server::Publish {
            draft: &draft,
            commit: &commit,
            base: base.as_ref(),
            title: &row.name,
            published_by: &email,
            aula: &aula,
        };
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
        let End::Passed { site } = &result.end else {
            return Err(
                format!("the result of the build of {} did not pass", version.source).into()
            );
        };
        let mut change = self.store.database.begin().await?;
        if let Err(why) = take_link_ids(&mut change, project, site).await? {
            return Ok(Err(why));
        }
        let written = write_version(&mut change, project, version, result, by, cause).await?;
        change.commit().await?;
        Ok(Ok(written))
    }
}

/// Writes the row of `version`, and gives its commit of `main` the build of the draft that it published, with the result
/// `result`, because the two commits have the same tree. It also closes the comments that the draft fixes. `false`: the version has its rows already.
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

/// Gives the project the link ids of the videos of the site `site`: a link id is of the first project that publishes it,
/// forever. It gives why it cannot: another project has one of them.
pub async fn take_link_ids(
    database: &mut PgConnection,
    project: &ProjectId,
    site: &str,
) -> Result<Result<(), String>, Failure> {
    // In one order, so two publishes do not wait for each other.
    sqlx::query!(
        "INSERT INTO link_ids (link_id, project)
         SELECT link_id, $1 FROM site_videos WHERE site = $2 ORDER BY link_id
         ON CONFLICT DO NOTHING",
        project.key(),
        site,
    )
    .execute(&mut *database)
    .await?;
    let taken = sqlx::query_scalar!(
        "SELECT v.video FROM site_videos v JOIN link_ids USING (link_id)
         WHERE v.site = $1 AND link_ids.project <> $2 ORDER BY v.place LIMIT 1",
        site,
        project.key(),
    );
    let Some(video) = taken.fetch_optional(&mut *database).await? else { return Ok(Ok(())) };
    let new = link_id(random_bytes()?);
    Ok(Err(format!(
        "another project has the linkId of the video {video}. Write a new one in its AulaVideo: linkId: \"{new}\","
    )))
}
