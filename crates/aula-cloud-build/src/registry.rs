//! npm's registry: a package at an exact version, and each tarball with its integrity.

use std::error::Error;
use std::iter::successors;
use std::path::{Path, PathBuf};
use std::time::Duration;

use reqwest::{Client, ClientBuilder, StatusCode};
use serde::Deserialize;
use serde::de::DeserializeOwned;
use ssri::{Integrity, IntegrityChecker};
use tokio::io::AsyncWriteExt as _;
use url::Url;

use crate::{Failure, Install, REGISTRY};

/// What the registry says of a version of a package.
#[derive(Deserialize)]
struct Published<T> {
    dist: Dist,
    /// The fields of its package.json.
    #[serde(flatten)]
    manifest: T,
}

#[derive(Deserialize)]
struct Dist {
    tarball: String,
    integrity: Integrity,
}

/// Downloads the package `name` at the exact `version` to the new file `package.tgz` of `folder`, and checks the
/// integrity that the registry gives. It gives the fields `T` of its package.json, and the file.
///
/// # Errors
///
/// The failure is of the repository when npm does not have the version, or when it is not as the registry says.
pub async fn package<T: DeserializeOwned>(
    install: &Install,
    name: &str,
    version: &str,
    folder: &Path,
) -> Result<(T, PathBuf), Failure> {
    let (about, archive) = (folder.join("package.json"), folder.join("package.tgz"));
    download(&install.http, &at(install, &format!("{name}/{version}"))?, &about, |_| ()).await?;
    let id = format!("{name}@{version}");
    let Published { dist, manifest } = serde_json::from_slice(&tokio::fs::read(about).await?)
        .map_err(|error| Failure::failed(format!("the package.json of {id} on npm: {error}")))?;
    let Some(path) = dist.tarball.strip_prefix(REGISTRY) else {
        return Err(Failure::failed(format!("{id} is not in {REGISTRY}")));
    };
    tarball(install, &at(install, path)?, dist.integrity, &id, &archive).await?;
    Ok((manifest, archive))
}

/// The URL of `path` in the registry. Not `Url::join`: the path can be a whole URL.
fn at(install: &Install, path: &str) -> Result<Url, Failure> {
    Url::parse(&format!("{}{path}", install.registry)).map_err(Failure::stopped)
}

/// Downloads the tarball at `url` to the new file `archive`. Its bytes must have `integrity`, which is that of the
/// package `of`.
pub async fn tarball(
    install: &Install,
    url: &Url,
    integrity: Integrity,
    of: &str,
    archive: &Path,
) -> Result<(), Failure> {
    if integrity.hashes.is_empty() {
        return Err(Failure::failed(format!("{of} has no integrity")));
    }
    let mut checker = IntegrityChecker::new(integrity);
    download(&install.http, url, archive, |bytes| checker.input(bytes)).await?;
    match checker.result() {
        Ok(_) => Ok(()),
        Err(_) => Err(Failure::failed(format!("{url} does not have the integrity of {of}"))),
    }
}

/// A client for the servers of others. A server closes a connection that has no request for some seconds
/// (Node: 5), and a request that is sent at that moment is lost. So a request never uses a connection that
/// was idle for more than one second.
pub fn client() -> ClientBuilder {
    Client::builder().pool_idle_timeout(Duration::from_secs(1))
}

/// An error and its causes, in one line.
pub fn causes(error: &dyn Error) -> String {
    let causes = successors(Some(error), |&error| error.source());
    causes.map(ToString::to_string).collect::<Vec<_>>().join(": ")
}

/// Writes the answer of `url` to the new file `to`, and gives its bytes to `see`.
///
/// # Errors
///
/// The failure is of the repository when `url` gives 404. Another status or an error of the network stops
/// the build.
pub async fn download(
    http: &Client,
    url: &Url,
    to: &Path,
    mut see: impl FnMut(&[u8]),
) -> Result<(), Failure> {
    let lost = |error: reqwest::Error| Failure::stopped(causes(&error));
    let mut answer = http.get(url.clone()).send().await.map_err(lost)?;
    match answer.status() {
        StatusCode::OK => {}
        StatusCode::NOT_FOUND => return Err(Failure::failed(format!("{url} gave 404"))),
        status => return Err(Failure::stopped(format!("{url} gave {}", status.as_u16()))),
    }
    let mut file = tokio::fs::File::create_new(to).await?;
    while let Some(bytes) = answer.chunk().await.map_err(lost)? {
        see(&bytes);
        file.write_all(&bytes).await?;
    }
    Ok(file.flush().await?)
}
