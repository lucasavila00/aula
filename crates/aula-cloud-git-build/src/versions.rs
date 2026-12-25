//! The published versions: Publish, and the rows of a version.

use aula_cloud_s2s_contract::{Publish, Version};
use aula_cloud_store::activity::{Action, Actor, Draft, record};
use aula_cloud_store::new_build::Order;
use aula_cloud_store::projects::{self, ProjectId};
use aula_cloud_store::records::{self, ShownBuild, current, not_publishable, open_threads};
use aula_cloud_store::stored::BuildResult;
use aula_cloud_store::{Failure, random_bytes, time_of};
use aula_site::link_id::link_id;
use sqlx::types::Json;
use sqlx::{Connection as _, PgConnection, Result};

use crate::drafts::{By, person_with};
use crate::{ARCHIVED, GitBuild};

impl GitBuild {
    /// Publishes a draft at its head, with the name of the draft: a new version with its rows. It gives why it cannot
    /// ([`not_publishable`], [`take_link_ids`], or a refusal of git).
    pub(crate) async fn publish(&self, asked: Publish) -> Result<Result<(), String>, Failure> {
        let Publish { repository, draft, commit, base, email } = asked;
        let project = ProjectId::of(repository);
        let builds = self.store.builds_of(&project, commit.as_str()).await?;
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
        let site = current(&builds).and_then(|build| build.site.as_deref());
        let site = site.ok_or_else(|| format!("the build of {commit} has no site"))?;
        // Git does not move when another project has a link id.
        let mut links = change.begin().await?;
        if let Err(why) = take_link_ids(&mut links, &project, site).await? {
            return Ok(Err(why));
        }
        let aula =
            sqlx::query_scalar!("SELECT aula FROM site_videos WHERE site = $1 LIMIT 1", site);
        let aula = aula.fetch_one(&mut *links).await?;
        let publish = aula_git_server::Publish {
            draft: &draft,
            commit: &commit,
            base: base.as_ref(),
            title: &row.name,
            published_by: &email,
            aula: &aula,
        };
        let published = self.git.publish(&project, &publish).await?;
        // A draft that git refuses takes no link id.
        match &published {
            Ok(_) => links.commit().await?,
            Err(_) => links.rollback().await?,
        }
        // Also after a refusal: an earlier publish can have lost its rows.
        self.copy_from_git(&mut change, &project, "main", By::Git).await?;
        change.commit().await?;
        Ok(published.map(|_| ()))
    }

    /// Writes the rows of each version of git that has none, oldest first, and stops at the first one that it cannot
    /// write: the rows are always the first versions. It gives whether it wrote one, or why that one waits.
    pub(crate) async fn copy_versions(
        &self,
        change: &mut PgConnection,
        project: &ProjectId,
    ) -> Result<Result<bool, String>, Failure> {
        let newest = records::latest(&mut *change, project).await?;
        let known = usize::try_from(newest.map_or(0, |version| version.number))?;
        let mut wrote = false;
        for version in self.git.versions(project).await?.iter().rev().skip(known) {
            let mut rows = change.begin().await?;
            match write_version(&mut rows, project, version).await? {
                Ok(written) => {
                    rows.commit().await?;
                    wrote |= written;
                }
                Err(why) => {
                    // It can have taken some link ids.
                    rows.rollback().await?;
                    eprintln!(
                        "aula-cloud error: the commit {} of the project {} has no rows: {why}",
                        version.commit,
                        project.key(),
                    );
                    return Ok(Err(why));
                }
            }
        }
        Ok(Ok(wrote))
    }
}

/// Writes the row of `version`, and gives its commit of `main` the newest build of the draft that passed, because the two
/// commits have the same tree. It also takes the link ids and closes the comments that the draft fixes. `false`: the commit
/// has its build already. It gives why it cannot: the draft has no build that passed, nobody has the email of the publisher,
/// or [`take_link_ids`]. The caller then drops what it wrote.
async fn write_version(
    change: &mut PgConnection,
    project: &ProjectId,
    version: &Version,
) -> Result<Result<bool, String>, Failure> {
    let Version { number, source, commit: main, draft, published_by, .. } = version;
    let of_draft = Draft::of(&mut *change, project, draft).await?;
    let passed = sqlx::query!(
        r#"SELECT site AS "site!", result AS "result!: Json<BuildResult>" FROM builds
           WHERE project = $1 AND "commit" = $2 AND state = 'passed' ORDER BY n DESC LIMIT 1"#,
        project.key(),
        source.as_str(),
    );
    let Some(passed) = passed.fetch_optional(&mut *change).await? else {
        return Ok(Err(format!(
            "version {number} needs the build of its draft \"{}\", and no build of the draft is there: retry the build of the draft first",
            of_draft.draft_name,
        )));
    };
    let Some(person) = person_with(&mut *change, published_by).await? else {
        return Ok(Err(format!(
            "version {number} needs its publisher, and nobody has the email {published_by}: that person must sign in first",
        )));
    };
    let site = &passed.site;
    if let Err(why) = take_link_ids(change, project, site).await? {
        return Ok(Err(why));
    }
    let by = Actor::web(&person);
    let id =
        Order { project: project.clone(), branch: "main".to_owned(), commit: main.clone(), n: 1 }
            .id();
    let result = BuildResult { steps: Vec::new(), ..passed.result.0 };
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
        return Ok(Ok(false));
    }
    sqlx::query!(
        r#"INSERT INTO versions (project, number, "commit", draft, source, site, title, published_by, published_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)"#,
        project.key(),
        i64::try_from(*number)?,
        main,
        draft,
        source.as_str(),
        site,
        version.title,
        by.person.key(),
        time_of(version.time),
    )
    .execute(&mut *change)
    .await?;
    record(change, by, &Action::DraftPublished(of_draft)).await?;
    close_fixed(change, project, draft, main).await?;
    Ok(Ok(true))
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
