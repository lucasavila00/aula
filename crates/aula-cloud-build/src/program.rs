//! The aula program of a version, from its GitHub release ("The program" of
//! `docs/contracts/build-play.md`).

use std::error::Error;
use std::fs::{File, Permissions};
use std::io::{self, BufReader, ErrorKind};
use std::iter::successors;
use std::os::unix::fs::PermissionsExt as _;
use std::path::{Path, PathBuf};
use std::time::Duration;

use flate2::read::GzDecoder;
use reqwest::{Client, ClientBuilder, StatusCode};
use sha2::{Digest as _, Sha256};
use tar::Archive;
use tempfile::NamedTempFile;
use tokio::io::AsyncWriteExt as _;
use tokio::task::spawn_blocking;
use url::Url;

use crate::steps::within;
use crate::{Failure, Install, Say, State, Step};

/// The most time of the download.
const TIME: Duration = Duration::from_secs(90);

/// The program of aula `version` in the folder of the programs. The first build of a version gets it from
/// the release.
pub async fn program(
    install: &Install,
    version: &str,
    work: &Path,
    say: Say<'_>,
) -> Result<PathBuf, Failure> {
    let program = install.programs.join(format!("aula-{version}"));
    if program.try_exists()? {
        say(&format!("aula {version}: the server has the program"));
    } else {
        say(&format!("aula {version}: the program comes from its release"));
        within(Step::AulaProgram, TIME, get(install, version, work, &program)).await?;
        say("the program has its SHA-256");
    }
    Ok(program)
}

async fn get(install: &Install, version: &str, work: &Path, program: &Path) -> Result<(), Failure> {
    let name = format!("aula-{version}-linux-x64.tar.gz");
    let file = |name: &str| {
        Url::parse(&format!("{}v{version}/{name}", install.releases)).map_err(Failure::stopped)
    };
    let none = |failure: Failure| match failure.state {
        State::Failed => {
            Failure::failed(format!("aula {version} has no program: {}", failure.errors))
        }
        State::Stopped => failure,
    };
    let sums = work.join("SHA256SUMS");
    download(&install.http, &file("SHA256SUMS")?, &sums, |_| ()).await.map_err(none)?;
    let sums = std::fs::read_to_string(sums)?;
    let mut lines = sums.lines().filter_map(|line| line.split_once("  "));
    let Some((wanted, _)) = lines.find(|(_, file)| *file == name) else {
        return Err(Failure::failed(format!("SHA256SUMS of aula {version} has no {name}")));
    };
    let archive = work.join(&name);
    let mut hash = Sha256::new();
    download(&install.http, &file(&name)?, &archive, |bytes| hash.update(bytes))
        .await
        .map_err(none)?;
    if format!("{:x}", hash.finalize()) != wanted {
        return Err(Failure::failed(format!(
            "{name} of the release of aula {version} does not have its SHA-256"
        )));
    }
    let program = program.to_owned();
    spawn_blocking(move || unpack(&archive, &program)).await.map_err(Failure::stopped)??;
    Ok(())
}

/// Writes the file of `archive` that has the name of `program`. Two builds can do it at the same time: each
/// writes its own file, and the first one stays.
fn unpack(archive: &Path, program: &Path) -> io::Result<()> {
    let folder = program.parent().unwrap_or(program);
    let name = program.file_name().unwrap_or_default();
    for entry in Archive::new(GzDecoder::new(BufReader::new(File::open(archive)?))).entries()? {
        let mut entry = entry?;
        if entry.path()?.as_os_str() != name {
            continue;
        }
        let mut file = NamedTempFile::new_in(folder)?;
        io::copy(&mut entry, &mut file)?;
        file.as_file().set_permissions(Permissions::from_mode(0o755))?;
        file.as_file().sync_all()?;
        return match file.persist_noclobber(program) {
            Err(error) if error.error.kind() == ErrorKind::AlreadyExists => Ok(()),
            written => Ok(written.map(drop)?),
        };
    }
    Err(io::Error::other(format!("{} has no {}", archive.display(), name.display())))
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
