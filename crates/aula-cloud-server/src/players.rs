//! The players: `npm/<aula version>/<path>` of the bucket, one for each version of aula.
//!
//! The server copies a player from npm, and takes nothing of it from a build: the code of a repository
//! cannot change it. The package.json of `@beff/aula-cli` lists the files (`aulaPlayer` of
//! `docs/contracts/build-play.md`). The record `npm/<aula version>.json` is written last: with it, the
//! bucket has the whole player.

use std::collections::BTreeMap;
use std::fs::File;
use std::io::{BufReader, Read as _};
use std::path::Path;

use aula_cloud_build::{Failure, REGISTRY, Say, Work, download};
use aula_contract::{AulaPlayer, AulaPlayerFile};
use aula_diagnostic::plural;
use flate2::read::MultiGzDecoder;
use serde::Deserialize;
use serde_json::json;
use sha2::{Digest as _, Sha256};
use tar::Archive;
use url::Url;

use crate::answer::Failure as Refused;
use crate::bucket::Bucket;
use crate::making::size_text;
use crate::server::Server;

const PACKAGE: &str = "@beff/aula-cli";
/// The most bytes of the package, with no compression.
const LARGEST: u64 = 200_000_000;

/// What npm says of a version.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Package {
    dist: Dist,
    aula_player: AulaPlayer,
}

#[derive(Deserialize)]
struct Dist {
    tarball: String,
}

fn record(version: &str) -> String {
    format!("npm/{version}.json")
}

/// The key of the file `path` of the player of aula `version`.
pub fn key(version: &str, path: &str) -> String {
    format!("npm/{version}/{path}")
}

/// The path of the page of the lite player of aula `version`. A build that passed kept its player.
pub async fn lite(bucket: &Bucket, version: &str) -> Result<String, Refused> {
    #[derive(Deserialize)]
    struct Record {
        lite: String,
    }
    let Record { lite } = serde_json::from_str(&bucket.text(&record(version)).await?)?;
    Ok(lite)
}

/// Makes sure that the bucket has the player of aula `version`.
pub async fn store(server: &Server, version: &str, say: Say<'_>) -> Result<(), Failure> {
    if server.bucket.has(&record(version)).await.map_err(Failure::stopped)? {
        say(&format!("the server has the player of aula {version}"));
        return Ok(());
    }
    say(&format!("the player of aula {version} comes from npm"));
    let npm = |path: &str| {
        Url::parse(&format!("{}{path}", server.settings.sources.npm)).map_err(Failure::stopped)
    };
    let folder = Work::new(server.files.work()?)?;
    let about = folder.path().join("package.json");
    download(&server.install.http, &npm(&format!("{PACKAGE}/{version}"))?, &about, |_| ()).await?;
    let package: Package =
        serde_json::from_slice(&tokio::fs::read(about).await?).map_err(|error| {
            Failure::failed(format!("{PACKAGE}@{version} does not list its player: {error}"))
        })?;
    let Some(tarball) = package.dist.tarball.strip_prefix(REGISTRY) else {
        return Err(Failure::failed(format!("{PACKAGE}@{version} is not in {REGISTRY}")));
    };
    let archive = folder.path().join("package.tgz");
    download(&server.install.http, &npm(tarball)?, &archive, |_| ()).await?;
    let AulaPlayer { lite, files, .. } = package.aula_player;
    let (count, of) = (files.len(), version.to_owned());
    let files = folder.blocking(move || unpack(&archive, &of, files)).await?;
    let size = files.iter().map(|(_, bytes)| bytes.len() as u64).sum();
    let put = async |key: &str, bytes: Vec<u8>| {
        server.bucket.put(key, bytes.into()).await.map_err(Failure::stopped)
    };
    for (path, bytes) in files {
        put(&key(version, &path), bytes).await?;
    }
    put(&record(version), json!({ "lite": lite }).to_string().into_bytes()).await?;
    println!("{}", json!({ "message": "aula-cloud store player", "aula": version }));
    say(&format!("the player: {}, {}", plural(count, "file", "files"), size_text(size)));
    Ok(())
}

/// Each file of `wanted`, by its path in the player, with its bytes in `archive`. It blocks its thread.
fn unpack(
    archive: &Path,
    version: &str,
    mut wanted: BTreeMap<String, AulaPlayerFile>,
) -> Result<Vec<(String, Vec<u8>)>, Failure> {
    let mut files = Vec::new();
    let plain = MultiGzDecoder::new(BufReader::new(File::open(archive)?)).take(LARGEST);
    for entry in Archive::new(plain).entries()? {
        let mut entry = entry?;
        let path = entry.path()?.into_owned();
        let Ok(path) = path.strip_prefix("package") else { continue };
        let places: Vec<_> =
            wanted.extract_if(.., |_, place| Path::new(&place.file) == path).collect();
        if places.is_empty() {
            continue;
        }
        let mut bytes = Vec::new();
        entry.read_to_end(&mut bytes)?;
        let hash = format!("{:x}", Sha256::digest(&bytes));
        for (place, AulaPlayerFile { file, sha256 }) in places {
            if hash != sha256 {
                return Err(Failure::failed(format!(
                    "{file} of {PACKAGE}@{version} does not have its SHA-256"
                )));
            }
            files.push((place, bytes.clone()));
        }
    }
    if let Some(AulaPlayerFile { file, .. }) = wanted.values().next() {
        return Err(Failure::failed(format!("the archive of {PACKAGE}@{version} has no {file}")));
    }
    Ok(files)
}
