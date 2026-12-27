//! The players: `player/<aula version>/<path>` of the bucket, one for each version of aula.
//!
//! The aula program of the version writes its player (`aula player`), so the code of a project cannot change it. The list of
//! the files, `player/<aula version>.json`, is written last: with it, the bucket has the whole player.

use aula_cloud_build::{BuildFailure, Say, Site, player};
use aula_cloud_store::Failure;
use aula_cloud_store::players::{key, list};
use aula_diagnostic::causes;
use serde_json::json;

use crate::GitBuild;

/// Makes sure that the bucket has the player of the aula version of `site`.
pub async fn store(server: &GitBuild, site: &Site, say: Say<'_>) -> Result<(), BuildFailure> {
    let version = &site.aula;
    let lost = |error: Failure| BuildFailure::stopped(causes(&*error));
    if server.store.bucket.has(&list(version)).await.map_err(lost)? {
        say(&format!("the server has the player of aula {version}"));
        return Ok(());
    }
    let folder = server.work()?;
    let made = player(&server.install, site, &folder, say).await?;
    for path in &made.files {
        let file = folder.path().join(path);
        server.store.bucket.put_file(&key(version, path), &file).await.map_err(lost)?;
    }
    let files = serde_json::to_vec(&made).map_err(BuildFailure::stopped)?;
    server.store.bucket.put(&list(version), files.into()).await.map_err(lost)?;
    println!("{}", json!({ "message": "aula-cloud store player", "aula": version }));
    Ok(())
}
