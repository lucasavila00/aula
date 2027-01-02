//! The sites: what a build that passed gives to its viewers.
//!
//! All of it is in the bucket, each file with the SHA-256 of its bytes as its name: the files of the videos, then what each
//! video says and what plays it, then the site file (`aula_cloud_store::stored`). The row of the build has the hash of the
//! site file. A play file goes after the files that it names. So when the bucket has it, the bucket has these files too.
//!
//! The player and the CDN files are not in a site: the bucket has one copy of each.

use std::collections::BTreeMap;
use std::fs::{self, File};
use std::io;
use std::path::Path;

use crate::runner::{BuildFailure, Site, Work};
use aula_cloud_rules::InstallSetting;
use aula_cloud_rules::sites::SiteFile;
use aula_cloud_store::Failure;
use aula_cloud_store::bucket::Bucket;
use aula_cloud_store::projects::ProjectId;
use aula_cloud_store::stored::SITES;
use aula_contract::{FILES, PLAYS, PlayFile, TEXTS, file_type};
use aula_diagnostic::{MEGABYTE, file_size};
use futures_util::{StreamExt as _, TryStreamExt as _, stream};
use sha2::{Digest as _, Sha256};

use crate::GitBuild;
use crate::tasks::lost;

/// How many files a build sends at the same time.
const AT_ONCE: usize = 16;

fn refused(why: &str) -> BuildFailure {
    BuildFailure::failed(format!("the site of aula build-cloud is refused: {why}"))
}

/// Sends the new files of `site`, a site of the project `project`: its site file, with the hash of it.
pub async fn send(
    server: &GitBuild,
    work: &Work,
    project: &ProjectId,
    site: Site,
) -> Result<(String, SiteFile), BuildFailure> {
    let bucket = &server.store.bucket;
    let Site { aula, built, out, .. } = site;
    let keys = |folder: &str, names: Vec<&String>| {
        names.into_iter().map(|name| format!("{folder}/{name}")).collect::<Vec<_>>()
    };
    let texts = keys(TEXTS, built.videos.iter().map(|video| &video.text).collect());
    let plays = keys(PLAYS, built.videos.iter().map(|video| &video.play).collect());
    let texts = missing(bucket, texts).await.map_err(lost)?;
    let plays = missing(bucket, plays).await.map_err(lost)?;
    let (from, all, new) = (out.clone(), built.videos.clone(), plays.clone());
    let most = server.store.settings.now().max_project_media_megabytes;
    let files = work.blocking(move || {
        let (mut sizes, mut files) = (BTreeMap::new(), Vec::new());
        for video in &all {
            let key = format!("{PLAYS}/{}", video.play);
            let play: PlayFile =
                serde_json::from_slice(&fs::read(from.join(&key))?).map_err(io::Error::from)?;
            for (name, file) in play.files {
                // The project chooses the bytes, and a site is on the origin of the app: a browser must run none of them.
                if file_type(&name) != Some(&*file.kind) {
                    return Err(refused(&format!(
                        "the video {} has the file {name} of the type {}",
                        video.id, file.kind
                    )));
                }
                if new.contains(&key) {
                    files.push(format!("{FILES}/{name}"));
                }
                sizes.insert(name, file.size);
            }
        }
        let bytes: u64 =
            sizes.iter().filter(|(name, _)| name.contains('.')).map(|(_, size)| size).sum();
        let most = u64::from(most.get()) * MEGABYTE;
        if bytes > most {
            return Err(BuildFailure::failed(format!(
                "the clips and the pictures of all the videos of this project have more than {} together: \
                 make them smaller, or move some of the videos to another project. {}",
                file_size(most),
                InstallSetting::MaxProjectMediaMegabytes.place()
            )));
        }
        Ok(files)
    });
    let files = missing(bucket, files.await?).await.map_err(lost)?;
    for keys in [files, texts, plays] {
        let folder = out.clone();
        let named = keys.clone();
        work.blocking(move || named.iter().try_for_each(|key| check_name(&folder, key))).await?;
        let sent = stream::iter(keys.into_iter().map(Ok));
        let sent = sent.try_for_each_concurrent(AT_ONCE, async |key| {
            bucket.put_file(&key, &out.join(&key)).await
        });
        sent.await.map_err(lost)?;
    }
    let project = project.key().to_owned();
    let site = SiteFile {
        project,
        aula,
        description: built.description,
        playlists: built.playlists,
        videos: built.videos,
    };
    let bytes = serde_json::to_vec(&site).map_err(BuildFailure::stopped)?;
    Ok((bucket.keep(SITES, bytes).await.map_err(lost)?, site))
}

/// The keys of `keys` that the bucket does not have, each one time.
async fn missing(bucket: &Bucket, mut keys: Vec<String>) -> Result<Vec<String>, Failure> {
    keys.sort_unstable();
    keys.dedup();
    let looked = stream::iter(keys.into_iter().map(async |key| {
        let has = bucket.has(&key).await?;
        Ok::<_, Failure>((!has).then_some(key))
    }));
    let looked: Vec<_> = looked.buffered(AT_ONCE).try_collect().await?;
    Ok(looked.into_iter().flatten().collect())
}

/// As `aula_contract::file_name`, for the bytes of `file`. It blocks its thread.
fn hash_of(mut file: File) -> io::Result<String> {
    let mut digest = Sha256::new();
    io::copy(&mut file, &mut digest)?;
    Ok(format!("{:x}", digest.finalize()))
}

/// Refuses the file `key` of `folder` when its name, with no extension, is not the hash of its bytes.
fn check_name(folder: &Path, key: &str) -> Result<(), BuildFailure> {
    let path = folder.join(key);
    let hash = hash_of(File::open(&path)?)?;
    if path.file_prefix().is_some_and(|name| *name == *hash) {
        return Ok(());
    }
    Err(refused(&format!("the file {key} has another hash")))
}
