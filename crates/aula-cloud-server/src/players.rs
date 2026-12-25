//! The players: `npm/<aula version>/<path>` of the store, one for each version of aula.
//!
//! The server copies a player from npm, and takes nothing of it from a build: the code of a repository
//! cannot change it. The package.json of `@beff/aula-cli` lists the files (`aulaPlayer` of
//! `docs/contracts/build-play.md`). The record `npm/<aula version>.json` is written last: with it, the
//! store has the whole player.

use std::fs::File;
use std::io::{self, BufReader, Read as _};
use std::path::Path;

use aula_cloud_build::{Failure, REGISTRY, Say, download};
use aula_contract::{AulaPlayer, AulaPlayerFile};
use aula_diagnostic::plural;
use flate2::read::MultiGzDecoder;
use serde::Deserialize;
use serde_json::json;
use sha2::{Digest as _, Sha256};
use tar::Archive;
use tokio::task::spawn_blocking;
use url::Url;

use crate::files::Files;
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
pub fn lite(files: &Files, version: &str) -> io::Result<String> {
    #[derive(Deserialize)]
    struct Record {
        lite: String,
    }
    let record = files.read(&record(version))?;
    let record = record.ok_or_else(|| io::Error::other(format!("no player of aula {version}")))?;
    let Record { lite } = serde_json::from_reader(BufReader::new(record))?;
    Ok(lite)
}

/// Makes sure that the store has the player of aula `version`.
pub async fn store(server: &Server, version: &str, say: Say<'_>) -> Result<(), Failure> {
    if server.files.has(&record(version)) {
        say(&format!("the server has the player of aula {version}"));
        return Ok(());
    }
    say(&format!("the player of aula {version} comes from npm"));
    let npm = |path: &str| {
        Url::parse(&format!("{}{path}", server.settings.sources.npm)).map_err(Failure::stopped)
    };
    let folder = server.files.work()?;
    let about = folder.path().join("package.json");
    download(&server.install.http, &npm(&format!("{PACKAGE}/{version}"))?, &about, |_| ()).await?;
    let package: Package = serde_json::from_slice(&std::fs::read(about)?).map_err(|error| {
        Failure::failed(format!("{PACKAGE}@{version} does not list its player: {error}"))
    })?;
    let Some(tarball) = package.dist.tarball.strip_prefix(REGISTRY) else {
        return Err(Failure::failed(format!("{PACKAGE}@{version} is not in {REGISTRY}")));
    };
    let archive = folder.path().join("package.tgz");
    download(&server.install.http, &npm(tarball)?, &archive, |_| ()).await?;
    let (files, version) = (server.files.clone(), version.to_owned());
    let kept = spawn_blocking(move || unpack(&files, &archive, &version, package.aula_player));
    say(&kept.await.map_err(Failure::stopped)??);
    Ok(())
}

/// Keeps each file of `player` that `archive` has, then the record. It gives the line of the log.
fn unpack(
    files: &Files,
    archive: &Path,
    version: &str,
    player: AulaPlayer,
) -> Result<String, Failure> {
    let (count, mut size) = (player.files.len(), 0);
    let mut wanted = player.files;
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
            files.write(&key(version, &place), &bytes)?;
            size += bytes.len() as u64;
        }
    }
    if let Some(AulaPlayerFile { file, .. }) = wanted.values().next() {
        return Err(Failure::failed(format!("the archive of {PACKAGE}@{version} has no {file}")));
    }
    files.write(&record(version), json!({ "lite": player.lite }).to_string().as_bytes())?;
    println!("{}", json!({ "message": "aula-cloud store player", "aula": version }));
    Ok(format!("the player: {}, {}", plural(count, "file", "files"), size_text(size)))
}
