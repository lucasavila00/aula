//! The `linkId` of each issue from before the file `0009_issues_link_id.sql`, which had the id of its video. The first server that
//! starts after that file writes them, one time. When ADR 27 goes, this file and the table `issues_with_id` go too.

use std::collections::HashMap;

use sqlx::PgPool;

use crate::Failure;
use crate::bucket::Bucket;
use crate::stored::SITES;
use aula_cloud_rules::sites::SiteFile;

/// Writes the `linkId` of each issue of `issues_with_id`, and empties the table, in one transaction: a server that stops in the
/// middle wrote nothing, and a second server waits for the first one.
///
/// The `linkId` is that of the video in the build that the person watched. When that build or its site file is not there, or
/// the file cannot be read, the issue keeps the id. No video has it as its `linkId`, so the video of the issue is gone.
pub(crate) async fn write(database: &PgPool, bucket: &Bucket) -> Result<(), Failure> {
    let mut change = database.begin().await?;
    // `FOR UPDATE`: the second server gets no row when the first one is done.
    let issues = sqlx::query!(
        r#"SELECT issues.id, link_id AS video, site AS "site?"
           FROM issues_with_id JOIN issues ON issues.id = issue
             LEFT JOIN versions ON versions.project = issues.project AND versions."commit" = issues."commit"
             LEFT JOIN tasks ON tasks.key = issues.project || '@' || COALESCE(versions.source, issues."commit")
             LEFT JOIN builds ON builds.task = tasks.id
           ORDER BY issues.id FOR UPDATE OF issues_with_id"#
    );
    let issues = issues.fetch_all(&mut *change).await?;
    if issues.is_empty() {
        return Ok(());
    }
    let mut sites = HashMap::new();
    for hash in issues.iter().filter_map(|issue| issue.site.as_ref()) {
        if !sites.contains_key(hash) {
            sites.insert(hash.clone(), read(bucket, hash).await?);
        }
    }
    for issue in &issues {
        let site = issue.site.as_ref().and_then(|hash| sites.get(hash)?.as_ref());
        let Some(video) = site.and_then(|site| site.video(&issue.video)) else {
            let (id, video) = (&issue.id, &issue.video);
            eprintln!(
                "aula-cloud: the issue {id} has no video: the build with its video {video} is not there"
            );
            continue;
        };
        sqlx::query!("UPDATE issues SET link_id = $1 WHERE id = $2", video.link_id, issue.id)
            .execute(&mut *change)
            .await?;
    }
    sqlx::query!("DELETE FROM issues_with_id").execute(&mut *change).await?;
    change.commit().await?;
    Ok(())
}

/// The site file `hash`. `None`: it is not there, or this version of aula-cloud cannot read it.
async fn read(bucket: &Bucket, hash: &str) -> Result<Option<SiteFile>, Failure> {
    let Some(file) = bucket.get(&format!("{SITES}/{hash}"), None).await? else { return Ok(None) };
    Ok(serde_json::from_slice(&file.body.collect().await?.to_vec()).ok())
}
