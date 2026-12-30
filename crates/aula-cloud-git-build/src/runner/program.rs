//! The aula program of a version, from its npm package ("The program" of
//! `docs/contracts/build-play.md`).

use std::fs::{self, File, Permissions};
use std::io::{self, BufReader, ErrorKind};
use std::os::unix::fs::PermissionsExt as _;
use std::path::{Path, PathBuf};
use std::time::Duration;

use flate2::read::MultiGzDecoder;
use tar::Archive;
use tempfile::TempDir;

use crate::runner::registry::package;
use crate::runner::steps::within;
use crate::runner::{BuildFailure, Install, Say, State, Step, Work};

/// The package with the program for the system of the server: its image is for Linux x64.
const PACKAGE: &str = "@beff/aula-cli-linux-x64";
/// The folder of the files in the package.
const FILES: &str = "package";
/// The path of the program in the package, and of the TypeScript that it starts.
const PROGRAM: &str = "aula";
const TYPESCRIPT: &str = "typescript";
/// The most time of the download.
const TIME: Duration = Duration::from_secs(90);

/// The program of aula `version` in the folder of the programs. The first build of a version gets it from
/// npm, and never from the packages of the project: other people wrote its lock file. `work` has the download.
///
/// # Errors
///
/// npm does not give the program.
pub async fn program(
    install: &Install,
    version: &str,
    work: &Work,
    say: Say<'_>,
) -> Result<PathBuf, BuildFailure> {
    let folder = install.programs.join(format!("aula-{version}"));
    if folder.try_exists()? {
        say(&format!("aula {version}: the server has the program"));
    } else {
        say(&format!("aula {version}: the program comes from npm"));
        within(Step::AulaProgram, TIME, get(install, version, work, &folder)).await?;
        say("the program has its integrity");
    }
    Ok(folder.join(PROGRAM))
}

async fn get(
    install: &Install,
    version: &str,
    work: &Work,
    folder: &Path,
) -> Result<(), BuildFailure> {
    let got = package(install, PACKAGE, version, work.path()).await;
    let archive = got.map_err(|failure| match failure.state {
        State::Failed => failure.within(format!("aula {version} has no program")),
        State::Stopped => failure,
    })?;
    let folder = folder.to_owned();
    work.blocking(move || Ok(unpack(&archive, &folder)?)).await
}

/// Writes the program of `archive`, and its TypeScript, into the new folder `folder`. Two builds can do it at the same
/// time: each writes its own folder, and the first one stays.
fn unpack(archive: &Path, folder: &Path) -> io::Result<()> {
    let made = TempDir::new_in(folder.parent().unwrap_or(folder))?;
    fs::create_dir(made.path().join(TYPESCRIPT))?;
    let mut found = false;
    for entry in
        Archive::new(MultiGzDecoder::new(BufReader::new(File::open(archive)?))).entries()?
    {
        let mut entry = entry?;
        let path = entry.path()?.into_owned();
        let Ok(path) = path.strip_prefix(FILES) else { continue };
        let typescript = path.parent() == Some(Path::new(TYPESCRIPT));
        if !entry.header().entry_type().is_file() || !typescript && path != Path::new(PROGRAM) {
            continue;
        }
        found |= path == Path::new(PROGRAM);
        let mut file = File::create_new(made.path().join(path))?;
        io::copy(&mut entry, &mut file)?;
        let mode = if entry.header().mode()? & 0o100 == 0 { 0o644 } else { 0o755 };
        file.set_permissions(Permissions::from_mode(mode))?;
        file.sync_all()?;
    }
    if !found {
        return Err(io::Error::other(format!("the package {PACKAGE} has no {PROGRAM}")));
    }
    fs::set_permissions(made.path(), Permissions::from_mode(0o755))?;
    match fs::rename(made.path(), folder) {
        // The folder of the other build has files, so nothing takes its place.
        Err(error) if error.kind() == ErrorKind::DirectoryNotEmpty => Ok(()),
        written => written,
    }
}
