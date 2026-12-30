//! npm's registry: a package at an exact version, and each tarball with its integrity.

use std::path::{Path, PathBuf};
use std::time::Duration;

use aula_diagnostic::causes;
use reqwest::{Client, ClientBuilder, StatusCode};
use serde::Deserialize;
use ssri::{Integrity, IntegrityChecker};
use tokio::fs::File;
use tokio::io::AsyncWriteExt as _;
use url::Url;

use crate::runner::{BuildFailure, Install, REGISTRY};

/// What the registry says of a version of a package.
#[derive(Deserialize)]
struct Published {
    dist: Dist,
}

#[derive(Deserialize)]
struct Dist {
    tarball: String,
    integrity: Integrity,
}

/// Downloads the package `name` at the exact `version` to the new file `package.tgz` of `folder`, and checks the
/// integrity that the registry gives. It gives the file.
///
/// # Errors
///
/// The failure is of the project when npm does not have the version, or when it is not as the registry says.
pub async fn package(
    install: &Install,
    name: &str,
    version: &str,
    folder: &Path,
) -> Result<PathBuf, BuildFailure> {
    let (about, archive) = (folder.join("package.json"), folder.join("package.tgz"));
    download(&install.http, &at(install, &format!("{name}/{version}"))?, &about, |_| ()).await?;
    let id = format!("{name}@{version}");
    let Published { dist } =
        serde_json::from_slice(&tokio::fs::read(about).await?).map_err(|error| {
            BuildFailure::failed(format!("the package.json of {id} on npm: {error}"))
        })?;
    let Some(path) = dist.tarball.strip_prefix(REGISTRY) else {
        return Err(BuildFailure::failed(format!("{id} is not in {REGISTRY}")));
    };
    let mut file = File::create_new(&archive).await?;
    tarball(install, &at(install, path)?, dist.integrity, &id, &mut file).await?;
    Ok(archive)
}

/// The URL of `path` in the registry. Not `Url::join`: the path can be a whole URL.
fn at(install: &Install, path: &str) -> Result<Url, BuildFailure> {
    Url::parse(&format!("{}{path}", install.registry)).map_err(BuildFailure::stopped)
}

/// Downloads the tarball at `url` to the empty file `archive`. Its bytes must have `integrity`, which is that of the
/// package `of`.
pub async fn tarball(
    install: &Install,
    url: &Url,
    integrity: Integrity,
    of: &str,
    archive: &mut File,
) -> Result<(), BuildFailure> {
    if integrity.hashes.is_empty() {
        return Err(BuildFailure::failed(format!("{of} has no integrity")));
    }
    let mut checker = IntegrityChecker::new(integrity);
    fetch(&install.http, url, archive, |bytes| checker.input(bytes)).await?;
    match checker.result() {
        Ok(_) => Ok(()),
        Err(_) => Err(BuildFailure::failed(format!("{url} does not have the integrity of {of}"))),
    }
}

/// A client for the servers of others. A server closes a connection that has no request for some seconds
/// (Node: 5), and a request that is sent at that moment is lost. So a request never uses a connection that
/// was idle for more than one second.
pub fn client() -> ClientBuilder {
    Client::builder().pool_idle_timeout(Duration::from_secs(1))
}

/// Writes the answer of `url` to the new file `to`, and gives its bytes to `see`.
///
/// # Errors
///
/// The failure is of the project when `url` gives 404. Another status or an error of the network stops
/// the build.
pub async fn download(
    http: &Client,
    url: &Url,
    to: &Path,
    see: impl FnMut(&[u8]),
) -> Result<(), BuildFailure> {
    fetch(http, url, &mut File::create_new(to).await?, see).await
}

/// As [`download`], to the empty file `to`.
async fn fetch(
    http: &Client,
    url: &Url,
    to: &mut File,
    mut see: impl FnMut(&[u8]),
) -> Result<(), BuildFailure> {
    let lost = |error: reqwest::Error| BuildFailure::stopped(causes(&error));
    let mut answer = http.get(url.clone()).send().await.map_err(lost)?;
    match answer.status() {
        StatusCode::OK => {}
        StatusCode::NOT_FOUND => return Err(BuildFailure::failed(format!("{url} gave 404"))),
        status => return Err(BuildFailure::stopped(format!("{url} gave {}", status.as_u16()))),
    }
    while let Some(bytes) = answer.chunk().await.map_err(lost)? {
        see(&bytes);
        to.write_all(&bytes).await?;
    }
    Ok(to.flush().await?)
}
