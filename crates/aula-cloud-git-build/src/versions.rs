//! The published versions: Publish, and the rows of a version. Also the link ids that a build takes.

use std::collections::BTreeMap;

use aula_cloud_s2s_contract::{Publish, Version};
use aula_cloud_store::activity::{Action, Actor, Draft, record};
use aula_cloud_store::projects::{self, ProjectId};
use aula_cloud_store::records::{self, ShownBuild, current, not_publishable, open_threads};
use aula_cloud_store::stored::{NotComplete, SITES, SiteFile, changes_line, not_complete};
use aula_cloud_store::{Failure, random_bytes, time_of};
use aula_contract::{ChangeState, Finding, TEXTS};
use aula_site::link_id;
use futures_util::{StreamExt as _, TryStreamExt as _, stream};
use sqlx::{PgConnection, Result};

use crate::drafts::{By, Copied, person_with};
use crate::{ARCHIVED, GitBuild};

/// How many text files a publish reads at the same time.
const AT_ONCE: usize = 16;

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
        // Git refuses the draft when another version comes after this.
        let not_complete = match &site {
            Some(site) => self.not_complete(&project, site).await?,
            None => Vec::new(),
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
        // Git refuses a draft that does not have the newest version: the database can have lost the row of that version.
        if let Some(why) = not_publishable(&row, None, ShownBuild::of(&builds), &not_complete, open)
        {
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

    /// The videos that `site` adds to the newest version of `project` or changes, and that are not complete.
    async fn not_complete(
        &self,
        project: &ProjectId,
        site: &SiteFile,
    ) -> Result<Vec<NotComplete>, Failure> {
        let newest = records::published(&self.store.database, project).await?;
        let newest = match newest.and_then(|build| build.site) {
            Some(newest) => Some(self.site(&newest).await?),
            None => None,
        };
        let new = |(_, state): &(_, ChangeState)| {
            matches!(state, ChangeState::New | ChangeState::Changed)
        };
        let videos = site.changes_from(newest.as_ref()).into_iter().filter(new);
        let texts = videos.map(async |(video, _)| {
            let text = self.store.bucket.kept(TEXTS, &video.text).await?;
            Ok::<_, Failure>((video.id.clone(), text))
        });
        let texts: Vec<_> = texts.collect();
        let texts: BTreeMap<_, _> =
            stream::iter(texts).buffer_unordered(AT_ONCE).try_collect().await?;
        Ok(not_complete(site, &texts, newest.as_ref()))
    }

    /// The site file with the hash `hash`.
    async fn site(&self, hash: &str) -> Result<SiteFile, Failure> {
        self.store.bucket.kept(SITES, hash).await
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

    /// Writes the row of `version`. Its commit of `main` has the files of the head of the draft, so it has the build of that head
    /// too. It also closes the issues that the draft fixes. `false`: the version has its row. It gives why it cannot, and then it
    /// wrote nothing: the build of the draft has no site, or nobody has the email of the publisher.
    async fn write_version(
        &self,
        change: &mut PgConnection,
        project: &ProjectId,
        version: &Version,
    ) -> Result<Result<bool, String>, Failure> {
        let Version { number, source, commit: main, draft, published_by, .. } = version;
        let of_draft = Draft::of(&mut *change, project, draft).await?;
        let site = sqlx::query_scalar!(
            r#"SELECT site AS "site!" FROM builds JOIN tasks ON tasks.id = task
               WHERE project = $1 AND "commit" = $2 AND site IS NOT NULL"#,
            project.key(),
            source.as_str(),
        );
        let Some(site) = site.fetch_optional(&mut *change).await? else {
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
        let site = self.site(&site).await?;
        let summary = match site_before(&mut *change, project, *number).await? {
            Some(before) => {
                let before = self.site(&before).await?;
                let changes = site.changes_from(Some(&before)).into_iter().map(|(_, state)| state);
                changes_line(&changes.collect::<Vec<_>>())
            }
            None => "The first version.".to_owned(),
        };
        let by = Actor::web(&person);
        // The caller has the lock of the project, so no other call writes the version at the same time.
        sqlx::query!(
            r#"INSERT INTO versions (project, number, "commit", draft, source, title, published_by, published_at, summary)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)"#,
            project.key(),
            i64::try_from(*number)?,
            main.as_str(),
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
        close_fixed(change, project, draft, main.as_str()).await?;
        Ok(Ok(true))
    }
}

/// The hash of the site file of the version before the version `number`.
async fn site_before(
    change: &mut PgConnection,
    project: &ProjectId,
    number: usize,
) -> Result<Option<String>, Failure> {
    let before = sqlx::query_scalar!(
        r#"SELECT site AS "site!" FROM builds JOIN tasks ON tasks.id = task
             JOIN versions ON versions.project = tasks.project AND versions.source = builds."commit"
           WHERE tasks.project = $1 AND number = $2 AND site IS NOT NULL"#,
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
        errors.push(Finding {
            video: Some(video.id.clone()),
            message: "another project of the organization has the linkId of this video".to_owned(),
            fix: Some(link_id::fix(&video.id, random_bytes()?)),
            rule: Some("link-id-taken".to_owned()),
            ..Finding::default()
        });
    }
    Ok(if errors.is_empty() { Ok(()) } else { Err(errors) })
}
