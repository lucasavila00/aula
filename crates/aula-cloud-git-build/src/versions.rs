//! The published versions: Publish, and the rows of a version. Also the link ids that a build takes.

use aula_cloud_s2s_contract::{Publish, Version};
use aula_cloud_store::activity::{Action, Actor, Draft, record};
use aula_cloud_store::jobs::{BuildWork, JobKind};
use aula_cloud_store::projects::{self, ProjectId};
use aula_cloud_store::records::{self, ShownBuild, current, not_publishable, open_threads};
use aula_cloud_store::stored::{SITES, SiteFile, changes_line};
use aula_cloud_store::{Failure, random_bytes, time_of};
use aula_contract::Finding;
use aula_site::link_id::link_id;
use sqlx::{PgConnection, Result};

use crate::drafts::{By, Copied, person_with};
use crate::{ARCHIVED, GitBuild};

impl GitBuild {
    /// Publishes a draft at its head, with the name of the draft: a new version with its rows. It gives why it cannot
    /// ([`not_publishable`], or a refusal of git).
    pub(crate) async fn publish(&self, asked: Publish) -> Result<Result<(), String>, Failure> {
        let Publish { repository, draft, commit, base, email } = asked;
        let project = ProjectId::of(repository);
        let builds = self.store.builds_of(&project, commit.as_str()).await?;
        // The build of a commit that has no build that passed gives its reason below.
        let site = match current(&builds).and_then(|build| build.site.as_deref()) {
            Some(site) => Some(self.site(site).await?),
            None => None,
        };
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
        let site = site.ok_or_else(|| format!("the build of {commit} has no site"))?;
        let publish = aula_git_server::Publish {
            draft: &draft,
            commit: &commit,
            base: base.as_ref(),
            title: &row.name,
            published_by: &email,
            aula: &site.aula,
        };
        let published = self.git.publish(&project, &publish).await?;
        // Also after a refusal: an earlier publish can have lost its rows.
        let copied = self.copy_from_git(&mut change, &project, "main", By::Git).await?;
        change.commit().await?;
        if let Copied::Main(Err(why)) = copied {
            eprintln!("aula-cloud error: main of the project {} waits: {why}", project.key());
        }
        Ok(published.map(|_| ()))
    }

    /// The site file with the hash `hash`.
    async fn site(&self, hash: &str) -> Result<SiteFile, Failure> {
        let file = self.store.bucket.text(&format!("{SITES}/{hash}")).await?;
        Ok(serde_json::from_str(&file)?)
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
            match self.write_version(change, project, version).await? {
                Ok(written) => wrote |= written,
                Err(why) => return Ok(Err(why)),
            }
        }
        Ok(Ok(wrote))
    }

    /// Writes the row of `version`, and gives its commit of `main` the newest build of the draft that passed, because the two
    /// commits have the same tree: the project has its link ids already. It also closes the issues that the draft fixes.
    /// `false`: the commit has its build already. It gives why it cannot, and then it wrote nothing: the draft has no build
    /// that passed, or nobody has the email of the publisher.
    async fn write_version(
        &self,
        change: &mut PgConnection,
        project: &ProjectId,
        version: &Version,
    ) -> Result<Result<bool, String>, Failure> {
        let Version { number, source, commit: main, draft, published_by, .. } = version;
        let of_draft = Draft::of(&mut *change, project, draft).await?;
        let passed = sqlx::query!(
            r#"SELECT site AS "site!", result, warnings FROM builds JOIN jobs ON jobs.id = job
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
        let Some(person) = person_with(&mut *change, project, published_by).await? else {
            return Ok(Err(format!(
                "version {number} needs its publisher, and nobody has the email {published_by}: that person must sign in first",
            )));
        };
        let site = self.site(&passed.site).await?;
        let summary = match site_before(&mut *change, project, *number).await? {
            Some(before) => {
                let before = self.site(&before).await?;
                let changes = site.changes_from(Some(&before)).into_iter().map(|(_, state)| state);
                changes_line(&changes.collect::<Vec<_>>())
            }
            None => "The first version.".to_owned(),
        };
        let by = Actor::web(&person);
        let build = JobKind::Build(BuildWork {
            branch: "main".to_owned(),
            commit: main.clone(),
            subject: version.title.clone(),
        });
        let (main, platform) = (main.as_str(), by.column());
        // The caller has the lock of the project, so no other call writes the commit at the same time.
        let id = sqlx::query_scalar!(
            "INSERT INTO jobs (kind, project, makes, asked_by, platform, state, result, warnings, created_at, ended_at)
             SELECT 'build', $1, $2, $3, $4, 'passed', $5, $6, now(), now()
             WHERE NOT EXISTS (SELECT 1 FROM jobs WHERE makes = $2) RETURNING id",
            project.key(),
            build.makes(project),
            by.person.key(),
            platform,
            passed.result,
            passed.warnings,
        );
        let Some(id) = id.fetch_optional(&mut *change).await? else { return Ok(Ok(false)) };
        sqlx::query!(
            r#"INSERT INTO builds (job, branch, "commit", subject, n, site)
               VALUES ($1, 'main', $2, $3, 1, $4)"#,
            id,
            main,
            version.title,
            passed.site,
        )
        .execute(&mut *change)
        .await?;
        sqlx::query!(
            r#"INSERT INTO versions (project, number, "commit", draft, source, title, published_by, published_at, summary)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)"#,
            project.key(),
            i64::try_from(*number)?,
            main,
            draft,
            source.as_str(),
            version.title,
            by.person.key(),
            time_of(version.time),
            summary,
        )
        .execute(&mut *change)
        .await?;
        record(change, by, &Action::DraftPublished(of_draft)).await?;
        close_fixed(change, project, draft, main).await?;
        Ok(Ok(true))
    }
}

/// The hash of the site file of the version before the version `number`: the newest build that passed of its commit.
async fn site_before(
    change: &mut PgConnection,
    project: &ProjectId,
    number: usize,
) -> Result<Option<String>, Failure> {
    let before = sqlx::query_scalar!(
        r#"SELECT site AS "site!" FROM builds JOIN jobs ON jobs.id = job JOIN versions USING (project, "commit")
           WHERE project = $1 AND number = $2 AND state = 'passed' ORDER BY n DESC LIMIT 1"#,
        project.key(),
        i64::try_from(number)? - 1,
    );
    Ok(before.fetch_optional(change).await?)
}

/// Closes the open issues in the list of the draft that the commit `version` of `main` published.
async fn close_fixed(
    database: &mut PgConnection,
    project: &ProjectId,
    draft: &str,
    version: &str,
) -> Result<()> {
    sqlx::query!(
        "UPDATE issues SET closed_in = $3, closed_at = now()
         WHERE closed_at IS NULL AND archived_at IS NULL
           AND id IN (SELECT issue FROM fixes WHERE project = $1 AND branch = $2)",
        project.key(),
        draft,
        version,
    )
    .execute(database)
    .await?;
    Ok(())
}

/// Gives the project the link ids of the videos of the site `site`: in an organization, a link id is of the first project with a
/// build that passed with it, forever. It gives an error for each video whose link id is of another project of the organization: the
/// caller then drops what it wrote.
pub async fn take_link_ids(
    database: &mut PgConnection,
    project: &ProjectId,
    site: &SiteFile,
) -> Result<Result<(), Vec<Finding>>, Failure> {
    let ids: Vec<_> = site.videos.iter().map(|video| video.link_id.clone()).collect();
    // When another build ends at this moment with one of them, this waits for its end. All take them in one order, so two
    // builds never wait for each other.
    sqlx::query!(
        "INSERT INTO link_ids (org, link_id, project)
         SELECT org, link_id, id FROM projects, UNNEST($2::TEXT[]) AS link_id WHERE id = $1 ORDER BY link_id
         ON CONFLICT DO NOTHING",
        project.key(),
        &ids,
    )
    .execute(&mut *database)
    .await?;
    let taken = sqlx::query_scalar!(
        "SELECT link_id FROM link_ids
         WHERE org = (SELECT org FROM projects WHERE id = $2) AND link_id = ANY($1) AND project <> $2",
        &ids,
        project.key(),
    );
    let taken = taken.fetch_all(&mut *database).await?;
    let mut errors = Vec::new();
    for video in site.videos.iter().filter(|video| taken.contains(&video.link_id)) {
        let new = link_id(random_bytes()?);
        errors.push(Finding {
            video: Some(video.id.clone()),
            message: "another project of the organization has the linkId of this video".to_owned(),
            fix: Some(format!("write this line in its AulaVideo: linkId: \"{new}\",")),
            rule: Some("link-id-taken".to_owned()),
            ..Finding::default()
        });
    }
    Ok(if errors.is_empty() { Ok(()) } else { Err(errors) })
}
