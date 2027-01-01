//! The published versions: Publish, and the rows of a version. Also the link ids that a build takes and that a publish deletes.

use std::collections::BTreeMap;

use aula_cloud_git::Version;
use aula_cloud_rules::Action;
use aula_cloud_rules::publish::{DraftRefusal, PublishFacts, not_publishable};
use aula_cloud_rules::s2s::Publish;
use aula_cloud_rules::sites::{ChangeCounts, SiteFile};
use aula_cloud_store::activity::{Actor, draft_of, record};
use aula_cloud_store::projects::{self, ProjectId};
use aula_cloud_store::records::{self, ShownBuild, current_site, open_comments};
use aula_cloud_store::stored::SITES;
use aula_cloud_store::{Failure, random_bytes, time_of};
use aula_contract::Finding;
use aula_contract::link_id;
use sqlx::types::Json;
use sqlx::{PgConnection, Result};

use crate::GitBuild;
use crate::drafts::person_with;

impl GitBuild {
    /// Publishes a draft at its head, with the name of the draft: a new version with its rows. It gives why it cannot
    /// ([`not_publishable`], or a refusal of git).
    pub(crate) async fn publish(
        &self,
        asked: Publish,
    ) -> Result<Result<(), DraftRefusal>, Failure> {
        let Publish { repository, draft, commit, email } = asked;
        let project = ProjectId::of(repository);
        let builds = self.store.builds_of(&project, commit.as_str()).await?;
        // The build of a commit that has no build that passed gives its reason below.
        let site = match current_site(&builds) {
            Some(site) => Some(self.site(site).await?),
            None => None,
        };
        let mut change = self.store.database.begin().await?;
        // A new comment takes the same lock: it is counted here, or it finds a published draft. The next
        // publish waits until this version has its rows.
        projects::lock(&mut change, &project).await?;
        let Some(row) = records::draft(&mut *change, &project, &draft).await? else {
            return Ok(Err(DraftRefusal::NoDraft));
        };
        let facts = PublishFacts {
            version: row.version.as_ref().map(|(number, _)| *number),
            is_closed: row.closed.is_some(),
            build: ShownBuild::of(&builds).state(),
            // Git refuses a draft that does not have the newest version: the database can have lost the row of that version.
            missing: None,
            open_comments: open_comments(&mut *change, &project, &draft).await?,
        };
        if let Some(why) = not_publishable(&facts) {
            return Ok(Err(why));
        }
        let site = site.ok_or_else(|| format!("the build of {commit} has no site"))?;
        // While a draft is closed, another publish can delete its link ids, and another project can take them. A push that opens
        // it again at a commit with a build starts no build, which finds that.
        let taken = taken_link_ids(&mut change, &project, &site).await?;
        if !taken.is_empty() {
            let errors: Vec<_> = taken.iter().map(Finding::to_string).collect();
            return Ok(Err(DraftRefusal::LinkIdTaken { errors: errors.join("\n") }));
        }
        // An error of the bucket comes before git changes.
        let drafts = self.link_ids_of_drafts(&mut change, &project).await?;
        let publish = aula_cloud_git::NewVersion {
            draft: &draft,
            commit: &commit,
            title: &row.name,
            published_by: &email,
            aula: &site.aula,
        };
        let published = self.git.publish(&project, &publish).await?;
        // Also after a refusal: an earlier publish can have lost its rows.
        let copied = self.copy_versions(&mut change, &project, drafts).await?;
        change.commit().await?;
        match copied {
            Ok(true) => self.add_version_to_drafts(&project).await,
            Err(why) => {
                eprintln!("aula-cloud error: main of the project {} waits: {why}", project.key());
            }
            Ok(false) => {}
        }
        Ok(published)
    }

    /// The site file with the hash `hash`.
    pub(crate) async fn site(&self, hash: &str) -> Result<SiteFile, Failure> {
        self.store.bucket.kept(SITES, hash).await
    }

    /// Writes the rows of each version of git that has none, oldest first, and stops at the first one that it cannot
    /// write: the rows are always the first versions. It gives whether it wrote one, or why that one waits. `drafts` has the
    /// link ids of the open drafts ([`GitBuild::link_ids_of_drafts`]).
    pub(crate) async fn copy_versions(
        &self,
        change: &mut PgConnection,
        project: &ProjectId,
        mut drafts: DraftLinkIds,
    ) -> Result<Result<bool, String>, Failure> {
        let newest = records::latest(&mut *change, project).await?;
        let known = usize::try_from(newest.map_or(0, |version| version.number))?;
        let mut wrote = false;
        let mut waits = None;
        for version in self.git.versions(project).await?.iter().rev().skip(known) {
            match self.write_version(change, project, version, &mut drafts).await? {
                Ok(written) => wrote |= written,
                Err(why) => {
                    waits = Some(why);
                    break;
                }
            }
        }
        if wrote {
            self.count_change(change, project).await?;
        }
        Ok(waits.map_or(Ok(wrote), Err))
    }

    /// Writes the row of `version`. Its commit of `main` has the files of the head of the draft, so it has the build of that head
    /// too. It also closes the issues that the draft fixes, takes the link ids of the version, and deletes each link id of the
    /// project that neither the version nor one of the open drafts `drafts` has. `false`: the version has its row. It gives why
    /// it cannot, and then it wrote nothing: the build of the draft has no site, nobody has the email of the publisher, or
    /// another project has one of the link ids.
    async fn write_version(
        &self,
        change: &mut PgConnection,
        project: &ProjectId,
        version: &Version,
        drafts: &mut DraftLinkIds,
    ) -> Result<Result<bool, String>, Failure> {
        let Version { number, source, commit: main, draft, published_by, .. } = version;
        let of_draft = draft_of(&mut *change, project, draft).await?;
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
        if let Err(taken) = take_link_ids(&mut *change, project, &site).await? {
            let videos: Vec<_> = taken.into_iter().filter_map(|one| one.video).collect();
            return Ok(Err(format!(
                "version {number} needs the linkId of each of its videos, and another project of the organization has that of {}: publish that project without it first",
                videos.join(", "),
            )));
        }
        let changes = match site_before(&mut *change, project, *number).await? {
            Some(before) => {
                let before = self.site(&before).await?;
                Some(Json(site.changes_from(Some(&before)).counts()))
            }
            None => None,
        };
        let by = Actor::web(&person);
        // The caller has the lock of the project, so no other call writes the version at the same time.
        sqlx::query!(
            r#"INSERT INTO versions (project, number, "commit", draft, source, title, published_by, published_at, changes)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)"#,
            project.key(),
            i64::try_from(*number)?,
            main.as_str(),
            draft,
            source.as_str(),
            version.title,
            by.person.key(),
            time_of(version.time),
            changes as Option<Json<ChangeCounts>>,
        )
        .execute(&mut *change)
        .await?;
        // The draft is this version now.
        drafts.remove(draft);
        let used: Vec<_> =
            link_ids_of(&site).into_iter().chain(drafts.values().flatten().cloned()).collect();
        sqlx::query!(
            "DELETE FROM link_ids WHERE project = $1 AND link_id <> ALL($2)",
            project.key(),
            &used,
        )
        .execute(&mut *change)
        .await?;
        record(change, by, &Action::DraftPublished(of_draft)).await?;
        close_fixed(change, project, draft, main.as_str()).await?;
        Ok(Ok(true))
    }

    /// The link ids of the newest build that passed of each open draft of the project.
    pub(crate) async fn link_ids_of_drafts(
        &self,
        change: &mut PgConnection,
        project: &ProjectId,
    ) -> Result<DraftLinkIds, Failure> {
        // A build that ends now writes its link ids and its site before this reads the sites, or after the transaction.
        lock_link_ids(change, project).await?;
        let rows = sqlx::query!(
            r#"SELECT DISTINCT ON (drafts.branch) drafts.branch, site AS "site!"
               FROM drafts JOIN revisions ON revisions.project = drafts.project AND revisions.branch = drafts.branch
                 JOIN tasks ON tasks.project = drafts.project
                 JOIN builds ON builds.task = tasks.id AND builds."commit" = revisions."commit"
               WHERE drafts.project = $1 AND closed_at IS NULL AND site IS NOT NULL
                 AND NOT EXISTS (SELECT FROM versions WHERE versions.project = $1 AND draft = drafts.branch)
               ORDER BY drafts.branch, revisions.number DESC"#,
            project.key(),
        );
        let mut drafts = DraftLinkIds::new();
        for row in rows.fetch_all(change).await? {
            drafts.insert(row.branch, link_ids_of(&self.site(&row.site).await?));
        }
        Ok(drafts)
    }
}

/// The link ids that each open draft uses, by its branch.
pub(crate) type DraftLinkIds = BTreeMap<String, Vec<String>>;

/// The link id of each video of `site`.
fn link_ids_of(site: &SiteFile) -> Vec<String> {
    site.videos.iter().map(|video| video.link_id.clone()).collect()
}

/// Locks the link ids of the organization of `project` until the end of the transaction. A caller that locks the project too does
/// it before.
async fn lock_link_ids(change: &mut PgConnection, project: &ProjectId) -> Result<()> {
    // `NO KEY`: a new row that names the organization does not wait.
    sqlx::query!(
        "SELECT orgs.id FROM orgs JOIN projects ON projects.org = orgs.id WHERE projects.id = $1
         FOR NO KEY UPDATE OF orgs",
        project.key(),
    )
    .fetch_one(change)
    .await?;
    Ok(())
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

/// An error for each video of the site `site` whose link id is of another project of the organization. No other build takes one of
/// them until the end of the transaction.
async fn taken_link_ids(
    database: &mut PgConnection,
    project: &ProjectId,
    site: &SiteFile,
) -> Result<Vec<Finding>, Failure> {
    lock_link_ids(database, project).await?;
    let taken = sqlx::query_scalar!(
        "SELECT link_id FROM link_ids
         WHERE org = (SELECT org FROM projects WHERE id = $2) AND link_id = ANY($1) AND project <> $2",
        &link_ids_of(site),
        project.key(),
    );
    let taken = taken.fetch_all(database).await?;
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
    Ok(errors)
}

/// Gives the project the link ids of the videos of the site `site`: in an organization, a link id is of the first project with a
/// build that passed with it, until a publish of that project deletes it. It gives an error for each video whose link id is of
/// another project of the organization, and then it wrote nothing.
pub async fn take_link_ids(
    database: &mut PgConnection,
    project: &ProjectId,
    site: &SiteFile,
) -> Result<Result<(), Vec<Finding>>, Failure> {
    let taken = taken_link_ids(database, project, site).await?;
    if !taken.is_empty() {
        return Ok(Err(taken));
    }
    sqlx::query!(
        "INSERT INTO link_ids (org, link_id, project)
         SELECT org, link_id, id FROM projects, UNNEST($2::TEXT[]) AS link_id WHERE id = $1
         ON CONFLICT DO NOTHING",
        project.key(),
        &link_ids_of(site),
    )
    .execute(database)
    .await?;
    Ok(Ok(()))
}
